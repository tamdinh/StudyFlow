import "server-only";
import { randomUUID } from "node:crypto";
import {
  withOwnerRights,
  withUserContext,
  type Database,
  type UserTransaction,
} from "@studyflow/database";
import {
  auditLog,
  documentImportPages,
  documentImports,
  extractedQuestions,
} from "@studyflow/database/schema";
import {
  bodyFromExtracted,
  extractedQuestionSchema,
  findProblems,
  type Problem,
  type QuestionType,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, count, desc, eq, gt, lt, sql } from "drizzle-orm";
import { getMessages } from "@/lib/i18n";
import {
  importDetailsSchema,
  MAX_DOCUMENT_BYTES,
  MAX_IMPORTS_PER_DAY,
  MAX_RETRIES,
  type FoundQuestion,
  type ImportRequest,
  type ImportStatus,
  type UploadError,
} from "@/lib/import-schemas";
import { questionInputSchema, totalScore, type QuestionInput } from "@/lib/question-schemas";
import { detectDocumentType, mimeTypes } from "@/services/files/document-type";
import type { Storage } from "@/services/files/storage";
import { createPublishedQuestion } from "@/services/questions";

/** Stores a document and queues it for the worker. */
export async function createImport(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  { fileName, details }: ImportRequest,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<{ id: string } | { error: UploadError }> {
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) return { error: "size" };
  const fileType = detectDocumentType(bytes);
  if (!fileType) return { error: "type" };
  const id = randomUUID();
  const storageKey = `document-imports/${claims.sub}/${id}/original`;

  await storage.put(storageKey, bytes, mimeTypes[fileType]);
  try {
    // Users have no right to insert, because the worker trusts the storage key.
    const isQueued = await withOwnerRights(db, claims, async (tx) => {
      // One at a time for each person, so that parallel uploads cannot pass the limit together.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claims.sub}, 5))`);
      const [today] = await tx
        .select({ imports: count() })
        .from(auditLog)
        .where(
          and(
            eq(auditLog.tableName, "document_imports"),
            eq(auditLog.action, "insert"),
            eq(auditLog.actorId, claims.sub),
            gt(auditLog.createdAt, sql`now() - interval '1 day'`),
          ),
        );
      if (today!.imports >= MAX_IMPORTS_PER_DAY) return false;
      await tx.insert(documentImports).values({
        id,
        ownerId: claims.sub,
        fileName,
        fileType,
        byteSize: bytes.byteLength,
        storageKey,
        details,
      });
      return true;
    });
    if (isQueued) return { id };
  } catch (error) {
    await storage.delete(storageKey);
    throw error;
  }
  await storage.delete(storageKey);
  return { error: "tooMany" };
}

const countOf = (status: "pending" | "approved" | "rejected") =>
  sql<number>`(select count(*)::int from extracted_questions where extracted_questions.import_id = document_imports.id and extracted_questions.status = ${status})`;

const summaryColumns = {
  id: documentImports.id,
  fileName: documentImports.fileName,
  status: documentImports.status,
  createdAt: documentImports.createdAt,
  pending: countOf("pending"),
  approved: countOf("approved"),
  rejected: countOf("rejected"),
};
export type ImportSummary = {
  id: string;
  fileName: string;
  status: ImportStatus;
  createdAt: Date;
  pending: number;
  approved: number;
  rejected: number;
};

/** The user's documents, newest first. */
export function listImports(db: Database, claims: UserClaims): Promise<ImportSummary[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select(summaryColumns)
      .from(documentImports)
      .orderBy(desc(documentImports.createdAt))
      .limit(100),
  );
}

const foundColumns = {
  id: extractedQuestions.id,
  data: extractedQuestions.data,
  edited: extractedQuestions.edited,
  pageNumber: extractedQuestions.pageNumber,
  region: extractedQuestions.region,
  confidence: extractedQuestions.confidence,
  warnings: extractedQuestions.warnings,
  status: extractedQuestions.status,
  questionId: extractedQuestions.questionId,
  fileName: documentImports.fileName,
  details: documentImports.details,
};
const selectFound = (tx: UserTransaction) =>
  tx
    .select(foundColumns)
    .from(extractedQuestions)
    .innerJoin(documentImports, eq(documentImports.id, extractedQuestions.importId));

type FoundRow = Awaited<ReturnType<typeof selectFound>>[number];

/** What approving would publish: the owner's version, or else what the worker found. */
function inputOf(row: FoundRow, asType?: QuestionType): QuestionInput {
  if (row.edited !== null && !asType) return questionInputSchema.parse(row.edited);
  const extracted = extractedQuestionSchema.parse(row.data);
  const { body, score } = bodyFromExtracted({ ...extracted, type: asType ?? extracted.type });
  const suffix = getMessages().imports.sourcePage(row.pageNumber);
  return {
    details: {
      ...importDetailsSchema.parse(row.details),
      source: `${row.fileName.slice(0, 200 - suffix.length).trim()}${suffix}`,
      score: totalScore(body, score),
      estimatedSeconds: null,
    },
    body,
  };
}

const levelOf = (confidence: number) =>
  confidence >= 0.9 ? "high" : confidence >= 0.7 ? "medium" : "low";

function toFound(row: FoundRow, asType?: QuestionType): FoundQuestion {
  const input = inputOf(row, asType);
  return {
    id: row.id,
    number: row.data.number,
    pageNumber: row.pageNumber,
    region: row.region,
    confidence: levelOf(row.confidence),
    warnings: row.warnings,
    status: row.status,
    questionId: row.questionId,
    input,
    problems: findProblems(input.body),
  };
}

export type ImportPage = { number: number; text: string; isScanned: boolean; hasImage: boolean };
export type Import = {
  id: string;
  fileName: string;
  status: ImportStatus;
  createdAt: Date;
  errorCode: string | null;
  canRetry: boolean;
  /** When its status last changed. */
  updatedAt: Date;
  method: "ai" | "rules" | null;
  pages: ImportPage[];
  questions: FoundQuestion[];
};

/** Null when there is no such import, or when it is someone else's. */
export function getImport(db: Database, claims: UserClaims, id: string): Promise<Import | null> {
  return withUserContext(db, claims, async (tx) => {
    const [found] = await tx
      .select({
        id: documentImports.id,
        fileName: documentImports.fileName,
        status: documentImports.status,
        createdAt: documentImports.createdAt,
        updatedAt: documentImports.updatedAt,
        errorCode: documentImports.errorCode,
        method: documentImports.method,
        retries: documentImports.retries,
      })
      .from(documentImports)
      .where(eq(documentImports.id, id));
    if (!found) return null;
    const pages = await tx
      .select({
        number: documentImportPages.number,
        text: documentImportPages.text,
        isScanned: documentImportPages.isScanned,
        hasImage: sql<boolean>`${documentImportPages.imageKey} is not null`,
      })
      .from(documentImportPages)
      .where(eq(documentImportPages.importId, id))
      .orderBy(asc(documentImportPages.number));
    const rows = await selectFound(tx)
      .where(eq(extractedQuestions.importId, id))
      .orderBy(asc(extractedQuestions.position));
    const { retries, ...document } = found;
    return {
      ...document,
      canRetry: document.status === "failed" && retries < MAX_RETRIES,
      pages,
      questions: rows.map((row) => toFound(row)),
    };
  });
}

/** One question of an import, read as another type if `asType` is given. */
export function getFoundQuestion(
  db: Database,
  claims: UserClaims,
  importId: string,
  id: string,
  asType?: QuestionType,
): Promise<FoundQuestion | null> {
  return withUserContext(db, claims, async (tx) => {
    const [row] = await selectFound(tx).where(
      and(eq(extractedQuestions.id, id), eq(extractedQuestions.importId, importId)),
    );
    return row ? toFound(row, asType) : null;
  });
}

const isPending = (id: string) =>
  and(eq(extractedQuestions.id, id), eq(extractedQuestions.status, "pending"));

/** Keeps the owner's corrections, without approving them yet. */
export async function saveFoundQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
  edited: QuestionInput,
): Promise<boolean> {
  const saved = await withUserContext(db, claims, (tx) =>
    tx
      .update(extractedQuestions)
      .set({ edited })
      .where(isPending(id))
      .returning({ id: extractedQuestions.id }),
  );
  return saved.length > 0;
}

/**
 * Puts a question into the question bank, published. This is the only way there, and it takes a
 * person: the worker never calls it. Refuses a question without an answer.
 */
export function approveFoundQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
): Promise<{ questionId: string } | { problems: Problem[] } | null> {
  return withUserContext(db, claims, async (tx) => {
    const [row] = await selectFound(tx)
      .where(isPending(id))
      .for("update", { of: extractedQuestions });
    const created = row ? await createPublishedQuestion(tx, claims, inputOf(row)) : null;
    if (!created || "problems" in created) return created;
    const { id: questionId } = created;
    await tx
      .update(extractedQuestions)
      .set({ status: "approved", reviewedAt: new Date(), questionId })
      .where(eq(extractedQuestions.id, id));
    return { questionId };
  });
}

/** Rejecting changes nothing else, so it can be taken back. */
export async function setRejected(
  db: Database,
  claims: UserClaims,
  id: string,
  isRejected: boolean,
): Promise<boolean> {
  const changed = await withUserContext(db, claims, (tx) =>
    tx
      .update(extractedQuestions)
      .set({
        status: isRejected ? "rejected" : "pending",
        reviewedAt: isRejected ? new Date() : null,
      })
      .where(
        and(
          eq(extractedQuestions.id, id),
          eq(extractedQuestions.status, isRejected ? "pending" : "rejected"),
        ),
      )
      .returning({ id: extractedQuestions.id }),
  );
  return changed.length > 0;
}

/** Puts a failed document back into the queue. */
export async function retryImport(db: Database, claims: UserClaims, id: string): Promise<boolean> {
  const queued = await withOwnerRights(db, claims, (tx) =>
    tx
      .update(documentImports)
      .set({
        status: "queued",
        attempts: 0,
        retries: sql`${documentImports.retries} + 1`,
        errorCode: null,
        startedAt: null,
        finishedAt: null,
      })
      .where(
        and(
          eq(documentImports.id, id),
          eq(documentImports.ownerId, claims.sub),
          eq(documentImports.status, "failed"),
          lt(documentImports.retries, MAX_RETRIES),
        ),
      )
      .returning({ id: documentImports.id }),
  );
  return queued.length > 0;
}

/**
 * Deletes a document, its pages and what was found in it. Questions that were approved stay in the
 * question bank, with their pictures.
 */
export async function deleteImport(
  db: Database,
  storage: Storage | null,
  claims: UserClaims,
  id: string,
): Promise<boolean> {
  const keys = await withUserContext(db, claims, async (tx) => {
    const pages = await tx
      .select({ key: documentImportPages.imageKey })
      .from(documentImportPages)
      .where(eq(documentImportPages.importId, id));
    const [deleted] = await tx
      .delete(documentImports)
      .where(eq(documentImports.id, id))
      .returning({ key: documentImports.storageKey });
    return deleted && [deleted, ...pages].flatMap(({ key }) => key ?? []);
  });
  if (!keys) return false;
  const results = await Promise.allSettled(keys.map((key) => storage?.delete(key)));
  const left = keys.filter((_, index) => results[index]?.status === "rejected");
  if (left.length > 0) console.error("Files of a deleted import remain in storage:", left);
  return true;
}

/** Short-lived, like all links to files. Null when the user may not see the import. */
export async function getImportFileLink(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  id: string,
  page?: number,
): Promise<string | null> {
  const [file] = await withUserContext(db, claims, (tx) =>
    page === undefined
      ? tx
          .select({ key: documentImports.storageKey })
          .from(documentImports)
          .where(eq(documentImports.id, id))
      : tx
          .select({ key: documentImportPages.imageKey })
          .from(documentImportPages)
          .where(and(eq(documentImportPages.importId, id), eq(documentImportPages.number, page))),
  );
  return file?.key ? storage.link(file.key) : null;
}

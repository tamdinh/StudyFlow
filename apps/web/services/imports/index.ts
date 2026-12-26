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
  importAnswerFiles,
  importQuestionRereads,
  documentImports,
  exams,
  extractedQuestions,
  questionAssets,
  questions,
  questionVersions,
  type PageRegion,
} from "@studyflow/database/schema";
import {
  bodyFromExtracted,
  extractedExamSchema,
  extractedQuestionSchema,
  findProblems,
  imageIds,
  questionBodySchema,
  type ExtractedExam,
  type Problem,
  type QuestionType,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, count, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import type { ExamStatus } from "@/lib/exam-schemas";
import { getMessages } from "@/lib/i18n";
import {
  fileNameSchema,
  importDetailsSchema,
  MAX_DOCUMENT_BYTES,
  MAX_IMPORTS_PER_DAY,
  MAX_RETRIES,
  type FoundQuestion,
  type ImportRequest,
  type ImportStatus,
  type LinkRequest,
  type UploadError,
} from "@/lib/import-schemas";
import { questionInputSchema, totalScore, type QuestionInput } from "@/lib/question-schemas";
import { detectDocumentType, mimeTypes, type DocumentType } from "@/services/files/document-type";
import type { Storage } from "@/services/files/storage";
import { addImportedQuestion } from "@/services/exams";
import { createPublishedQuestion } from "@/services/questions";
import { downloadFile } from "./download";
import { endDownload, startDownload } from "./download-limit";

export async function isWithinDailyLimit(
  tx: UserTransaction,
  claims: UserClaims,
  table:
    | "document_imports"
    | "import_answer_files"
    | "import_answer_suggestions"
    | "import_question_rereads" = "document_imports",
  limit = MAX_IMPORTS_PER_DAY,
): Promise<boolean> {
  const [today] = await tx
    .select({ imports: count() })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.tableName, table),
        eq(auditLog.action, "insert"),
        eq(auditLog.actorId, claims.sub),
        gt(auditLog.createdAt, sql`now() - interval '1 day'`),
      ),
    );
  return today!.imports < limit;
}

/** Stores a document and queues it for the worker. */
export async function createImport(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  {
    fileName,
    details,
    createExam,
    examTitle,
    durationMinutes,
    official,
    answersSize,
  }: ImportRequest,
  body: Uint8Array<ArrayBuffer>,
): Promise<{ id: string } | { error: UploadError }> {
  if (body.byteLength > MAX_DOCUMENT_BYTES) return { error: "size" };
  const bytes = answersSize ? body.slice(0, Math.max(0, body.byteLength - answersSize)) : body;
  const fileType = detectDocumentType(bytes);
  if (!fileType) return { error: "type" };
  const id = randomUUID();
  const storageKey = `document-imports/${claims.sub}/${id}/original`;
  let answers: { key: string; type: DocumentType; content: Uint8Array<ArrayBuffer> } | undefined;
  if (answersSize) {
    const content = body.slice(bytes.byteLength);
    const type = detectDocumentType(content);
    if (!type) return { error: "answersType" };
    answers = { key: `document-imports/${claims.sub}/${id}/answers`, type, content };
  }
  const keys = [storageKey, ...(answers ? [answers.key] : [])];
  const discard = () => Promise.all(keys.map((key) => storage.delete(key)));

  await storage.put(storageKey, bytes, mimeTypes[fileType]);
  try {
    if (answers) await storage.put(answers.key, answers.content, mimeTypes[answers.type]);
    // Users have no right to insert, because the worker trusts the storage key.
    const isQueued = await withOwnerRights(db, claims, async (tx) => {
      // One at a time for each person, so that parallel uploads cannot pass the limit together.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claims.sub}, 5))`);
      if (!(await isWithinDailyLimit(tx, claims))) return false;
      await tx.insert(documentImports).values({
        id,
        ownerId: claims.sub,
        fileName,
        fileType,
        byteSize: bytes.byteLength,
        storageKey,
        answersFileType: answers?.type,
        answersStorageKey: answers?.key,
        // With what the owner said about the exam, which the worker reads when it makes it.
        details: { ...details, examTitle, durationMinutes, official },
        createExam,
      });
      return true;
    });
    if (isQueued) return { id };
  } catch (error) {
    await discard();
    throw error;
  }
  await discard();
  return { error: "tooMany" };
}

/** Fetches what is behind a link, then goes on as if it had been uploaded. */
export async function createImportFromLink(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  { url, ...options }: LinkRequest,
  download = downloadFile,
): Promise<{ id: string } | { error: UploadError }> {
  if (!(await withOwnerRights(db, claims, (tx) => isWithinDailyLimit(tx, claims)))) {
    return { error: "tooMany" };
  }
  if (!startDownload(claims.sub)) return { error: "linkTooOften" };
  let file;
  try {
    file = await download(url);
  } finally {
    endDownload(claims.sub);
  }
  if ("error" in file) return file;
  const isDocument = detectDocumentType(file.bytes) !== null;
  if (!isDocument && file.isWebPage) return { error: "webPage" };
  const fileName = fileNameSchema.catch(new URL(url).hostname).parse(file.fileName);
  return createImport(db, storage, claims, { ...options, fileName }, file.bytes);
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
  examId: documentImports.examId,
};
export type ImportSummary = {
  id: string;
  fileName: string;
  status: ImportStatus;
  createdAt: Date;
  pending: number;
  approved: number;
  rejected: number;
  /** The draft exam that was made of it. */
  examId: string | null;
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
  importId: extractedQuestions.importId,
  position: extractedQuestions.position,
  fileName: documentImports.fileName,
  details: documentImports.details,
  examId: documentImports.examId,
};
export const selectFound = (tx: UserTransaction) =>
  tx
    .select(foundColumns)
    .from(extractedQuestions)
    .innerJoin(documentImports, eq(documentImports.id, extractedQuestions.importId));

export type FoundRow = Awaited<ReturnType<typeof selectFound>>[number];

/** What approving would publish: the owner's version, or else what the worker found. */
export function inputOf(row: FoundRow, asType?: QuestionType): QuestionInput {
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

export const levelOf = (confidence: number) =>
  confidence >= 0.9 ? "high" : confidence >= 0.7 ? "medium" : "low";

function toFound(row: FoundRow, asType?: QuestionType): FoundQuestion {
  const input = inputOf(row, asType);
  return {
    id: row.id,
    number: row.data.number,
    pageNumber: row.pageNumber,
    region: row.region,
    confidence: levelOf(row.confidence),
    // A picture that has been added since answers this warning.
    warnings: imageIds(input.body.content.prompt).length
      ? row.warnings.filter((warning) => warning !== "missingPicture")
      : row.warnings,
    status: row.status,
    questionId: row.questionId,
    input,
    problems: findProblems(input.body),
    bank: null,
  };
}

/** The newest version of each of these questions of the bank. */
export const readLatestVersions = (tx: UserTransaction, ids: string[]) =>
  tx
    .select({
      id: questions.id,
      subjectId: questions.subjectId,
      status: questions.status,
      latestVersion: questions.latestVersion,
      publishedVersion: questions.publishedVersion,
      score: questionVersions.score,
      content: questionVersions.content,
      answerKey: questionVersions.answerKey,
    })
    .from(questions)
    .innerJoin(
      questionVersions,
      and(
        eq(questionVersions.questionId, questions.id),
        eq(questionVersions.version, questions.latestVersion),
      ),
    )
    .where(inArray(questions.id, ids));

type LatestVersion = Awaited<ReturnType<typeof readLatestVersions>>[number];

/** An approved question may have been corrected since, so it is shown as the bank has it now. */
function asInBank(found: FoundQuestion, stored: LatestVersion): FoundQuestion {
  const body = questionBodySchema.parse({ content: stored.content, answerKey: stored.answerKey });
  const { details } = found.input;
  return {
    ...found,
    input: { details: { ...details, score: stored.score }, body },
    problems: findProblems(body),
    bank: {
      hasDraft: stored.latestVersion !== stored.publishedVersion,
      isArchived: stored.status === "archived",
    },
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
  /** The draft exam that was made of it. Null when there is none, or it was deleted. */
  exam: { id: string; title: string; status: ExamStatus } | null;
  pages: ImportPage[];
  questions: FoundQuestion[];
};

const readPages = (tx: UserTransaction, importId: string): Promise<ImportPage[]> =>
  tx
    .select({
      number: documentImportPages.number,
      text: documentImportPages.text,
      isScanned: documentImportPages.isScanned,
      hasImage: sql<boolean>`${documentImportPages.imageKey} is not null`,
    })
    .from(documentImportPages)
    .where(eq(documentImportPages.importId, importId))
    .orderBy(asc(documentImportPages.number));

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
        exam: { id: exams.id, title: exams.title, status: exams.status },
      })
      .from(documentImports)
      .leftJoin(exams, eq(exams.id, documentImports.examId))
      .where(eq(documentImports.id, id));
    if (!found) return null;
    const pages = await readPages(tx, id);
    const rows = await selectFound(tx)
      .where(eq(extractedQuestions.importId, id))
      .orderBy(asc(extractedQuestions.position));
    const { retries, ...document } = found;
    const approved = rows.flatMap((row) => row.questionId ?? []);
    const bank = new Map(
      (approved.length ? await readLatestVersions(tx, approved) : []).map((each) => [
        each.id,
        each,
      ]),
    );
    return {
      ...document,
      canRetry: document.status === "failed" && retries < MAX_RETRIES,
      pages,
      questions: rows.map((row) => {
        const stored = row.questionId ? bank.get(row.questionId) : undefined;
        return stored ? asInBank(toFound(row), stored) : toFound(row);
      }),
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

/** Where a question of the bank was read, to compare it with the original. */
export type QuestionSource = {
  importId: string;
  foundId: string;
  fileName: string;
  /** As printed in the document. */
  number: string | null;
  pageNumber: number;
  region: PageRegion | null;
  pages: ImportPage[];
};

/**
 * Null for a question that did not come from a document, whose document was deleted, or that is
 * someone else's.
 */
export function getQuestionSource(
  db: Database,
  claims: UserClaims,
  questionId: string,
): Promise<QuestionSource | null> {
  return withUserContext(db, claims, async (tx) => {
    const [row] = await selectFound(tx).where(eq(extractedQuestions.questionId, questionId));
    if (!row) return null;
    const { id: foundId, importId, fileName, data, pageNumber, region } = row;
    const pages = await readPages(tx, importId);
    return { importId, foundId, fileName, number: data.number, pageNumber, region, pages };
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
 * Puts a picture that was cut out of the document below the question's text, `width` percent as wide
 * as it, or with `null` takes the pictures away from there again.
 */
export function changeFoundPicture(
  db: Database,
  claims: UserClaims,
  id: string,
  assetId: string | null,
  width?: number,
): Promise<boolean> {
  return withUserContext(db, claims, async (tx) => {
    if (assetId) {
      // Only the owner's own pictures are visible here.
      const [own] = await tx
        .select({ id: questionAssets.id })
        .from(questionAssets)
        .where(eq(questionAssets.id, assetId));
      if (!own) return false;
    }
    const [row] = await selectFound(tx)
      .where(isPending(id))
      .for("update", { of: extractedQuestions });
    if (!row) return false;
    const input = inputOf(row);
    const { content } = input.body;
    const blocks = content.prompt.content;
    const changed = assetId
      ? [...blocks, { type: "image", attrs: { assetId, alt: "", width } }]
      : blocks.filter((block) => block.type !== "image");
    const prompt = { type: "doc", content: changed.length ? changed : [{ type: "paragraph" }] };
    const edited = questionInputSchema.safeParse({
      ...input,
      body: { ...input.body, content: { ...content, prompt } },
    });
    if (!edited.success) return false;
    await tx
      .update(extractedQuestions)
      .set({ edited: edited.data })
      .where(eq(extractedQuestions.id, id));
    return true;
  });
}

async function approve(tx: UserTransaction, claims: UserClaims, row: FoundRow) {
  const created = await createPublishedQuestion(tx, claims, inputOf(row));
  if (!created || "problems" in created) return created;
  const { id: questionId } = created;
  await tx
    .update(extractedQuestions)
    .set({ status: "approved", reviewedAt: new Date(), questionId })
    .where(eq(extractedQuestions.id, row.id));
  if (row.examId) {
    const earlier = await tx
      .select({ id: extractedQuestions.questionId })
      .from(extractedQuestions)
      .where(
        and(
          eq(extractedQuestions.importId, row.importId),
          lt(extractedQuestions.position, row.position),
        ),
      )
      .orderBy(desc(extractedQuestions.position));
    const earlierIds = earlier.flatMap((each) => each.id ?? []);
    await addImportedQuestion(tx, claims, row.examId, questionId, earlierIds);
  }
  return { questionId };
}

/**
 * Puts a question into the question bank, published, and into the exam of its document, if there is one
 * that still takes it. Only this and `approveFoundQuestions` do, and both take a person: the worker never calls them.
 * Refuses a question without an answer.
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
    return row ? approve(tx, claims, row) : null;
  });
}

/**
 * The same for several questions of one document. Those that are not complete, or were decided on
 * meanwhile, stay as they are. Returns how many were approved.
 */
export function approveFoundQuestions(
  db: Database,
  claims: UserClaims,
  importId: string,
  ids: string[],
): Promise<number> {
  return withUserContext(db, claims, async (tx) => {
    const rows = await selectFound(tx)
      .where(
        and(
          eq(extractedQuestions.importId, importId),
          inArray(extractedQuestions.id, ids),
          eq(extractedQuestions.status, "pending"),
        ),
      )
      .orderBy(asc(extractedQuestions.position))
      .for("update", { of: extractedQuestions });
    let approved = 0;
    for (const row of rows) {
      const result = await approve(tx, claims, row);
      if (result && "questionId" in result) approved += 1;
    }
    return approved;
  });
}

export type ExamSource = {
  importId: string;
  fileName: string;
  /** What the document says about the exam. */
  stated: ExtractedExam;
  /** Questions of the document that wait for a decision. */
  pending: number;
  /** What the owner said about the exam when uploading, so the document need not state it. */
  given: ("title" | "durationMinutes")[];
};

/** The document that a draft exam was made of. */
export async function getExamSource(
  db: Database,
  claims: UserClaims,
  examId: string,
): Promise<ExamSource | null> {
  const [source] = await withUserContext(db, claims, (tx) =>
    tx
      .select({
        importId: documentImports.id,
        fileName: documentImports.fileName,
        stated: documentImports.examInfo,
        pending: countOf("pending"),
        details: documentImports.details,
      })
      .from(documentImports)
      .where(eq(documentImports.examId, examId)),
  );
  if (!source) return null;
  const { details, ...rest } = source;
  const own = details as { examTitle?: string; durationMinutes?: number };
  return {
    ...rest,
    stated: extractedExamSchema.parse(source.stated),
    given: [
      ...(own.examTitle ? ["title" as const] : []),
      ...(own.durationMinutes ? ["durationMinutes" as const] : []),
    ],
  };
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
    // They go with the import.
    const answerFiles = await tx
      .select({ key: importAnswerFiles.storageKey })
      .from(importAnswerFiles)
      .where(eq(importAnswerFiles.importId, id));
    const photos = await tx
      .select({ key: importQuestionRereads.storageKey })
      .from(importQuestionRereads)
      .where(eq(importQuestionRereads.importId, id));
    const [deleted] = await tx.delete(documentImports).where(eq(documentImports.id, id)).returning({
      key: documentImports.storageKey,
      answersKey: documentImports.answersStorageKey,
    });
    return (
      deleted &&
      [deleted, { key: deleted.answersKey }, ...pages, ...answerFiles, ...photos].flatMap(
        ({ key }) => key ?? [],
      )
    );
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
  const key = await findImportFile(db, claims, id, page);
  return key ? storage.link(key) : null;
}

/** The picture of a page itself, for the browser to cut a part out of: it may not across sites. */
export async function readImportPage(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  id: string,
  page: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const key = await findImportFile(db, claims, id, page);
  return key ? storage.read(key) : null;
}

async function findImportFile(
  db: Database,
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
  return file?.key ?? null;
}

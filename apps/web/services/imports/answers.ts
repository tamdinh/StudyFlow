import "server-only";
import { randomUUID } from "node:crypto";
import {
  withOwnerRights,
  withUserContext,
  type Database,
  type UserTransaction,
} from "@studyflow/database";
import {
  documentImports,
  extractedQuestions,
  importAnswerFiles,
  questions,
  questionVersions,
  type FoundAnswer,
} from "@studyflow/database/schema";
import {
  questionBodySchema,
  withAnswersAt,
  imageIds,
  type QuestionBody,
  type RichText,
  type SimpleBody,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  fileNameSchema,
  isUnsure,
  MAX_ANSWER_FILES_PER_DAY,
  MAX_DOCUMENT_BYTES,
  type AnswerChange,
  type FoundQuestion,
  type ImportStatus,
  type UploadError,
} from "@/lib/import-schemas";
import { questionInputSchema } from "@/lib/question-schemas";
import { detectDocumentType, mimeTypes } from "@/services/files/document-type";
import type { Storage } from "@/services/files/storage";
import { canChangeAnswer, publishAnswerChange } from "@/services/questions";
import { inputOf, isWithinDailyLimit, levelOf, selectFound, type FoundRow } from ".";

/*
 * The answer sheet of an import: every question with its answer, to fill in or correct at once,
 * whether it waits for review or is in the question bank already.
 */

/** A file of answers that was added later, and what was read in it. */
export type AnswerFile = {
  id: string;
  fileName: string;
  status: ImportStatus;
  errorCode: string | null;
  createdAt: Date;
  answers: FoundAnswer[];
};

/** One line of the sheet: a question, or a question of a reading passage. */
export type SheetRow = {
  key: string;
  foundId: string;
  part: number | null;
  /** As printed in the document. Questions of a passage have none of their own. */
  number: string | null;
  /** What the sheet calls it. */
  label: string;
  body: SimpleBody;
  /** The passage that a question of a passage is about. */
  passage: RichText | null;
  status: "pending" | "approved";
  /** Its question in the bank has changes of its own, so it is edited there. */
  questionId: string | null;
  isLocked: boolean;
  pageNumber: number;
  region: FoundQuestion["region"];
  subjectId: string;
  /** Whether what was read of the question itself should be compared with the document. */
  isDoubtful: boolean;
  /** It has a warning, so it is not approved together with others. */
  isUnsure: boolean;
};

const rowKey = (foundId: string, part: number | null) =>
  part === null ? foundId : `${foundId}:${part}`;

/** The questions that were approved, as the bank has them now. */
async function inBank(tx: UserTransaction, ids: string[]) {
  if (ids.length === 0) {
    return new Map<string, { body: QuestionBody; isLocked: boolean; subjectId: string }>();
  }
  const rows = await tx
    .select({
      id: questions.id,
      subjectId: questions.subjectId,
      status: questions.status,
      latestVersion: questions.latestVersion,
      publishedVersion: questions.publishedVersion,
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
  return new Map(
    rows.map(({ id, content, answerKey, subjectId, ...question }) => [
      id,
      {
        subjectId,
        body: questionBodySchema.parse({ content, answerKey }),
        isLocked: !canChangeAnswer(question),
      },
    ]),
  );
}

function sheetRows(
  found: FoundRow,
  position: number,
  bank: Awaited<ReturnType<typeof inBank>>,
): SheetRow[] {
  if (found.status === "rejected") return [];
  const stored = found.questionId ? bank.get(found.questionId) : undefined;
  // Approved, and then deleted from the bank.
  if (found.status === "approved" && !stored) return [];
  const input = stored ? null : inputOf(found);
  const body = stored?.body ?? input!.body;
  const label = found.data.number ?? `(${position + 1})`;
  // A picture that has been added since answers this warning.
  const warnings = imageIds(body.content.prompt).length
    ? found.warnings.filter((warning) => warning !== "missingPicture")
    : found.warnings;
  const shared = {
    foundId: found.id,
    status: found.status,
    questionId: found.questionId,
    isLocked: stored?.isLocked ?? false,
    pageNumber: found.pageNumber,
    region: found.region,
    subjectId: stored?.subjectId ?? input!.details.subjectId,
    isDoubtful:
      found.status === "pending" &&
      (found.warnings.length > 0 || levelOf(found.confidence) !== "high"),
    isUnsure: found.status === "pending" && isUnsure(levelOf(found.confidence), warnings),
  };
  const { content, answerKey } = body;
  if (content.type !== "reading" || answerKey.type !== "reading") {
    const simple = body as SimpleBody;
    return [
      {
        ...shared,
        key: found.id,
        part: null,
        number: found.data.number,
        label,
        body: simple,
        passage: null,
      },
    ];
  }
  return content.questions.flatMap((child, part) => {
    const own = answerKey.answers.find(({ id }) => id === child.id);
    if (!own) return [];
    return [
      {
        ...shared,
        key: rowKey(found.id, part),
        part,
        number: null,
        label: `${label}.${part + 1}`,
        body: { content: child.content, answerKey: own.key },
        passage: content.prompt,
      },
    ];
  });
}

export type AnswerSheet = { rows: SheetRow[]; file: AnswerFile | null };

/** Every line of the sheet of an import, in the order of its document. */
export async function loadSheetRows(tx: UserTransaction, importId: string): Promise<SheetRow[]> {
  const rows = await selectFound(tx)
    .where(eq(extractedQuestions.importId, importId))
    .orderBy(asc(extractedQuestions.position));
  const bank = await inBank(
    tx,
    rows.flatMap((row) => row.questionId ?? []),
  );
  return rows.flatMap((row, position) => sheetRows(row, position, bank));
}

/** Empty when there is no such import, or when it is someone else's. */
export function getAnswerSheet(
  db: Database,
  claims: UserClaims,
  importId: string,
): Promise<AnswerSheet> {
  return withUserContext(db, claims, async (tx) => {
    const rows = await loadSheetRows(tx, importId);
    const [file] = await tx
      .select({
        id: importAnswerFiles.id,
        fileName: importAnswerFiles.fileName,
        status: importAnswerFiles.status,
        errorCode: importAnswerFiles.errorCode,
        createdAt: importAnswerFiles.createdAt,
        answers: importAnswerFiles.answers,
      })
      .from(importAnswerFiles)
      .where(eq(importAnswerFiles.importId, importId))
      .orderBy(desc(importAnswerFiles.createdAt))
      .limit(1);
    return {
      rows,
      file: file ? { ...file, answers: file.answers ?? [] } : null,
    };
  });
}

export type SaveAnswersResult = {
  /** How many lines of the sheet were saved. */
  saved: number;
  /** The keys of those that could not be. */
  refused: string[];
};

/**
 * Keeps the answers that the owner set. A question that waits for review stays waiting; one in the
 * bank gets a new published version. Only a person calls this: the worker never does.
 */
export function saveAnswers(
  db: Database,
  claims: UserClaims,
  importId: string,
  changes: AnswerChange[],
): Promise<SaveAnswersResult> {
  return withUserContext(db, claims, async (tx) => {
    const ids = [...new Set(changes.map(({ foundId }) => foundId))];
    const rows = await selectFound(tx)
      .where(
        and(
          eq(extractedQuestions.importId, importId),
          inArray(extractedQuestions.id, ids),
          ne(extractedQuestions.status, "rejected"),
        ),
      )
      .orderBy(asc(extractedQuestions.position))
      .for("update", { of: extractedQuestions });
    const result: SaveAnswersResult = { saved: 0, refused: [] };
    for (const change of changes.filter(({ foundId }) => !rows.some((r) => r.id === foundId))) {
      result.refused.push(rowKey(change.foundId, change.part));
    }
    for (const row of rows) {
      const own = changes.filter(({ foundId }) => foundId === row.id);
      /** One after the other, leaving out those that do not fit. */
      const apply = (body: QuestionBody) => {
        const done: string[] = [];
        const failed: string[] = [];
        let next = body;
        for (const { part, answers, explanation } of own) {
          const changed = withAnswersAt(next, part, answers, explanation);
          if (changed) next = changed;
          (changed ? done : failed).push(rowKey(row.id, part));
        }
        return { next, done, failed };
      };
      let outcome: ReturnType<typeof apply> | undefined;
      let isKept = false;
      if (row.status === "pending") {
        const input = inputOf(row);
        outcome = apply(input.body);
        const edited = questionInputSchema.safeParse({ ...input, body: outcome.next });
        if (edited.success && outcome.done.length > 0) {
          await tx
            .update(extractedQuestions)
            .set({ edited: edited.data })
            .where(eq(extractedQuestions.id, row.id));
          isKept = true;
        }
      } else if (row.questionId) {
        isKept = await publishAnswerChange(tx, claims, row.questionId, (body) => {
          outcome = apply(body);
          return outcome.done.length > 0 ? outcome.next : null;
        });
      }
      if (outcome && isKept) {
        result.saved += outcome.done.length;
        result.refused.push(...outcome.failed);
      } else {
        result.refused.push(...own.map(({ part }) => rowKey(row.id, part)));
      }
    }
    return result;
  });
}

/** Stores a file of answers for an import that has been read, and queues it for the worker. */
export async function addAnswerFile(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  importId: string,
  fileName: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<{ id: string } | { error: UploadError }> {
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) return { error: "size" };
  const fileType = detectDocumentType(bytes);
  const name = fileNameSchema.safeParse(fileName);
  if (!fileType || !name.success) return { error: "answersType" };
  const id = randomUUID();
  const storageKey = `document-imports/${claims.sub}/${importId}/answers-${id}`;
  const isOwn = await withUserContext(db, claims, (tx) =>
    tx
      .select({ id: documentImports.id })
      .from(documentImports)
      .where(and(eq(documentImports.id, importId), eq(documentImports.status, "ready"))),
  );
  if (isOwn.length === 0) return { error: "notFound" };

  await storage.put(storageKey, bytes, mimeTypes[fileType]);
  const discard = () => storage.delete(storageKey);
  try {
    // Users have no right to insert, because the worker trusts the storage key.
    const error = await withOwnerRights(db, claims, async (tx): Promise<UploadError | null> => {
      // The same lock as for imports, so that parallel uploads cannot pass a limit together.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claims.sub}, 5))`);
      const busy = await tx
        .select({ id: importAnswerFiles.id })
        .from(importAnswerFiles)
        .where(
          and(
            eq(importAnswerFiles.importId, importId),
            inArray(importAnswerFiles.status, ["queued", "processing"]),
          ),
        );
      if (busy.length > 0) return "answersBusy";
      const within = await isWithinDailyLimit(
        tx,
        claims,
        "import_answer_files",
        MAX_ANSWER_FILES_PER_DAY,
      );
      if (!within) return "tooMany";
      await tx.insert(importAnswerFiles).values({
        id,
        importId,
        ownerId: claims.sub,
        fileName: name.data,
        fileType,
        storageKey,
      });
      return null;
    });
    if (!error) return { id };
    await discard();
    return { error };
  } catch (error) {
    await discard();
    throw error;
  }
}

/** A short-lived link to the newest file of answers. Null when there is none to see. */
export async function getAnswerFileLink(
  db: Database,
  storage: Storage,
  claims: UserClaims,
  importId: string,
): Promise<string | null> {
  const [file] = await withUserContext(db, claims, (tx) =>
    tx
      .select({ key: importAnswerFiles.storageKey })
      .from(importAnswerFiles)
      .where(eq(importAnswerFiles.importId, importId))
      .orderBy(desc(importAnswerFiles.createdAt))
      .limit(1),
  );
  return file ? storage.link(file.key) : null;
}

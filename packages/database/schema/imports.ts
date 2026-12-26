import type { ExtractedExam, ExtractedQuestion } from "@studyflow/question-schema";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgPolicy,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { authenticatedRole, authUid } from "drizzle-orm/supabase";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";
import { subjects } from "./curriculum.ts";
import { exams } from "./exams.ts";
import { profiles } from "./identity.ts";
import { questions } from "./questions.ts";
import { hiddenInStudentMode } from "./student-mode-policies.ts";

export const importStatus = pgEnum("import_status", ["queued", "processing", "ready", "failed"]);
export const importFileType = pgEnum("import_file_type", ["pdf", "docx", "png", "jpeg"]);
/** Who found the questions: a language model, or the worker's own rules. */
export const importMethod = pgEnum("import_method", ["ai", "rules"]);
export const extractionStatus = pgEnum("extraction_status", ["pending", "approved", "rejected"]);

const time = (name: string) => timestamp(name, { withTimezone: true });

/**
 * A document that someone uploaded, and at the same time the job of reading it:
 * `apps/document-worker` takes rows that are `queued`. Users cannot insert or change rows
 * themselves, because the worker trusts `storage_key`.
 */
export const documentImports = pgTable(
  "document_imports",
  {
    id: primaryId(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    fileName: text("file_name").notNull(),
    fileType: importFileType("file_type").notNull(),
    byteSize: integer("byte_size").notNull(),
    /** The original file, in object storage. */
    storageKey: text("storage_key").notNull().unique(),
    /** A second file with the answers, when they are not in the first one. */
    answersFileType: importFileType("answers_file_type"),
    answersStorageKey: text("answers_storage_key").unique(),
    /** Where its questions belong. Checked with Zod when it is read. */
    details: jsonb("details").notNull(),
    status: importStatus("status").notNull().default("queued"),
    /** How often a worker has taken it since it was last queued. */
    attempts: smallint("attempts").notNull().default(0),
    /** How often its owner asked for another try. */
    retries: smallint("retries").notNull().default(0),
    startedAt: time("started_at"),
    finishedAt: time("finished_at"),
    /** Why it failed. The worker's log has more. */
    errorCode: text("error_code"),
    method: importMethod("method"),
    /** The language model, when one was used. */
    model: text("model"),
    /** Whether its owner wants a draft exam of its questions. The worker makes it. */
    createExam: boolean("create_exam").notNull().default(false),
    /** What the document says about the exam. Null until the worker has read it. */
    examInfo: jsonb("exam_info").$type<ExtractedExam>(),
    /** That exam. Null again if it was deleted. */
    examId: uuid("exam_id")
      .unique()
      .references(() => exams.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (table) => [
    unique("document_imports_id_owner_id_unique").on(table.id, table.ownerId),
    index("document_imports_owner_id_created_at_index").on(table.ownerId, table.createdAt),
    index("document_imports_open_index")
      .on(table.createdAt)
      .where(sql`${table.status} in ('queued', 'processing')`),
    check("document_imports_file_name_check", isTrimmed(table.fileName, 200)),
    check("document_imports_byte_size_check", sql`${table.byteSize} > 0`),
    check(
      "document_imports_answers_check",
      sql`(${table.answersFileType} is null) = (${table.answersStorageKey} is null)`,
    ),
    check(
      "document_imports_error_check",
      sql`(${table.status} = 'failed') = (${table.errorCode} is not null)`,
    ),
    check(
      "document_imports_method_check",
      sql`${table.status} <> 'ready' or ${table.method} is not null`,
    ),
    pgPolicy("document_imports_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("document_imports_delete_own", {
      for: "delete",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("document_imports"),
  ],
);

/** What the worker read on a page, and a picture of it. A Word file has no pictures of its pages. */
export const documentImportPages = pgTable(
  "document_import_pages",
  {
    id: primaryId(),
    importId: uuid("import_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    number: smallint("number").notNull(),
    text: text("text").notNull(),
    /** Read from a picture, so letters may be wrong. */
    isScanned: boolean("is_scanned").notNull(),
    imageKey: text("image_key").unique(),
    ...timestamps(),
  },
  (table) => [
    unique("document_import_pages_import_id_number_unique").on(table.importId, table.number),
    foreignKey({
      name: "document_import_pages_import_fk",
      columns: [table.importId, table.ownerId],
      foreignColumns: [documentImports.id, documentImports.ownerId],
    }).onDelete("cascade"),
    check("document_import_pages_number_check", sql`${table.number} > 0`),
    pgPolicy("document_import_pages_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("document_import_pages"),
  ],
);

/** An answer as a file of answers states it, for the question with that number. */
export type FoundAnswer = {
  number: string;
  answer: string;
  explanation: string | null;
  /** False when it was read from a picture and the line it comes from was not found again. */
  checked: boolean;
};

/**
 * A file of answers that was added to an import after it had been read, and the job of reading it.
 * What it says are suggestions: they count only once the owner saves them. Like imports, users cannot
 * insert or change rows themselves.
 */
export const importAnswerFiles = pgTable(
  "import_answer_files",
  {
    id: primaryId(),
    importId: uuid("import_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    fileName: text("file_name").notNull(),
    fileType: importFileType("file_type").notNull(),
    storageKey: text("storage_key").notNull().unique(),
    status: importStatus("status").notNull().default("queued"),
    attempts: smallint("attempts").notNull().default(0),
    startedAt: time("started_at"),
    finishedAt: time("finished_at"),
    errorCode: text("error_code"),
    method: importMethod("method"),
    answers: jsonb("answers").$type<FoundAnswer[]>(),
    ...timestamps(),
  },
  (table) => [
    index("import_answer_files_import_id_created_at_index").on(table.importId, table.createdAt),
    index("import_answer_files_open_index")
      .on(table.createdAt)
      .where(sql`${table.status} in ('queued', 'processing')`),
    foreignKey({
      name: "import_answer_files_import_fk",
      columns: [table.importId, table.ownerId],
      foreignColumns: [documentImports.id, documentImports.ownerId],
    }).onDelete("cascade"),
    check("import_answer_files_file_name_check", isTrimmed(table.fileName, 200)),
    check(
      "import_answer_files_error_check",
      sql`(${table.status} = 'failed') = (${table.errorCode} is not null)`,
    ),
    check(
      "import_answer_files_answers_check",
      sql`${table.status} <> 'ready' or (${table.answers} is not null and ${table.method} is not null)`,
    ),
    pgPolicy("import_answer_files_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("import_answer_files"),
  ],
);

/** A question as a language model is asked to solve it, written as the web application has it now. */
export type AskedQuestion = {
  /** Its line on the answer sheet. */
  key: string;
  number: string;
  /** Of the document, so that the model can see its figures. */
  page: number;
  type: string;
  /** Of a question about a reading passage or a picture. */
  passage: string | null;
  prompt: string;
  options: string[];
  unit: string;
};

/** What the model suggests. `SuggestedAnswer` in the document worker is the same. */
export type SuggestedAnswer = {
  key: string;
  /** In the notation of an extracted question. */
  answer: string;
  reason: string;
  /** What the model says about itself. It can be sure and wrong. */
  sure: boolean;
};

/**
 * Answers that a language model suggests for questions without one, and the job of asking it. They are
 * no answer of any question: they count only once the owner takes one over and saves it. The worker
 * writes this table and no answer key. Users cannot insert or change rows themselves.
 */
export const importAnswerSuggestions = pgTable(
  "import_answer_suggestions",
  {
    id: primaryId(),
    importId: uuid("import_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    status: importStatus("status").notNull().default("queued"),
    attempts: smallint("attempts").notNull().default(0),
    startedAt: time("started_at"),
    finishedAt: time("finished_at"),
    errorCode: text("error_code"),
    /** The language model that was asked. */
    model: text("model"),
    /** Whose questions these are, which picks the model. */
    subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
    questions: jsonb("questions").$type<AskedQuestion[]>().notNull(),
    suggestions: jsonb("suggestions").$type<SuggestedAnswer[]>(),
    ...timestamps(),
  },
  (table) => [
    index("import_answer_suggestions_import_id_created_at_index").on(
      table.importId,
      table.createdAt,
    ),
    index("import_answer_suggestions_open_index")
      .on(table.createdAt)
      .where(sql`${table.status} in ('queued', 'processing')`),
    foreignKey({
      name: "import_answer_suggestions_import_fk",
      columns: [table.importId, table.ownerId],
      foreignColumns: [documentImports.id, documentImports.ownerId],
    }).onDelete("cascade"),
    check(
      "import_answer_suggestions_error_check",
      sql`(${table.status} = 'failed') = (${table.errorCode} is not null)`,
    ),
    check(
      "import_answer_suggestions_ready_check",
      sql`${table.status} <> 'ready' or ${table.suggestions} is not null`,
    ),
    pgPolicy("import_answer_suggestions_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("import_answer_suggestions"),
  ],
);

/** A part of a page, each value from 0 to 1. */
export type PageRegion = { x: number; y: number; width: number; height: number };

/**
 * A question found in a document. It is not in the question bank until its owner approves it, which
 * creates `question_id`. `data` stays what the worker found; `edited` is what the owner made of it.
 */
export const extractedQuestions = pgTable(
  "extracted_questions",
  {
    id: primaryId(),
    importId: uuid("import_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    position: smallint("position").notNull(),
    pageNumber: smallint("page_number").notNull(),
    region: jsonb("region").$type<PageRegion>(),
    data: jsonb("data").$type<ExtractedQuestion>().notNull(),
    /** From 0 to 1: how much of it the worker found again in the document's own text. */
    confidence: numeric("confidence", { precision: 3, scale: 2, mode: "number" }).notNull(),
    warnings: text("warnings").array().notNull(),
    edited: jsonb("edited"),
    status: extractionStatus("status").notNull().default("pending"),
    reviewedAt: time("reviewed_at"),
    /** Null again if the question was deleted later. */
    questionId: uuid("question_id").references(() => questions.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (table) => [
    unique("extracted_questions_import_id_position_unique").on(table.importId, table.position),
    index("extracted_questions_question_id_index").on(table.questionId),
    foreignKey({
      name: "extracted_questions_import_fk",
      columns: [table.importId, table.ownerId],
      foreignColumns: [documentImports.id, documentImports.ownerId],
    }).onDelete("cascade"),
    check("extracted_questions_confidence_check", sql`${table.confidence} between 0 and 1`),
    check(
      "extracted_questions_reviewed_check",
      sql`(${table.status} = 'pending') = (${table.reviewedAt} is null)`,
    ),
    check(
      "extracted_questions_question_check",
      sql`${table.questionId} is null or ${table.status} = 'approved'`,
    ),
    pgPolicy("extracted_questions_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    pgPolicy("extracted_questions_update_own", {
      for: "update",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
      withCheck: sql`${table.ownerId} = ${authUid} and (${table.questionId} is null or ${table.questionId} in (select id from questions))`,
    }),
    hiddenInStudentMode("extracted_questions"),
  ],
);

/**
 * One question of an import that its owner asked to have read again, and the job of reading it: from
 * a part of a page of the document, or from a photo taken for it. What the worker reads waits here
 * until the owner takes it over, which only the server does, so nothing changes without them. Users
 * cannot insert or change rows themselves, because the worker trusts `storage_key`.
 */
export const importQuestionRereads = pgTable(
  "import_question_rereads",
  {
    id: primaryId(),
    importId: uuid("import_id").notNull(),
    ownerId: uuid("owner_id").notNull(),
    /** The question to read again. Null for one that the reading of the document missed. */
    foundId: uuid("found_id").references(() => extractedQuestions.id, { onDelete: "cascade" }),
    /** Where the question is in the document, or null with a photo. */
    pageNumber: smallint("page_number"),
    region: jsonb("region").$type<PageRegion>(),
    /** The photo, in object storage. */
    storageKey: text("storage_key").unique(),
    fileType: importFileType("file_type"),
    status: importStatus("status").notNull().default("queued"),
    attempts: smallint("attempts").notNull().default(0),
    startedAt: time("started_at"),
    finishedAt: time("finished_at"),
    errorCode: text("error_code"),
    data: jsonb("data").$type<ExtractedQuestion>(),
    confidence: numeric("confidence", { precision: 3, scale: 2, mode: "number" }),
    warnings: text("warnings").array(),
    ...timestamps(),
  },
  (table) => [
    unique("import_question_rereads_found_id_unique").on(table.foundId),
    index("import_question_rereads_import_id_index").on(table.importId),
    index("import_question_rereads_open_index")
      .on(table.createdAt)
      .where(sql`${table.status} in ('queued', 'processing')`),
    foreignKey({
      name: "import_question_rereads_import_fk",
      columns: [table.importId, table.ownerId],
      foreignColumns: [documentImports.id, documentImports.ownerId],
    }).onDelete("cascade"),
    check(
      "import_question_rereads_source_check",
      sql`(${table.region} is null) <> (${table.storageKey} is null) and (${table.region} is null) = (${table.pageNumber} is null) and (${table.storageKey} is null) = (${table.fileType} is null)`,
    ),
    check(
      "import_question_rereads_error_check",
      sql`(${table.status} = 'failed') = (${table.errorCode} is not null)`,
    ),
    check(
      "import_question_rereads_ready_check",
      sql`${table.status} <> 'ready' or (${table.data} is not null and ${table.confidence} is not null and ${table.warnings} is not null)`,
    ),
    pgPolicy("import_question_rereads_select_own", {
      for: "select",
      to: authenticatedRole,
      using: sql`${table.ownerId} = ${authUid}`,
    }),
    hiddenInStudentMode("import_question_rereads"),
  ],
);

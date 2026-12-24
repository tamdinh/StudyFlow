import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  auditLog,
  documentImportPages,
  documentImports,
  exams,
  extractedQuestions,
  importAnswerFiles,
  importAnswerSuggestions,
  questions,
  type SuggestedAnswer,
} from "@studyflow/database/schema";
import {
  answersOf,
  imageIds,
  richTextFromPlain,
  type ExtractedQuestion,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { examDetailsSchema } from "@/lib/exam-schemas";
import { MAX_IMPORTS_PER_DAY, MAX_RETRIES, type ImportRequest } from "@/lib/import-schemas";
import { getExam, saveExam, setExamOfficial } from "@/services/exams";
import { getCurriculumTree } from "@/services/curriculum";
import { addQuestionImage, listStoredFiles } from "@/services/files";
import type { Storage } from "@/services/files/storage";
import { getQuestion, updateQuestion } from "@/services/questions";
import { enterStudentMode } from "@/services/student-mode";
import { createFamilyStudent } from "@/services/students";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  approveFoundQuestion,
  approveFoundQuestions,
  createImport,
  createImportFromLink,
  deleteImport,
  getExamSource,
  getFoundQuestion,
  getImport,
  getQuestionSource,
  changeFoundPicture,
  getImportFileLink,
  listImports,
  retryImport,
  saveFoundQuestion,
  setRejected,
} from ".";
import { addAnswerFile, getAnswerFileLink, getAnswerSheet, saveAnswers } from "./answers";
import { getSuggestions, requestSuggestions } from "./suggestions";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 5 });
const users: string[] = [];
const pdf = new TextEncoder().encode("%PDF-1.7\n");
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function register(role = "parent"): Promise<UserClaims> {
  const id = randomUUID();
  users.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id}@example.com`},
      ${JSON.stringify({ account_role: role, display_name: "Hoa" })}::jsonb)`);
  return { sub: id, role: "authenticated" };
}

/** File storage that only remembers names. */
function memoryStorage() {
  const files = new Set<string>();
  const storage: Storage = {
    put: async (key) => void files.add(key),
    delete: async (key) => void files.delete(key),
    link: async (key) => `https://files.example/${key}`,
    read: async (key) => new TextEncoder().encode(key),
  };
  return { files, storage };
}

let details: ImportRequest["details"];

const upload = (user: UserClaims, storage = memoryStorage().storage, bytes = pdf) =>
  createImport(
    db,
    storage,
    user,
    { fileName: "Đề giữa kỳ.pdf", details, createExam: false },
    bytes,
  );

async function uploaded(user: UserClaims, storage?: Storage): Promise<string> {
  const result = await upload(user, storage);
  if ("error" in result) throw new Error(result.error);
  return result.id;
}

const found = (changes: Partial<ExtractedQuestion> = {}): ExtractedQuestion => ({
  number: "1",
  type: "single_choice",
  prompt: "Số nào lớn nhất?",
  options: ["1", "2"],
  left: [],
  right: [],
  unit: "",
  answers: ["B"],
  explanation: null,
  score: 0.5,
  questions: [],
  ...changes,
});

/** Does what the worker does at the end. */
async function finish(owner: UserClaims, importId: string, data: ExtractedQuestion[]) {
  const ownerId = owner.sub;
  await db
    .update(documentImports)
    .set({ status: "ready", method: "ai", finishedAt: new Date() })
    .where(eq(documentImports.id, importId));
  await db.insert(documentImportPages).values({
    importId,
    ownerId,
    number: 1,
    text: "Câu 1. Số nào lớn nhất?",
    isScanned: false,
    imageKey: `document-imports/${ownerId}/${importId}/1`,
  });
  const rows = await db
    .insert(extractedQuestions)
    .values(
      data.map((question, index) => ({
        importId,
        ownerId,
        position: index + 1,
        pageNumber: 1,
        region: { x: 0.1, y: 0.1, width: 0.8, height: 0.1 },
        data: question,
        confidence: 0.95,
        warnings: [],
      })),
    )
    .returning({ id: extractedQuestions.id, position: extractedQuestions.position });
  return rows.sort((a, b) => a.position - b.position).map(({ id }) => id);
}

async function ready(owner: UserClaims, ...data: ExtractedQuestion[]) {
  const importId = await uploaded(owner);
  return { importId, ids: await finish(owner, importId, data) };
}

const isRefused = (work: Promise<unknown>) =>
  work.then(
    () => false,
    () => true,
  );
const questionCount = async (user: UserClaims) =>
  (await db.select({ id: questions.id }).from(questions).where(eq(questions.createdBy, user.sub)))
    .length;

beforeAll(async () => {
  const shared = await getCurriculumTree(db, await register());
  details = {
    subjectId: shared.subjects[0]!.id,
    gradeId: shared.grades[0]!.id,
    curriculumId: null,
    topicId: null,
    subtopicId: null,
    difficulty: "easy",
    tags: ["Giữa kỳ"],
  };
});

afterAll(async () => {
  for (const id of users) await db.execute(sql`delete from auth.users where id = ${id}`);
  await close();
});

describe("uploading", () => {
  it("keeps the original and queues it", async () => {
    const parent = await register();
    const { files, storage } = memoryStorage();
    const id = await uploaded(parent, storage);
    expect(await getImport(db, parent, id)).toMatchObject({
      fileName: "Đề giữa kỳ.pdf",
      status: "queued",
      questions: [],
    });
    const key = `document-imports/${parent.sub}/${id}/original`;
    expect([...files]).toEqual([key]);
    expect(await getImportFileLink(db, storage, parent, id)).toBe(`https://files.example/${key}`);
    expect(await getImportFileLink(db, storage, parent, id, 1)).toBeNull();
  });

  it("keeps a file of answers beside the exam, and deletes both", async () => {
    const parent = await register();
    const { files, storage } = memoryStorage();
    const body = new Uint8Array([...pdf, ...png]);
    const send = (answersSize: number) =>
      createImport(
        db,
        storage,
        parent,
        { fileName: "de.pdf", details, createExam: false, answersSize },
        body,
      );

    // What the second part is, its first bytes decide, as with the exam.
    for (const wrong of [3, body.byteLength, body.byteLength + 1]) {
      expect(await send(wrong)).toHaveProperty("error");
    }
    expect([...files]).toEqual([]);

    const result = await send(png.byteLength);
    if ("error" in result) throw new Error(result.error);
    const prefix = `document-imports/${parent.sub}/${result.id}`;
    expect([...files].sort()).toEqual([`${prefix}/answers`, `${prefix}/original`]);
    expect((await listStoredFiles(db, parent)).sort()).toEqual([...files].sort());
    const [row] = await db.select().from(documentImports).where(eq(documentImports.id, result.id));
    expect(row).toMatchObject({
      fileType: "pdf",
      byteSize: pdf.byteLength,
      answersFileType: "png",
    });
    expect(await deleteImport(db, storage, parent, result.id)).toBe(true);
    expect([...files]).toEqual([]);
  });

  it("refuses other kinds of files, whatever their name", async () => {
    const { files, storage } = memoryStorage();
    const program = new TextEncoder().encode("MZ not a document");
    expect(await upload(await register(), storage, program)).toEqual({ error: "type" });
    expect(files.size).toBe(0);
  });

  it("limits the documents of a day, also when some are deleted or arrive together", async () => {
    const parent = await register();
    const { files, storage } = memoryStorage();
    for (let index = 0; index < MAX_IMPORTS_PER_DAY - 1; index++) {
      const id = await uploaded(parent, storage);
      expect(await deleteImport(db, storage, parent, id)).toBe(true);
    }
    expect(files.size).toBe(0);
    const last = await Promise.all([1, 2, 3].map(() => upload(parent, storage)));
    expect(last.filter((result) => "id" in result)).toHaveLength(1);
    expect(last.filter((result) => "error" in result && result.error === "tooMany")).toHaveLength(
      2,
    );
    expect(files.size).toBe(1);
  });
});

describe("review", () => {
  it("puts nothing in the question bank until its owner approves it, and then only once", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    expect(await questionCount(parent)).toBe(0);

    // Two clicks at the same time.
    const results = await Promise.all([1, 2].map(() => approveFoundQuestion(db, parent, ids[0]!)));
    const approved = results.filter((result) => result !== null);
    expect(approved).toHaveLength(1);
    expect(await questionCount(parent)).toBe(1);

    const { questionId } = approved[0] as { questionId: string };
    expect(await getQuestion(db, parent, questionId)).toMatchObject({
      status: "published",
      source: "Đề giữa kỳ.pdf, trang 1",
      score: 0.5,
      tags: ["giữa kỳ"],
    });
    const { questions: reviewed } = (await getImport(db, parent, importId))!;
    expect(reviewed).toMatchObject([{ status: "approved", questionId }]);
    // Approving is final.
    expect(await setRejected(db, parent, ids[0]!, true)).toBe(false);
    expect(await saveFoundQuestion(db, parent, ids[0]!, reviewed[0]!.input)).toBe(false);
  });

  it("does not approve a question without an answer until someone gives one", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found({ answers: [] }));
    const id = ids[0]!;
    expect(await approveFoundQuestion(db, parent, id)).toEqual({
      problems: [{ code: "noCorrectAnswer" }],
    });
    expect(await questionCount(parent)).toBe(0);

    const { input } = (await getFoundQuestion(db, parent, importId, id))!;
    const { body } = input;
    if (body.content.type !== "single_choice" || body.answerKey.type !== "single_choice") {
      throw new Error("Another type");
    }
    const answerKey = { ...body.answerKey, correctOptionId: body.content.options[1]!.id };
    const edited = { ...input, body: { content: body.content, answerKey } };
    expect(await saveFoundQuestion(db, parent, id, edited)).toBe(true);
    // The worker's version is kept beside it.
    const [row] = await db.select().from(extractedQuestions).where(eq(extractedQuestions.id, id));
    expect(row!.data.answers).toEqual([]);
    expect(await getFoundQuestion(db, parent, importId, id)).toMatchObject({ problems: [] });
    expect(await approveFoundQuestion(db, parent, id)).toHaveProperty("questionId");
  });

  it("reads a question again as another type", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    const essay = await getFoundQuestion(db, parent, importId, ids[0]!, "essay");
    expect(essay!.input.body.content.type).toBe("essay");
  });

  it("rejects, and takes it back", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    const id = ids[0]!;
    expect(await setRejected(db, parent, id, false)).toBe(false);
    expect(await setRejected(db, parent, id, true)).toBe(true);
    expect(await approveFoundQuestion(db, parent, id)).toBeNull();
    expect(await listImports(db, parent)).toMatchObject([
      { id: importId, rejected: 1, pending: 0 },
    ]);
    expect(await setRejected(db, parent, id, true)).toBe(false);
    expect(await setRejected(db, parent, id, false)).toBe(true);
    expect(await approveFoundQuestion(db, parent, id)).toHaveProperty("questionId");
  });

  it("adds a picture cut out of the document, and takes it away again", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found({ prompt: "Tính diện tích hình bên." }));
    const id = ids[0]!;
    const picture = await addQuestionImage(db, memoryStorage().storage, parent, png);
    await db
      .update(extractedQuestions)
      .set({ warnings: ["missingPicture"] })
      .where(eq(extractedQuestions.id, id));
    const current = () => getFoundQuestion(db, parent, importId, id);

    expect(await changeFoundPicture(db, parent, id, picture!)).toBe(true);
    const added = (await current())!;
    expect(imageIds(added.input.body.content.prompt)).toEqual([picture]);
    expect(added.warnings).toEqual([]);

    expect(await changeFoundPicture(db, parent, id, null)).toBe(true);
    const removed = (await current())!;
    expect(imageIds(removed.input.body.content.prompt)).toEqual([]);
    expect(removed.warnings).toEqual(["missingPicture"]);

    // Neither another person's picture, nor another person's question.
    const other = await register();
    const theirs = await addQuestionImage(db, memoryStorage().storage, other, png);
    expect(await changeFoundPicture(db, parent, id, theirs!)).toBe(false);
    expect(await changeFoundPicture(db, other, id, theirs!)).toBe(false);
    expect(await changeFoundPicture(db, other, id, null)).toBe(false);
  });

  it("records who decided", async () => {
    const parent = await register();
    const { ids } = await ready(parent, found());
    await approveFoundQuestion(db, parent, ids[0]!);
    const entries = await db
      .select({ actorId: auditLog.actorId })
      .from(auditLog)
      .where(and(eq(auditLog.tableName, "extracted_questions"), eq(auditLog.actorId, parent.sub)));
    expect(entries.length).toBeGreaterThan(0);
  });
});

describe("failures and deleting", () => {
  it("tries a failed document again, but not without end", async () => {
    const parent = await register();
    const id = await uploaded(parent);
    expect(await retryImport(db, parent, id)).toBe(false);
    const failNow = () =>
      db
        .update(documentImports)
        .set({ status: "failed", errorCode: "damaged" })
        .where(eq(documentImports.id, id));
    for (let retry = 0; retry < MAX_RETRIES; retry++) {
      await failNow();
      expect(await getImport(db, parent, id)).toMatchObject({ canRetry: true });
      expect(await retryImport(db, parent, id)).toBe(true);
      expect(await getImport(db, parent, id)).toMatchObject({ status: "queued", errorCode: null });
    }
    await failNow();
    expect(await getImport(db, parent, id)).toMatchObject({ canRetry: false });
    expect(await retryImport(db, parent, id)).toBe(false);
  });

  it("leads from a question of the bank back to its place in the document", async () => {
    const parent = await register();
    const { storage } = memoryStorage();
    const importId = await uploaded(parent, storage);
    const [foundId] = await finish(parent, importId, [found()]);
    const { questionId } = (await approveFoundQuestion(db, parent, foundId!)) as {
      questionId: string;
    };
    expect(await getQuestionSource(db, parent, questionId)).toMatchObject({
      importId,
      foundId,
      number: "1",
      pageNumber: 1,
      region: { x: 0.1, y: 0.1, width: 0.8, height: 0.1 },
      pages: [{ number: 1, hasImage: true }],
    });
    expect(await getQuestionSource(db, await register(), questionId)).toBeNull();

    // A correction shows in the document's review, although it is not published yet.
    const stored = (await getQuestion(db, parent, questionId))!;
    const [reviewed] = (await getImport(db, parent, importId))!.questions;
    const { details: own } = reviewed!.input;
    const body = {
      ...stored.body,
      content: { ...stored.body.content, prompt: richTextFromPlain("Số nào bé nhất?") },
    };
    expect(await updateQuestion(db, parent, questionId, { details: own, body })).toBe(true);
    const [corrected] = (await getImport(db, parent, importId))!.questions;
    expect(corrected).toMatchObject({ bank: { hasDraft: true, isArchived: false } });
    expect(corrected!.input.body.content).toEqual(body.content);

    await deleteImport(db, storage, parent, importId);
    expect(await getQuestionSource(db, parent, questionId)).toBeNull();
  });

  it("deletes the document and its files, and keeps approved questions", async () => {
    const parent = await register();
    const { files, storage } = memoryStorage();
    const importId = await uploaded(parent, storage);
    const ids = await finish(parent, importId, [found(), found({ number: "2" })]);
    files.add(`document-imports/${parent.sub}/${importId}/1`);
    // What deleting the account would have to remove.
    expect((await listStoredFiles(db, parent)).sort()).toEqual([...files].sort());

    const approved = await approveFoundQuestion(db, parent, ids[0]!);
    expect(await deleteImport(db, storage, parent, importId)).toBe(true);
    expect(files.size).toBe(0);
    expect(await getImport(db, parent, importId)).toBeNull();
    const { questionId } = approved as { questionId: string };
    expect(await getQuestion(db, parent, questionId)).toMatchObject({ status: "published" });
  });
});

describe("other people", () => {
  it("see and change nothing", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    const id = ids[0]!;
    const { files, storage } = memoryStorage();
    files.add("kept");
    const { input } = (await getFoundQuestion(db, parent, importId, id))!;
    for (const role of ["parent", "student"]) {
      const other = await register(role);
      expect(await listImports(db, other)).toEqual([]);
      expect(await getImport(db, other, importId)).toBeNull();
      expect(await getFoundQuestion(db, other, importId, id)).toBeNull();
      expect(await getImportFileLink(db, storage, other, importId)).toBeNull();
      expect(await getImportFileLink(db, storage, other, importId, 1)).toBeNull();
      expect(await saveFoundQuestion(db, other, id, input)).toBe(false);
      expect(await approveFoundQuestion(db, other, id)).toBeNull();
      expect(await setRejected(db, other, id, true)).toBe(false);
      expect(await deleteImport(db, storage, other, importId)).toBe(false);
      await db
        .update(documentImports)
        .set({ status: "failed", errorCode: "damaged" })
        .where(eq(documentImports.id, importId));
      expect(await retryImport(db, other, importId)).toBe(false);
    }
    expect(await getImport(db, parent, importId)).toMatchObject({
      questions: [{ status: "pending" }],
    });
  });

  it("cannot be impersonated, and the worker's records cannot be forged", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    const row = {
      ownerId: parent.sub,
      fileName: "a.pdf",
      fileType: "pdf" as const,
      byteSize: 1,
      // Someone else's file, which the worker would then read for them.
      storageKey: "document-imports/another/original",
      details,
    };
    const attempts = [
      withUserContext(db, parent, (tx) => tx.insert(documentImports).values(row)),
      withUserContext(db, parent, (tx) =>
        tx.update(documentImports).set({ storageKey: row.storageKey }),
      ),
      withUserContext(db, parent, (tx) =>
        tx.insert(documentImportPages).values({
          importId,
          ownerId: parent.sub,
          number: 2,
          text: "",
          isScanned: false,
          imageKey: row.storageKey,
        }),
      ),
      withUserContext(db, parent, (tx) =>
        tx
          .update(extractedQuestions)
          .set({ data: found({ answers: ["A"] }) })
          .where(eq(extractedQuestions.id, ids[0]!)),
      ),
    ];
    expect(await Promise.all(attempts.map(isRefused))).toEqual([true, true, true, true]);
  });

  it("are not a child on their parent's phone either", async () => {
    const parent = await register("parent");
    const { importId, ids } = await ready(parent, found());
    const studentId = await createFamilyStudent(
      db,
      parent,
      { displayName: "An", gradeLevel: null },
      () => "Gia đình",
    );
    const child = { ...parent, session_id: randomUUID() };
    expect(await enterStudentMode(db, child, studentId)).toBe(true);
    expect(await listImports(db, child)).toEqual([]);
    expect(await getImport(db, child, importId)).toBeNull();
    expect(await approveFoundQuestion(db, child, ids[0]!)).toBeNull();
    expect(await getImport(db, parent, importId)).not.toBeNull();
  });
});

it("approves several questions, but only complete ones of the user's own document", async () => {
  const user = await register();
  const other = await register();
  const { importId, ids } = await ready(user, found(), found({ answers: [] }), found());
  await setRejected(db, user, ids[2]!, true);
  expect(await approveFoundQuestions(db, other, importId, ids)).toBe(0);
  expect(await approveFoundQuestions(db, user, randomUUID(), ids)).toBe(0);
  expect(await approveFoundQuestions(db, user, importId, ids)).toBe(1);
  const statuses = (await getImport(db, user, importId))!.questions.map(({ status }) => status);
  expect(statuses).toEqual(["approved", "pending", "rejected"]);
  expect(await questionCount(user)).toBe(1);
});

describe("a draft exam", () => {
  /** With the exam that the worker makes, still empty. */
  async function readyWithExam(owner: UserClaims, prompts: string[]) {
    const { importId, ids } = await ready(owner, ...prompts.map((prompt) => found({ prompt })));
    const [exam] = await db
      .insert(exams)
      .values({
        createdBy: owner.sub,
        title: "Đề giữa kỳ",
        subjectId: details.subjectId,
        gradeId: details.gradeId,
        mode: "homework",
        maxAttempts: 1,
        shuffleQuestions: false,
        shuffleOptions: false,
        resultRelease: "immediate",
        allowReview: true,
      })
      .returning({ id: exams.id });
    const stated = {
      title: "Đề giữa kỳ",
      subject: null,
      grade: null,
      durationMinutes: null,
      instructions: null,
    };
    await db
      .update(documentImports)
      .set({ createExam: true, examId: exam!.id, examInfo: stated })
      .where(eq(documentImports.id, importId));
    return { importId, ids, examId: exam!.id };
  }
  const order = async (user: UserClaims, examId: string) =>
    (await getExam(db, user, examId))!.sections.map(({ questions: list }) =>
      list.map(({ excerpt }) =>
        excerpt
          .map((part) => ("text" in part ? part.text : ""))
          .join("")
          .trim(),
      ),
    );

  it("gets approved questions in the order of the document", async () => {
    const user = await register();
    const { importId, ids, examId } = await readyWithExam(user, ["Một?", "Hai?", "Ba?", "Bốn?"]);
    expect((await getImport(db, user, importId))!.exam).toMatchObject({
      id: examId,
      status: "draft",
    });
    expect(await getExamSource(db, user, examId)).toMatchObject({ importId, pending: 4 });

    await approveFoundQuestion(db, user, ids[2]!);
    await approveFoundQuestion(db, user, ids[0]!);
    expect(await order(user, examId)).toEqual([["Một?", "Ba?"]]);
    expect(await approveFoundQuestions(db, user, importId, [ids[3]!, ids[1]!, ids[0]!])).toBe(2);
    expect(await order(user, examId)).toEqual([["Một?", "Hai?", "Ba?", "Bốn?"]]);
    expect(await getExamSource(db, user, examId)).toMatchObject({ pending: 0 });
  });

  it("keeps what its owner made of it", async () => {
    const user = await register();
    const { ids, examId } = await readyWithExam(user, ["Một?", "Hai?", "Ba?"]);
    await approveFoundQuestion(db, user, ids[0]!);
    await approveFoundQuestion(db, user, ids[2]!);
    const exam = (await getExam(db, user, examId))!;
    const [one, three] = exam.sections[0]!.questions.map(({ id }) => id);
    const saved = await saveExam(db, user, examId, {
      details: examDetailsSchema.parse({ ...exam, title: "Tên mới", description: "" }),
      sections: [
        { title: "Phần khó", questions: [{ questionId: three!, points: 3 }] },
        { title: "Phần dễ", questions: [{ questionId: one!, points: null }] },
      ],
    });
    expect(saved).toEqual({ id: examId });
    await approveFoundQuestion(db, user, ids[1]!);
    expect(await order(user, examId)).toEqual([["Ba?"], ["Một?", "Hai?"]]);
    expect(await getExam(db, user, examId)).toMatchObject({ title: "Tên mới" });
  });

  it("takes no more questions once it is published, and may be deleted", async () => {
    const user = await register();
    const { importId, ids, examId } = await readyWithExam(user, ["Một?", "Hai?", "Ba?"]);
    await approveFoundQuestion(db, user, ids[0]!);
    await db.update(exams).set({ status: "published" }).where(eq(exams.id, examId));
    expect(await approveFoundQuestion(db, user, ids[1]!)).toHaveProperty("questionId");
    expect(await order(user, examId)).toEqual([["Một?"]]);
    await db.delete(exams).where(eq(exams.id, examId));
    expect((await getImport(db, user, importId))!.exam).toBeNull();
    expect(await approveFoundQuestion(db, user, ids[2]!)).toHaveProperty("questionId");
  });

  it("takes answers from the sheet on an official paper, without changing its questions", async () => {
    const user = await register();
    const { importId, ids, examId } = await readyWithExam(user, ["Một?", "Hai?"]);
    await setExamOfficial(db, user, examId, true);
    const answer = (foundId: string) => saveAnswers(db, user, importId, [set(foundId, "A")]);
    const questionIds = async () =>
      (await getExam(db, user, examId))!.sections.flatMap(({ questions: list }) =>
        list.map(({ id }) => id),
      );

    await approveFoundQuestion(db, user, ids[0]!);
    const before = await questionIds();
    // A question in the bank gets a new version, which the exam then uses.
    expect(await answer(ids[0]!)).toEqual({ saved: 1, refused: [] });
    expect(await questionIds()).toEqual(before);
    expect((await getExam(db, user, examId))!.sections[0]!.questions[0]).toMatchObject({
      version: 2,
      body: { answerKey: { type: "single_choice" } },
    });
    // One that still waits keeps its answer, and goes into the paper when approved.
    expect(await answer(ids[1]!)).toEqual({ saved: 1, refused: [] });
    await approveFoundQuestion(db, user, ids[1]!);
    expect(await order(user, examId)).toEqual([["Một?", "Hai?"]]);
  });

  it("keeps the questions of an official paper, apart from those still to be approved", async () => {
    const user = await register();
    const other = await register();
    const { ids, examId } = await readyWithExam(user, ["Một?", "Hai?", "Ba?"]);
    await approveFoundQuestion(db, user, ids[0]!);
    await approveFoundQuestion(db, user, ids[2]!);
    expect(await setExamOfficial(db, other, examId, true)).toBe(false);
    expect(await setExamOfficial(db, user, examId, true)).toBe(true);
    const exam = (await getExam(db, user, examId))!;
    const [one, three] = exam.sections[0]!.questions.map(({ id }) => id);
    const save = (...questions: (string | undefined)[]) =>
      saveExam(db, user, examId, {
        details: examDetailsSchema.parse({ ...exam, title: "Tên mới", description: "" }),
        sections: [
          {
            title: "Phần A",
            questions: questions.map((id) => ({ questionId: id!, points: 2 })),
          },
        ],
      });
    const extra = await readyWithExam(user, ["Thêm?"]);
    const added = await approveFoundQuestion(db, user, extra.ids[0]!);
    const { questionId } = added as { questionId: string };

    expect(await save(one)).toBe("official");
    expect(await save(three, one)).toBe("official");
    expect(await save(one, three, questionId)).toBe("official");
    expect(await save(one, questionId)).toBe("official");
    expect(await order(user, examId)).toEqual([["Một?", "Ba?"]]);
    // Its settings, its section's title and what a question is worth can still be changed.
    expect(await save(one, three)).toEqual({ id: examId });

    await db.update(exams).set({ status: "published" }).where(eq(exams.id, examId));
    await approveFoundQuestion(db, user, ids[1]!);
    expect(await order(user, examId)).toEqual([["Một?", "Hai?", "Ba?"]]);

    expect(await setExamOfficial(db, user, examId, false)).toBe(true);
    expect(await save(one)).toEqual({ id: examId });
  });
});

describe("a link", () => {
  const url = "https://example.com/de.pdf";
  const request = () => ({ url, details, createExam: true });
  const file =
    (content: string, isWebPage = false) =>
    async () => ({
      fileName: " Đề\n1.pdf ",
      bytes: new TextEncoder().encode(content),
      isWebPage,
    });

  it("is imported like an uploaded file", async () => {
    const user = await register();
    const { files, storage } = memoryStorage();
    const result = await createImportFromLink(db, storage, user, request(), file("%PDF-1.7\n"));
    if ("error" in result) throw new Error(result.error);
    expect(files).toEqual(new Set([`document-imports/${user.sub}/${result.id}/original`]));
    const [row] = await db.select().from(documentImports).where(eq(documentImports.id, result.id));
    expect(row).toMatchObject({ fileName: "Đề 1.pdf", fileType: "pdf", createExam: true });
  });

  it("is refused when it leads to something else", async () => {
    const user = await register();
    const { files, storage } = memoryStorage();
    const from = (download: Parameters<typeof createImportFromLink>[4]) =>
      createImportFromLink(db, storage, user, request(), download);
    expect(await from(file("<html>", true))).toEqual({ error: "webPage" });
    expect(await from(file("hello"))).toEqual({ error: "type" });
    expect(await from(async () => ({ error: "linkClosed" }))).toEqual({ error: "linkClosed" });
    expect(files.size).toBe(0);
  });
});

/** An exam without answers, as most documents are: a choice and a question with a number. */
const unanswered = () => [
  found({ answers: [] }),
  found({ number: "2", type: "short_answer", prompt: "6 + 6 = ?", options: [], answers: [] }),
];
const set = (foundId: string, ...answers: string[]) => ({ foundId, part: null, answers });
const answersIn = async (user: UserClaims, importId: string) => {
  const { rows } = await getAnswerSheet(db, user, importId);
  return rows.map(({ label, status, body }) => [label, status, body.content.type, answersOf(body)]);
};

describe("the answer sheet", () => {
  it("keeps answers of questions that wait, without approving them", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, ...unanswered());

    expect(
      await saveAnswers(db, parent, importId, [set(ids[0]!, "B"), set(ids[1]!, "12")]),
    ).toEqual({ saved: 2, refused: [] });

    expect(await answersIn(parent, importId)).toEqual([
      ["1", "pending", "single_choice", ["B"]],
      // A number is graded by itself.
      ["2", "pending", "numeric", ["12"]],
    ]);
    expect(await questionCount(parent)).toBe(0);
    expect(await approveFoundQuestions(db, parent, importId, ids)).toBe(2);
  });

  it("publishes another version of a question that is in the bank", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found(), unanswered()[1]!);
    expect(await approveFoundQuestions(db, parent, importId, ids)).toBe(2);

    expect(
      await saveAnswers(db, parent, importId, [set(ids[0]!, "A"), set(ids[1]!, "12")]),
    ).toEqual({ saved: 2, refused: [] });

    expect(await answersIn(parent, importId)).toEqual([
      ["1", "approved", "single_choice", ["A"]],
      ["2", "approved", "numeric", ["12"]],
    ]);
    const { rows } = await getAnswerSheet(db, parent, importId);
    for (const { questionId } of rows) {
      const question = await getQuestion(db, parent, questionId!);
      expect(question).toMatchObject({
        status: "published",
        latestVersion: 2,
        publishedVersion: 2,
      });
      expect(question!.type).toBe(question!.body.content.type);
    }
    // A question in the bank does not lose its answer.
    expect(await saveAnswers(db, parent, importId, [set(ids[0]!)])).toEqual({
      saved: 0,
      refused: [ids[0]],
    });
    // Its other types stay what they are.
    expect(
      await isRefused(
        withUserContext(db, parent, (tx) =>
          tx.update(questions).set({ type: "essay" }).where(eq(questions.id, rows[0]!.questionId!)),
        ),
      ),
    ).toBe(true);
  });

  it("leaves what does not fit, and what is someone else's", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, ...unanswered());
    expect(await saveAnswers(db, parent, importId, [set(ids[0]!, "E")])).toEqual({
      saved: 0,
      refused: [ids[0]],
    });
    const other = await register();
    expect(await getAnswerSheet(db, other, importId)).toEqual({ rows: [], file: null });
    expect(await saveAnswers(db, other, importId, [set(ids[0]!, "B")])).toEqual({
      saved: 0,
      refused: [ids[0]],
    });
    expect((await answersIn(parent, importId))[0]).toEqual(["1", "pending", "single_choice", []]);
  });

  it("takes a file of answers for a document that has been read, one at a time", async () => {
    const parent = await register();
    const { importId } = await ready(parent, ...unanswered());
    const { files, storage } = memoryStorage();
    const add = (user: UserClaims, bytes = pdf, id = importId) =>
      addAnswerFile(db, storage, user, id, "dap-an.pdf", bytes);

    expect(await add(parent, new TextEncoder().encode("1.A"))).toEqual({ error: "answersType" });
    expect(await add(await register())).toEqual({ error: "notFound" });
    expect(await add(parent, pdf, await uploaded(parent))).toEqual({ error: "notFound" });
    expect([...files]).toEqual([]);

    const added = await add(parent);
    expect(added).toHaveProperty("id");
    expect(await add(parent)).toEqual({ error: "answersBusy" });
    expect([...files]).toHaveLength(1);
    expect((await getAnswerSheet(db, parent, importId)).file).toMatchObject({
      fileName: "dap-an.pdf",
      status: "queued",
      answers: [],
    });
    expect(await getAnswerFileLink(db, storage, parent, importId)).toContain("/answers-");
    expect(await getAnswerFileLink(db, storage, await register(), importId)).toBeNull();

    // Only the server writes these rows.
    expect(
      await isRefused(
        withUserContext(db, parent, (tx) =>
          tx.update(importAnswerFiles).set({ storageKey: "another" }),
        ),
      ),
    ).toBe(true);
    const studentId = await createFamilyStudent(
      db,
      parent,
      { displayName: "Bé Na", gradeLevel: 4 },
      () => "Gia đình",
    );
    const device = { ...parent, session_id: randomUUID() };
    expect(await enterStudentMode(db, device, studentId)).toBe(true);
    expect(await getAnswerSheet(db, device, importId)).toEqual({ rows: [], file: null });
  });
});

describe("suggestions of a language model", () => {
  const suggestionsFor = async (user: UserClaims, importId: string) => {
    const { rows } = await getAnswerSheet(db, user, importId);
    return getSuggestions(db, user, importId, rows);
  };
  /** Does what the worker does at the end. */
  const answer = (id: string, suggestions: SuggestedAnswer[]) =>
    db
      .update(importAnswerSuggestions)
      .set({ status: "ready", model: "test", suggestions, finishedAt: new Date() })
      .where(eq(importAnswerSuggestions.id, id));
  const suggestion = (key: string, value: string): SuggestedAnswer => ({
    key,
    answer: value,
    reason: "Vì thế.",
    sure: true,
  });
  async function asked(user: UserClaims, importId: string) {
    const result = await requestSuggestions(db, user, importId);
    if ("error" in result) throw new Error(result.error);
    const [row] = await db
      .select()
      .from(importAnswerSuggestions)
      .where(eq(importAnswerSuggestions.id, result.id));
    return row!;
  }

  it("asks only about questions without an answer, and changes none of them", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found(), ...unanswered());

    const run = await asked(parent, importId);
    expect(run.questions).toEqual([
      expect.objectContaining({ key: ids[1], type: "single_choice", options: ["1", "2"] }),
      expect.objectContaining({ key: ids[2], type: "short_answer", prompt: "6 + 6 = ?" }),
    ]);
    expect(await requestSuggestions(db, parent, importId)).toEqual({ error: "busy" });

    const before = await answersIn(parent, importId);
    await answer(run.id, [suggestion(ids[1]!, "B"), suggestion(ids[2]!, "12")]);
    expect((await suggestionsFor(parent, importId)).byKey).toMatchObject({
      [ids[1]!]: { answer: "B" },
      [ids[2]!]: { answer: "12" },
    });
    // A suggestion is no answer: nothing can be approved or graded with it.
    expect(await answersIn(parent, importId)).toEqual(before);
    expect(await approveFoundQuestions(db, parent, importId, [ids[1]!])).toBe(0);

    // Taken over and saved by a person, it is one, and the model is not asked about it again.
    expect(await saveAnswers(db, parent, importId, [set(ids[1]!, "B")])).toMatchObject({
      saved: 1,
    });
    expect((await asked(parent, importId)).questions.map(({ key }) => key)).toEqual([ids[2]]);
    // What was suggested before stays while the newest request waits.
    expect((await suggestionsFor(parent, importId)).byKey[ids[2]!]).toBeDefined();
  });

  it("notes the subject that picks the model: the questions' own, or the one chosen", async () => {
    const parent = await register();
    const { importId } = await ready(parent, ...unanswered());
    const run = await asked(parent, importId);
    expect(run.subjectId).toBe(details.subjectId);
    await answer(run.id, []);

    const [, other] = (await getCurriculumTree(db, parent)).subjects;
    await requestSuggestions(db, parent, importId, other!.id);
    expect((await suggestionsFor(parent, importId)).run?.subjectId).toBe(other!.id);
    // Not a subject that the user cannot see.
    expect(await requestSuggestions(db, parent, importId, randomUUID())).toEqual({
      error: "notFound",
    });
  });

  it("drops a suggestion for a question that has been worded differently since", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, ...unanswered());
    const run = await asked(parent, importId);
    await answer(run.id, [suggestion(ids[1]!, "12")]);
    expect((await suggestionsFor(parent, importId)).byKey[ids[1]!]).toBeDefined();

    await db
      .update(extractedQuestions)
      .set({ data: found({ type: "short_answer", prompt: "7 + 7 = ?", options: [], answers: [] }) })
      .where(eq(extractedQuestions.id, ids[1]!));
    expect((await suggestionsFor(parent, importId)).byKey).toEqual({});
  });

  it("is refused when nothing is missing, and to anyone but the owner", async () => {
    const parent = await register();
    const { importId: complete } = await ready(parent, found());
    expect(await requestSuggestions(db, parent, complete)).toEqual({ error: "nothing" });

    const { importId } = await ready(parent, ...unanswered());
    expect(await requestSuggestions(db, await register(), importId)).toEqual({
      error: "notFound",
    });
    await asked(parent, importId);
    expect((await suggestionsFor(await register(), importId)).run).toBeNull();
    // Only the server and the worker write these rows.
    expect(
      await isRefused(
        withUserContext(db, parent, (tx) =>
          tx.update(importAnswerSuggestions).set({ questions: [] }),
        ),
      ),
    ).toBe(true);

    const studentId = await createFamilyStudent(
      db,
      parent,
      { displayName: "Bé Na", gradeLevel: 4 },
      () => "Gia đình",
    );
    const device = { ...parent, session_id: randomUUID() };
    expect(await enterStudentMode(db, device, studentId)).toBe(true);
    expect((await getSuggestions(db, device, importId, [])).run).toBeNull();
    expect(await requestSuggestions(db, device, importId)).toEqual({ error: "notFound" });
  });
});

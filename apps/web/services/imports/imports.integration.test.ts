import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  auditLog,
  documentImportPages,
  documentImports,
  extractedQuestions,
  questions,
} from "@studyflow/database/schema";
import type { ExtractedQuestion } from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_IMPORTS_PER_DAY, MAX_RETRIES, type ImportRequest } from "@/lib/import-schemas";
import { getCurriculumTree } from "@/services/curriculum";
import { listStoredFiles } from "@/services/files";
import type { Storage } from "@/services/files/storage";
import { getQuestion } from "@/services/questions";
import { enterStudentMode } from "@/services/student-mode";
import { createFamilyStudent } from "@/services/students";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  approveFoundQuestion,
  createImport,
  deleteImport,
  getFoundQuestion,
  getImport,
  getImportFileLink,
  listImports,
  retryImport,
  saveFoundQuestion,
  setRejected,
} from ".";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 5 });
const users: string[] = [];
const pdf = new TextEncoder().encode("%PDF-1.7\n");

async function register(role = "teacher"): Promise<UserClaims> {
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
  };
  return { files, storage };
}

let details: ImportRequest["details"];

const upload = (user: UserClaims, storage = memoryStorage().storage, bytes = pdf) =>
  createImport(db, storage, user, { fileName: "Đề giữa kỳ.pdf", details }, bytes);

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
    const teacher = await register();
    const { files, storage } = memoryStorage();
    const id = await uploaded(teacher, storage);
    expect(await getImport(db, teacher, id)).toMatchObject({
      fileName: "Đề giữa kỳ.pdf",
      status: "queued",
      questions: [],
    });
    const key = `document-imports/${teacher.sub}/${id}/original`;
    expect([...files]).toEqual([key]);
    expect(await getImportFileLink(db, storage, teacher, id)).toBe(`https://files.example/${key}`);
    expect(await getImportFileLink(db, storage, teacher, id, 1)).toBeNull();
  });

  it("refuses other kinds of files, whatever their name", async () => {
    const { files, storage } = memoryStorage();
    const program = new TextEncoder().encode("MZ not a document");
    expect(await upload(await register(), storage, program)).toEqual({ error: "type" });
    expect(files.size).toBe(0);
  });

  it("limits the documents of a day, also when some are deleted or arrive together", async () => {
    const teacher = await register();
    const { files, storage } = memoryStorage();
    for (let index = 0; index < MAX_IMPORTS_PER_DAY - 1; index++) {
      const id = await uploaded(teacher, storage);
      expect(await deleteImport(db, storage, teacher, id)).toBe(true);
    }
    expect(files.size).toBe(0);
    const last = await Promise.all([1, 2, 3].map(() => upload(teacher, storage)));
    expect(last.filter((result) => "id" in result)).toHaveLength(1);
    expect(last.filter((result) => "error" in result && result.error === "tooMany")).toHaveLength(
      2,
    );
    expect(files.size).toBe(1);
  });
});

describe("review", () => {
  it("puts nothing in the question bank until its owner approves it, and then only once", async () => {
    const teacher = await register();
    const { importId, ids } = await ready(teacher, found());
    expect(await questionCount(teacher)).toBe(0);

    // Two clicks at the same time.
    const results = await Promise.all([1, 2].map(() => approveFoundQuestion(db, teacher, ids[0]!)));
    const approved = results.filter((result) => result !== null);
    expect(approved).toHaveLength(1);
    expect(await questionCount(teacher)).toBe(1);

    const { questionId } = approved[0] as { questionId: string };
    expect(await getQuestion(db, teacher, questionId)).toMatchObject({
      status: "published",
      source: "Đề giữa kỳ.pdf, trang 1",
      score: 0.5,
      tags: ["giữa kỳ"],
    });
    const { questions: reviewed } = (await getImport(db, teacher, importId))!;
    expect(reviewed).toMatchObject([{ status: "approved", questionId }]);
    // Approving is final.
    expect(await setRejected(db, teacher, ids[0]!, true)).toBe(false);
    expect(await saveFoundQuestion(db, teacher, ids[0]!, reviewed[0]!.input)).toBe(false);
  });

  it("does not approve a question without an answer until someone gives one", async () => {
    const teacher = await register();
    const { importId, ids } = await ready(teacher, found({ answers: [] }));
    const id = ids[0]!;
    expect(await approveFoundQuestion(db, teacher, id)).toEqual({
      problems: [{ code: "noCorrectAnswer" }],
    });
    expect(await questionCount(teacher)).toBe(0);

    const { input } = (await getFoundQuestion(db, teacher, importId, id))!;
    const { body } = input;
    if (body.content.type !== "single_choice" || body.answerKey.type !== "single_choice") {
      throw new Error("Another type");
    }
    const answerKey = { ...body.answerKey, correctOptionId: body.content.options[1]!.id };
    const edited = { ...input, body: { content: body.content, answerKey } };
    expect(await saveFoundQuestion(db, teacher, id, edited)).toBe(true);
    // The worker's version is kept beside it.
    const [row] = await db.select().from(extractedQuestions).where(eq(extractedQuestions.id, id));
    expect(row!.data.answers).toEqual([]);
    expect(await getFoundQuestion(db, teacher, importId, id)).toMatchObject({ problems: [] });
    expect(await approveFoundQuestion(db, teacher, id)).toHaveProperty("questionId");
  });

  it("reads a question again as another type", async () => {
    const teacher = await register();
    const { importId, ids } = await ready(teacher, found());
    const essay = await getFoundQuestion(db, teacher, importId, ids[0]!, "essay");
    expect(essay!.input.body.content.type).toBe("essay");
  });

  it("rejects, and takes it back", async () => {
    const teacher = await register();
    const { importId, ids } = await ready(teacher, found());
    const id = ids[0]!;
    expect(await setRejected(db, teacher, id, false)).toBe(false);
    expect(await setRejected(db, teacher, id, true)).toBe(true);
    expect(await approveFoundQuestion(db, teacher, id)).toBeNull();
    expect(await listImports(db, teacher)).toMatchObject([
      { id: importId, rejected: 1, pending: 0 },
    ]);
    expect(await setRejected(db, teacher, id, true)).toBe(false);
    expect(await setRejected(db, teacher, id, false)).toBe(true);
    expect(await approveFoundQuestion(db, teacher, id)).toHaveProperty("questionId");
  });

  it("records who decided", async () => {
    const teacher = await register();
    const { ids } = await ready(teacher, found());
    await approveFoundQuestion(db, teacher, ids[0]!);
    const entries = await db
      .select({ actorId: auditLog.actorId })
      .from(auditLog)
      .where(and(eq(auditLog.tableName, "extracted_questions"), eq(auditLog.actorId, teacher.sub)));
    expect(entries.length).toBeGreaterThan(0);
  });
});

describe("failures and deleting", () => {
  it("tries a failed document again, but not without end", async () => {
    const teacher = await register();
    const id = await uploaded(teacher);
    expect(await retryImport(db, teacher, id)).toBe(false);
    const failNow = () =>
      db
        .update(documentImports)
        .set({ status: "failed", errorCode: "damaged" })
        .where(eq(documentImports.id, id));
    for (let retry = 0; retry < MAX_RETRIES; retry++) {
      await failNow();
      expect(await getImport(db, teacher, id)).toMatchObject({ canRetry: true });
      expect(await retryImport(db, teacher, id)).toBe(true);
      expect(await getImport(db, teacher, id)).toMatchObject({ status: "queued", errorCode: null });
    }
    await failNow();
    expect(await getImport(db, teacher, id)).toMatchObject({ canRetry: false });
    expect(await retryImport(db, teacher, id)).toBe(false);
  });

  it("deletes the document and its files, and keeps approved questions", async () => {
    const teacher = await register();
    const { files, storage } = memoryStorage();
    const importId = await uploaded(teacher, storage);
    const ids = await finish(teacher, importId, [found(), found({ number: "2" })]);
    files.add(`document-imports/${teacher.sub}/${importId}/1`);
    // What deleting the account would have to remove.
    expect((await listStoredFiles(db, teacher)).sort()).toEqual([...files].sort());

    const approved = await approveFoundQuestion(db, teacher, ids[0]!);
    expect(await deleteImport(db, storage, teacher, importId)).toBe(true);
    expect(files.size).toBe(0);
    expect(await getImport(db, teacher, importId)).toBeNull();
    const { questionId } = approved as { questionId: string };
    expect(await getQuestion(db, teacher, questionId)).toMatchObject({ status: "published" });
  });
});

describe("other people", () => {
  it("see and change nothing", async () => {
    const teacher = await register();
    const { importId, ids } = await ready(teacher, found());
    const id = ids[0]!;
    const { files, storage } = memoryStorage();
    files.add("kept");
    const { input } = (await getFoundQuestion(db, teacher, importId, id))!;
    for (const role of ["teacher", "parent", "student"]) {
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
    expect(await getImport(db, teacher, importId)).toMatchObject({
      questions: [{ status: "pending" }],
    });
  });

  it("cannot be impersonated, and the worker's records cannot be forged", async () => {
    const teacher = await register();
    const { importId, ids } = await ready(teacher, found());
    const row = {
      ownerId: teacher.sub,
      fileName: "a.pdf",
      fileType: "pdf" as const,
      byteSize: 1,
      // Someone else's file, which the worker would then read for them.
      storageKey: "document-imports/another/original",
      details,
    };
    const attempts = [
      withUserContext(db, teacher, (tx) => tx.insert(documentImports).values(row)),
      withUserContext(db, teacher, (tx) =>
        tx.update(documentImports).set({ storageKey: row.storageKey }),
      ),
      withUserContext(db, teacher, (tx) =>
        tx.insert(documentImportPages).values({
          importId,
          ownerId: teacher.sub,
          number: 2,
          text: "",
          isScanned: false,
          imageKey: row.storageKey,
        }),
      ),
      withUserContext(db, teacher, (tx) =>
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

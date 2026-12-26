import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  documentImportPages,
  documentImports,
  extractedQuestions,
  importQuestionRereads,
} from "@studyflow/database/schema";
import type { ExtractedQuestion } from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MAX_REREADS_PER_DAY } from "@/lib/import-schemas";
import { getCurriculumTree } from "@/services/curriculum";
import type { Storage } from "@/services/files/storage";
import { enterStudentMode } from "@/services/student-mode";
import { createFamilyStudent } from "@/services/students";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import { approveFoundQuestion, deleteImport, getImport, saveFoundQuestion } from ".";
import { applyReread, discardReread, getRereads, requestReread } from "./rereads";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 5 });
const users: string[] = [];
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const region = { x: 0.1, y: 0.2, width: 0.8, height: 0.2 };

async function register(): Promise<UserClaims> {
  const id = randomUUID();
  users.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id}@example.com`},
      ${JSON.stringify({ account_role: "parent", display_name: "Hoa" })}::jsonb)`);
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

const found = (changes: Partial<ExtractedQuestion> = {}): ExtractedQuestion => ({
  number: "1",
  type: "single_choice",
  prompt: "Số nào lớn nhất?",
  options: ["1", "2"],
  left: [],
  right: [],
  unit: "",
  answers: [],
  explanation: null,
  score: 0.5,
  questions: [],
  ...changes,
});

let details: Record<string, unknown>;

/** A document that the worker has read, with these questions on its first page. */
async function ready(owner: UserClaims, ...data: ExtractedQuestion[]) {
  const importId = randomUUID();
  const ownerId = owner.sub;
  await db.insert(documentImports).values({
    id: importId,
    ownerId,
    fileName: "de.pdf",
    fileType: "pdf",
    byteSize: 1,
    storageKey: `document-imports/${ownerId}/${importId}/original`,
    details,
    status: "ready",
    method: "rules",
  });
  await db.insert(documentImportPages).values({
    importId,
    ownerId,
    number: 1,
    text: "",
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
        region,
        data: question,
        confidence: 0.75,
        warnings: [],
      })),
    )
    .returning({ id: extractedQuestions.id });
  return { importId, ids: rows.map(({ id }) => id) };
}

/** Does what the worker does at the end. */
const read = (id: string, data: ExtractedQuestion) =>
  db
    .update(importQuestionRereads)
    .set({ status: "ready", data, confidence: 0.95, warnings: [], finishedAt: new Date() })
    .where(eq(importQuestionRereads.id, id));

async function asked(
  owner: UserClaims,
  importId: string,
  foundId: string | null,
  data: ExtractedQuestion,
  storage = memoryStorage().storage,
) {
  const result = await requestReread(db, storage, owner, importId, foundId, { page: 1, region });
  if ("error" in result) throw new Error(result.error);
  await read(result.id, data);
  return result.id;
}

const numbers = async (owner: UserClaims, importId: string) =>
  (await getImport(db, owner, importId))!.questions.map(({ number }) => number);

beforeAll(async () => {
  const shared = await getCurriculumTree(db, await register());
  details = {
    subjectId: shared.subjects[0]!.id,
    gradeId: shared.grades[0]!.id,
    curriculumId: null,
    topicId: null,
    subtopicId: null,
    difficulty: "easy",
    tags: [],
  };
});

afterAll(async () => {
  for (const id of users) await db.execute(sql`delete from auth.users where id = ${id}`);
  await close();
});

describe("reading one question again", () => {
  it("changes nothing until the owner takes it over, and keeps the answer", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found({ options: ["1", "2 Câu 2"] }));
    const id = ids[0]!;
    const before = (await getImport(db, parent, importId))!.questions[0]!;
    // The parent has set an answer before noticing the mistake.
    const { body, details: own } = before.input;
    if (body.content.type !== "single_choice" || body.answerKey.type !== "single_choice") {
      throw new Error("single choice expected");
    }
    body.answerKey.correctOptionId = body.content.options[1]!.id;
    await saveFoundQuestion(db, parent, id, { details: { ...own, difficulty: "hard" }, body });

    const reread = await asked(parent, importId, id, found());
    const waiting = await getRereads(db, parent, importId);
    expect(waiting.byQuestion[id]).toMatchObject({ status: "ready", result: { number: "1" } });
    expect(waiting.byQuestion[id]!.result!.problems).toEqual([]);
    expect((await getImport(db, parent, importId))!.questions[0]!.input.body).toEqual(body);

    expect(await applyReread(db, null, parent, reread)).toEqual({ foundId: id });
    const after = (await getImport(db, parent, importId))!.questions[0]!;
    expect(after.input.details.difficulty).toBe("hard");
    expect(after.problems).toEqual([]);
    expect(after.confidence).toBe("high");
    const changed = after.input.body;
    if (changed.content.type !== "single_choice" || changed.answerKey.type !== "single_choice") {
      throw new Error("single choice expected");
    }
    expect(changed.content.options).toHaveLength(2);
    expect(changed.answerKey.correctOptionId).toBe(changed.content.options[1]!.id);
    expect(await getRereads(db, parent, importId)).toEqual({ byQuestion: {}, added: null });
    expect(await applyReread(db, null, parent, reread)).toBeNull();
  });

  it("adds a question that was missed, in its place", async () => {
    const parent = await register();
    const { importId } = await ready(parent, found(), found({ number: "3" }));
    const reread = await asked(parent, importId, null, found({ number: "2" }));
    expect((await getRereads(db, parent, importId)).added).toMatchObject({ status: "ready" });
    expect(await numbers(parent, importId)).toEqual(["1", "3"]);
    expect(await applyReread(db, null, parent, reread)).not.toBeNull();
    expect(await numbers(parent, importId)).toEqual(["1", "2", "3"]);

    const last = await asked(parent, importId, null, found({ number: "4" }));
    await applyReread(db, null, parent, last);
    expect(await numbers(parent, importId)).toEqual(["1", "2", "3", "4"]);
  });

  it("can be dropped, and a photo goes with it", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    const { files, storage } = memoryStorage();
    const photo = await requestReread(db, storage, parent, importId, ids[0]!, { photo: png });
    expect(files.size).toBe(1);
    // A later request for the same question replaces the earlier one.
    const again = await requestReread(db, storage, parent, importId, ids[0]!, { photo: png });
    expect(files.size).toBe(1);
    expect(await discardReread(db, storage, parent, (photo as { id: string }).id)).toBe(false);
    expect(await discardReread(db, storage, parent, (again as { id: string }).id)).toBe(true);
    expect(files.size).toBe(0);

    await requestReread(db, storage, parent, importId, ids[0]!, { photo: png });
    expect(await deleteImport(db, storage, parent, importId)).toBe(true);
    expect(files.size).toBe(0);
  });

  it("is refused for a question that was decided on, and too often", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found({ answers: ["B"] }));
    const reread = await asked(parent, importId, ids[0]!, found());
    expect(await approveFoundQuestion(db, parent, ids[0]!)).toHaveProperty("questionId");
    expect(await applyReread(db, null, parent, reread)).toBeNull();
    expect((await getRereads(db, parent, importId)).byQuestion).toEqual({});
    const source = { page: 1, region };
    expect(await requestReread(db, null, parent, importId, ids[0]!, source)).toEqual({
      error: "notFound",
    });
    for (let count = 1; count < MAX_REREADS_PER_DAY; count += 1) {
      expect(await requestReread(db, null, parent, importId, null, source)).toHaveProperty("id");
    }
    expect(await requestReread(db, null, parent, importId, null, source)).toEqual({
      error: "rereadTooMany",
    });
  });

  it("is closed to others, and to a child on their parent's phone", async () => {
    const parent = await register();
    const { importId, ids } = await ready(parent, found());
    const reread = await asked(parent, importId, ids[0]!, found({ prompt: "Số nào bé nhất?" }));
    const studentId = await createFamilyStudent(
      db,
      parent,
      { displayName: "An", gradeLevel: null },
      () => "Gia đình",
    );
    const child = { ...parent, session_id: randomUUID() };
    expect(await enterStudentMode(db, child, studentId)).toBe(true);
    for (const other of [await register(), child]) {
      expect(await getRereads(db, other, importId)).toEqual({ byQuestion: {}, added: null });
      expect(await requestReread(db, null, other, importId, ids[0]!, { page: 1, region })).toEqual({
        error: "notFound",
      });
      expect(await applyReread(db, null, other, reread)).toBeNull();
      expect(await discardReread(db, null, other, reread)).toBe(false);
    }
    // Only the worker writes what was read.
    const forged = withUserContext(db, parent, (tx) =>
      tx.update(importQuestionRereads).set({ storageKey: "document-imports/another/original" }),
    );
    await expect(forged).rejects.toThrow();
    expect((await getRereads(db, parent, importId)).byQuestion[ids[0]!]).toBeDefined();
  });
});

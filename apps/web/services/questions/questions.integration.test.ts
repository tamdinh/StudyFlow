import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  curricula,
  questionAssets,
  questions,
  questionTagRelations,
  questionTags,
  questionVersions,
  subjects,
  topics,
} from "@studyflow/database/schema";
import {
  emptyBody,
  richTextFromPlain,
  type QuestionBody,
  type RichText,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  questionFiltersSchema,
  questionInputSchema,
  type QuestionInput,
} from "@/lib/question-schemas";
import {
  addToCurriculum,
  deleteFromCurriculum,
  getCurriculumTree,
  renameInCurriculum,
} from "@/services/curriculum";
import { deleteAccount } from "@/services/identity";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  changeStatus,
  createQuestion,
  createQuestions,
  deleteQuestion,
  discardDraft,
  duplicateQuestion,
  getQuestion,
  listQuestions,
  listTags,
  publishQuestion,
  updateQuestion,
} from ".";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 5 });
const users: string[] = [];

async function register(role = "parent"): Promise<UserClaims> {
  const id = randomUUID();
  users.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id}@example.com`},
      ${JSON.stringify({ account_role: role, display_name: "Hoa" })}::jsonb)`);
  return { sub: id, role: "authenticated" };
}

let shared: Awaited<ReturnType<typeof getCurriculumTree>>;

function trueFalse(prompt: string, correct: boolean | null = true): QuestionBody {
  const { content, answerKey } = emptyBody("true_false");
  return {
    content: { ...content, prompt: richTextFromPlain(prompt) },
    answerKey: { ...answerKey, correct },
  } as QuestionBody;
}

function input(body: QuestionBody, details: Partial<QuestionInput["details"]> = {}): QuestionInput {
  return questionInputSchema.parse({
    details: {
      subjectId: shared.subjects[0]!.id,
      gradeId: shared.grades[0]!.id,
      curriculumId: null,
      topicId: null,
      subtopicId: null,
      difficulty: "easy",
      tags: [],
      score: 1,
      estimatedSeconds: null,
      ...details,
      source: details.source ?? "",
    },
    body,
  });
}

const isRefused = (work: Promise<unknown>) =>
  work.then(
    () => false,
    () => true,
  );
const filters = (values: Record<string, unknown> = {}) => questionFiltersSchema.parse(values);
const search = async (user: UserClaims, values: Record<string, unknown> = {}) =>
  (await listQuestions(db, user, filters(values))).questions
    .map(({ excerpt }) =>
      excerpt
        .map((part) => ("text" in part ? part.text : ""))
        .join("")
        .trim(),
    )
    .sort();

beforeAll(async () => {
  shared = await getCurriculumTree(db, await register());
});

afterAll(async () => {
  for (const id of users) await db.execute(sql`delete from auth.users where id = ${id}`);
  await close();
});

describe("the life of a question", () => {
  it("keeps every published version as it was", async () => {
    const author = await register();
    const id = (await createQuestion(db, author, input(trueFalse("Một"))))!;
    expect(await getQuestion(db, author, id)).toMatchObject({ status: "draft", version: 1 });

    // A draft changes in place.
    expect(await updateQuestion(db, author, id, input(trueFalse("Hai")))).toBe(true);
    expect((await getQuestion(db, author, id))?.versions).toHaveLength(1);
    expect(await publishQuestion(db, author, id)).toBe("published");

    // Changing only the details makes no new version. Changing the content does.
    await updateQuestion(db, author, id, input(trueFalse("Hai"), { difficulty: "hard" }));
    expect(await getQuestion(db, author, id)).toMatchObject({
      difficulty: "hard",
      latestVersion: 1,
    });
    await updateQuestion(db, author, id, input(trueFalse("Ba")));
    expect(await getQuestion(db, author, id)).toMatchObject({
      status: "published",
      latestVersion: 2,
      publishedVersion: 1,
    });
    expect(await search(author, { q: "ba" })).toEqual(["Ba"]);
    expect((await getQuestion(db, author, id, 1))?.body).toEqual(trueFalse("Hai"));

    expect(await discardDraft(db, author, id)).toBe(true);
    expect(await discardDraft(db, author, id)).toBe(false);
    expect(await getQuestion(db, author, id)).toMatchObject({ latestVersion: 1 });
    expect(await search(author, { q: "hai" })).toEqual(["Hai"]);

    await updateQuestion(db, author, id, input(trueFalse("Bốn")));
    expect(await publishQuestion(db, author, id)).toBe("published");
    expect((await getQuestion(db, author, id))?.versions.map((v) => v.version)).toEqual([2, 1]);

    // Not even the owner of the database can change or remove what was published.
    const version = eq(questionVersions.questionId, id);
    expect(await isRefused(db.update(questionVersions).set({ score: 9 }).where(version))).toBe(
      true,
    );
    expect(await isRefused(db.delete(questionVersions).where(version))).toBe(true);
    expect(await deleteQuestion(db, author, id)).toBe(false);
  });

  it("does not publish an unfinished question", async () => {
    const author = await register();
    const id = (await createQuestion(db, author, input(trueFalse("", null))))!;
    expect(await publishQuestion(db, author, id)).toEqual([
      { code: "promptEmpty" },
      { code: "noCorrectAnswer" },
    ]);
    expect(await getQuestion(db, author, id)).toMatchObject({ status: "draft" });
    expect(await deleteQuestion(db, author, id)).toBe(true);
    expect(await getQuestion(db, author, id)).toBeNull();
  });

  it("makes one new version when two changes arrive together", async () => {
    const author = await register();
    const id = (await createQuestion(db, author, input(trueFalse("Một"))))!;
    await publishQuestion(db, author, id);
    const results = await Promise.all(
      ["Hai", "Ba", "Bốn"].map((prompt) =>
        updateQuestion(db, author, id, input(trueFalse(prompt))),
      ),
    );
    expect(results).toEqual([true, true, true]);
    expect((await getQuestion(db, author, id))?.versions).toHaveLength(2);
  });

  it("moves only between states that make sense", async () => {
    const author = await register();
    const id = (await createQuestion(db, author, input(trueFalse("Một"))))!;
    const status = async () => (await getQuestion(db, author, id))?.status;
    expect(await changeStatus(db, author, id, "backToDraft")).toBe(false);
    expect(await changeStatus(db, author, id, "requestReview")).toBe(true);
    expect(await changeStatus(db, author, id, "archive")).toBe(true);
    expect(await updateQuestion(db, author, id, input(trueFalse("Hai")))).toBe(false);
    expect(await publishQuestion(db, author, id)).toBe("notFound");
    expect(await search(author)).toEqual([]);
    expect(await search(author, { status: "archived" })).toEqual(["Một"]);
    await changeStatus(db, author, id, "restore");
    expect(await status()).toBe("draft");
    await publishQuestion(db, author, id);
    await changeStatus(db, author, id, "archive");
    await changeStatus(db, author, id, "restore");
    expect(await status()).toBe("published");
  });

  it("copies a question into a separate draft", async () => {
    const author = await register();
    const id = (await createQuestion(db, author, input(trueFalse("Một"), { tags: ["ôn tập"] })))!;
    await publishQuestion(db, author, id);
    const copy = (await duplicateQuestion(db, author, id))!;
    expect(await getQuestion(db, author, copy)).toMatchObject({
      status: "draft",
      tags: ["ôn tập"],
      body: trueFalse("Một"),
    });
    await updateQuestion(db, author, copy, input(trueFalse("Hai")));
    expect((await getQuestion(db, author, id))?.body).toEqual(trueFalse("Một"));
  });

  it("scores a passage as the sum of its questions", async () => {
    const author = await register();
    const child = trueFalse("a");
    const reading = emptyBody("reading");
    const body = {
      content: {
        ...reading.content,
        questions: [
          { id: "a", score: 0.1, content: child.content },
          { id: "b", score: 0.2, content: child.content },
        ],
      },
      answerKey: {
        ...reading.answerKey,
        answers: [
          { id: "a", key: child.answerKey },
          { id: "b", key: child.answerKey },
        ],
      },
    } as QuestionBody;
    const id = (await createQuestion(db, author, input(body, { score: 50 })))!;
    expect((await getQuestion(db, author, id))?.score).toBe(0.3);
  });
});

describe("finding questions", () => {
  it("searches without accents and combines filters", async () => {
    const author = await register();
    const [first, second] = shared.grades;
    await createQuestions(db, author, [
      input(trueFalse("Phân số bằng nhau"), { tags: ["ôn tập", "chương 1"] }),
      input(trueFalse("Số nguyên tố"), { tags: ["ôn tập"], difficulty: "hard" }),
      input(trueFalse("100% đúng"), { gradeId: second!.id }),
    ]);
    expect(await search(author)).toHaveLength(3);
    expect(await search(author, { q: "PHAN so" })).toEqual(["Phân số bằng nhau"]);
    expect(await search(author, { q: "số" })).toHaveLength(2);
    // Characters that mean something to LIKE are only characters.
    expect(await search(author, { q: "%" })).toEqual(["100% đúng"]);
    expect(await search(author, { q: "_" })).toEqual([]);
    expect(await search(author, { q: "số", difficulty: "hard" })).toEqual(["Số nguyên tố"]);
    expect(await search(author, { grade: first!.id })).toHaveLength(2);
    expect(await search(author, { type: "essay" })).toEqual([]);

    const tags = await listTags(db, author);
    expect(tags.map(({ name }) => name)).toEqual(["chương 1", "ôn tập"]);
    expect(await search(author, { tag: tags[0]!.id })).toEqual(["Phân số bằng nhau"]);
  });

  it("gives pages of twenty and forgets unused tags", async () => {
    const author = await register();
    const many = Array.from({ length: 23 }, (_, index) =>
      input(trueFalse(`Câu ${index}`), { tags: index === 0 ? ["cũ"] : [] }),
    );
    const ids = (await createQuestions(db, author, many))!;
    const page = await listQuestions(db, author, filters({ page: "2" }));
    expect(page.total).toBe(23);
    expect(page.questions.map(({ id }) => id)).toEqual(ids.slice(20));
    await updateQuestion(db, author, ids[0]!, input(trueFalse("Câu 0"), { tags: ["mới"] }));
    expect((await listTags(db, author)).map(({ name }) => name)).toEqual(["mới"]);
  });
});

describe("the curriculum", () => {
  it("starts with the shared subjects, grades and example topics", () => {
    expect(shared.subjects.map(({ name }) => name).sort()).toEqual(
      ["Khoa học", "Tiếng Anh", "Toán"].sort(),
    );
    expect(shared.grades).toHaveLength(12);
    expect(shared.curricula).toHaveLength(3);
    expect(shared.curricula.every(({ topics: list }) => list.length === 4)).toBe(true);
  });

  it("lets people add their own, which others do not see", async () => {
    const author = await register();
    const other = await register();
    const add = (user: UserClaims, entry: Parameters<typeof addToCurriculum>[2]) =>
      addToCurriculum(db, user, entry);
    expect(await add(author, { kind: "subject", name: "Lịch sử" })).toBe("done");
    expect(await add(author, { kind: "subject", name: "Lịch sử" })).toBe("exists");
    expect(await add(other, { kind: "subject", name: "Lịch sử" })).toBe("done");

    const subject = (await getCurriculumTree(db, author)).subjects.find(({ isOwn }) => isOwn)!;
    const gradeId = shared.grades[0]!.id;
    const entry = { kind: "curriculum", name: "Sách mới", subjectId: subject.id, gradeId } as const;
    expect(await add(author, entry)).toBe("done");
    expect(await isRefused(add(other, entry))).toBe(true);
    const own = async () =>
      (await getCurriculumTree(db, author)).curricula.find(({ isOwn }) => isOwn)!;
    const curriculumId = (await own()).id;
    await add(author, { kind: "topic", name: "Thời Lý", curriculumId });
    await add(author, { kind: "topic", name: "Thời Trần", curriculumId });
    expect(await isRefused(add(other, { kind: "topic", name: "X", curriculumId }))).toBe(true);
    const topic = (await own()).topics[0]!;
    expect(topic.name).toBe("Thời Lý");
    await add(author, { kind: "subtopic", name: "Dời đô", topicId: topic.id });
    expect(await isRefused(add(other, { kind: "subtopic", name: "X", topicId: topic.id }))).toBe(
      true,
    );
    expect((await own()).topics[0]!.subtopics).toMatchObject([{ name: "Dời đô" }]);
    expect((await getCurriculumTree(db, other)).curricula).toHaveLength(3);

    // What a question uses stays.
    const details = { subjectId: subject.id, gradeId, curriculumId, topicId: topic.id };
    const id = (await createQuestion(db, author, input(trueFalse("Một"), details)))!;
    expect(await getQuestion(db, author, id)).toMatchObject({ topic: "Thời Lý" });
    for (const [kind, target] of [
      ["topic", topic.id],
      ["curriculum", curriculumId],
      ["subject", subject.id],
    ] as const) {
      expect(await deleteFromCurriculum(db, author, kind, target)).toBe("inUse");
      expect(await deleteFromCurriculum(db, other, kind, target)).toBe("notFound");
      expect(await renameInCurriculum(db, other, kind, target, "X")).toBe("notFound");
    }
    await deleteQuestion(db, author, id);
    expect(await deleteFromCurriculum(db, author, "curriculum", curriculumId)).toBe("done");
    expect(await deleteFromCurriculum(db, author, "subject", subject.id)).toBe("done");
  });

  it("cannot be changed where it is shared", async () => {
    const author = await register();
    const { id: curriculumId, topics: list } = shared.curricula[0]!;
    expect(await deleteFromCurriculum(db, author, "subject", shared.subjects[0]!.id)).toBe(
      "notFound",
    );
    expect(await renameInCurriculum(db, author, "topic", list[0]!.id, "X")).toBe("notFound");
    expect(
      await isRefused(addToCurriculum(db, author, { kind: "topic", name: "X", curriculumId })),
    ).toBe(true);
  });

  it("accepts a question only where the levels belong together", async () => {
    const author = await register();
    const [a, b] = shared.curricula;
    const place = (details: Partial<QuestionInput["details"]>) =>
      createQuestion(db, author, input(trueFalse("Một"), details));
    const { subjectId, gradeId } = a!;
    const right = { subjectId, gradeId, curriculumId: a!.id, topicId: a!.topics[0]!.id };
    expect(await place(right)).not.toBeNull();
    expect(await isRefused(place({ ...right, topicId: b!.topics[0]!.id }))).toBe(true);
    expect(await isRefused(place({ ...right, gradeId: shared.grades[0]!.id }))).toBe(true);
  });
});

describe("access", () => {
  it("shows a question, its answers and its tags to nobody else", async () => {
    const author = await register();
    const id = (await createQuestion(db, author, input(trueFalse("Một"), { tags: ["mật"] })))!;
    await publishQuestion(db, author, id);
    for (const role of ["parent", "student"]) {
      const other = await register(role);
      expect(await getQuestion(db, other, id)).toBeNull();
      expect(await search(other)).toEqual([]);
      expect(await listTags(db, other)).toEqual([]);
      expect(await updateQuestion(db, other, id, input(trueFalse("X")))).toBe(false);
      expect(await publishQuestion(db, other, id)).toBe("notFound");
      expect(await changeStatus(db, other, id, "archive")).toBe(false);
      expect(await duplicateQuestion(db, other, id)).toBeNull();
      expect(await deleteQuestion(db, other, id)).toBe(false);
      await withUserContext(db, other, async (tx) => {
        for (const table of [questions, questionVersions, questionTags, questionTagRelations]) {
          expect(await tx.select().from(table)).toEqual([]);
        }
      });
    }
  });

  it("stops forged owners, versions and references", async () => {
    const author = await register();
    const victim = await register();
    const id = (await createQuestion(db, victim, input(trueFalse("Một"))))!;
    const as = (work: Parameters<typeof withUserContext>[2]) =>
      isRefused(withUserContext(db, author, work));
    const row = {
      type: "true_false",
      difficulty: "easy",
      subjectId: shared.subjects[0]!.id,
      gradeId: shared.grades[0]!.id,
      searchText: "",
    } as const;
    const { sub } = author;
    expect(
      await as((tx) =>
        tx.insert(questions).values({ ...row, createdBy: victim.sub, updatedBy: victim.sub }),
      ),
    ).toBe(true);
    const { content, answerKey } = trueFalse("X");
    expect(
      await as((tx) =>
        tx
          .insert(questionVersions)
          .values({ questionId: id, version: 2, content, answerKey, score: 1 }),
      ),
    ).toBe(true);

    // A subject and a curriculum that only the victim can see.
    await addToCurriculum(db, victim, { kind: "subject", name: "Riêng" });
    const [subject] = await db.select().from(subjects).where(eq(subjects.ownerId, victim.sub));
    expect(
      await as((tx) =>
        tx
          .insert(questions)
          .values({ ...row, subjectId: subject!.id, createdBy: sub, updatedBy: sub }),
      ),
    ).toBe(true);
    const { subjectId, gradeId } = shared.curricula[0]!;
    await addToCurriculum(db, victim, { kind: "curriculum", name: "Riêng", subjectId, gradeId });
    const [curriculum] = await db.select().from(curricula).where(eq(curricula.ownerId, victim.sub));
    expect(
      await isRefused(
        createQuestion(
          db,
          author,
          input(trueFalse("X"), { subjectId, gradeId, curriculumId: curriculum!.id }),
        ),
      ),
    ).toBe(true);
  });

  it("accepts only the user's own pictures", async () => {
    const author = await register();
    const other = await register();
    const assetId = randomUUID();
    await withUserContext(db, other, (tx) =>
      tx.insert(questionAssets).values({
        id: assetId,
        ownerId: other.sub,
        storageKey: `test/${assetId}`,
        mimeType: "image/png",
        byteSize: 1,
      }),
    );
    const body = trueFalse("Một");
    const prompt: RichText = {
      type: "doc",
      content: [{ type: "image", attrs: { assetId, alt: "" } }],
    };
    const withPicture = input({ ...body, content: { ...body.content, prompt } } as QuestionBody);
    expect(await createQuestion(db, author, withPicture)).toBeNull();
    expect(await createQuestion(db, other, withPicture)).not.toBeNull();
  });

  it("removes everything with the account", async () => {
    const author = await register();
    await addToCurriculum(db, author, { kind: "subject", name: "Riêng" });
    const subject = (await getCurriculumTree(db, author)).subjects.find(({ isOwn }) => isOwn)!;
    const gradeId = shared.grades[0]!.id;
    const place = { subjectId: subject.id, gradeId };
    await addToCurriculum(db, author, { kind: "curriculum", name: "Riêng", ...place });
    const { id: curriculumId } = (await getCurriculumTree(db, author)).curricula.find(
      ({ isOwn }) => isOwn,
    )!;
    await addToCurriculum(db, author, { kind: "topic", name: "Riêng", curriculumId });
    const [topic] = await db.select().from(topics).where(eq(topics.curriculumId, curriculumId));
    const details = { ...place, curriculumId, topicId: topic!.id, tags: ["riêng"] };
    const id = (await createQuestion(db, author, input(trueFalse("Một"), details)))!;
    await publishQuestion(db, author, id);

    await deleteAccount(db, author);
    expect(await db.select().from(questions).where(eq(questions.id, id))).toEqual([]);
    expect(
      await db.select().from(questionVersions).where(eq(questionVersions.questionId, id)),
    ).toEqual([]);
    expect(await db.select().from(subjects).where(eq(subjects.id, subject.id))).toEqual([]);
  });
});

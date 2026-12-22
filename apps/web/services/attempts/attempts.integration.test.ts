import { randomUUID } from "node:crypto";
import { createDatabase, withUserContext } from "@studyflow/database";
import {
  examAnswers,
  examAssignments,
  examAttemptQuestions,
  examAttempts,
  examQuestions,
  examResults,
  exams,
  gradingRecords,
  questionAssets,
  questions,
  questionVersions,
  studentSessions,
} from "@studyflow/database/schema";
import { emptyBody, richTextFromPlain, type QuestionBody } from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { examInputSchema, type AnswerSave, type ExamDraft } from "@/lib/exam-schemas";
import { questionFiltersSchema, questionInputSchema } from "@/lib/question-schemas";
import {
  assignExam,
  listExamAssignments,
  listStudentAssignments,
  releaseResults,
  withdrawAssignment,
} from "@/services/assignments";
import { addToCurriculum, deleteFromCurriculum, getCurriculumTree } from "@/services/curriculum";
import { deleteExam, getExam, listExams, publishExam, saveExam } from "@/services/exams";
import { getQuestionImageLink } from "@/services/files";
import type { Storage } from "@/services/files/storage";
import { gradeByTeacher } from "@/services/grading";
import { deleteAccount } from "@/services/identity";
import { acceptInvitation, createInvitation } from "@/services/invitations";
import {
  createQuestion,
  listPublishedQuestions,
  publishQuestion,
  updateQuestion,
} from "@/services/questions";
import { enterStudentMode, getStudentMode } from "@/services/student-mode";
import { createFamilyStudent } from "@/services/students";
import { endTeaching } from "@/services/teaching";
import { localDatabaseUrl } from "../../../../packages/database/test/local-database.ts";
import {
  getOpenAttempt,
  getReview,
  MAX_SAVES_PER_MINUTE,
  saveAnswers,
  startAttempt,
  submitAttempt,
} from ".";

const { db, close } = createDatabase(localDatabaseUrl(), { maxConnections: 8 });
const users: string[] = [];

/** A login of a new user. Each has its own session, like a browser. */
async function register(role: string): Promise<UserClaims> {
  const id = randomUUID();
  users.push(id);
  await db.execute(sql`
    insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${`${id}@example.com`},
      ${JSON.stringify({ account_role: role, display_name: "Lan" })}::jsonb)`);
  return { sub: id, role: "authenticated", session_id: randomUUID() };
}
const newLogin = (user: UserClaims): UserClaims => ({ ...user, session_id: randomUUID() });

const addChild = (parent: UserClaims, displayName = "An") =>
  createFamilyStudent(db, parent, { displayName, gradeLevel: null }, () => "Gia đình");

const isRefused = (work: Promise<unknown>) =>
  work.then(
    () => false,
    () => true,
  );

let place: { subjectId: string; gradeId: string };

function trueFalse(prompt = "Đúng hay sai?"): QuestionBody {
  const { content, answerKey } = emptyBody("true_false");
  return {
    content: { ...content, prompt: richTextFromPlain(prompt) },
    answerKey: { ...answerKey, correct: true, explanation: richTextFromPlain("BÍ MẬT") },
  } as QuestionBody;
}
function essay(): QuestionBody {
  const { content, answerKey } = emptyBody("essay");
  return {
    content: { ...content, prompt: richTextFromPlain("Hãy viết") },
    answerKey,
  } as QuestionBody;
}

const questionInput = (body: QuestionBody, score = 2) =>
  questionInputSchema.parse({
    details: {
      ...place,
      curriculumId: null,
      topicId: null,
      subtopicId: null,
      difficulty: "easy",
      tags: [],
      score,
      estimatedSeconds: null,
      source: "",
    },
    body,
  });

async function publishedQuestion(author: UserClaims, body = trueFalse(), score?: number) {
  const id = (await createQuestion(db, author, questionInput(body, score)))!;
  expect(await publishQuestion(db, author, id)).toBe("published");
  return id;
}

const examInput = (questionIds: string[], details: Partial<ExamDraft["details"]> = {}) =>
  examInputSchema.parse({
    details: {
      ...place,
      title: "Kiểm tra",
      description: "",
      mode: "timed",
      durationMinutes: 30,
      passingPercent: 50,
      startsAt: null,
      endsAt: null,
      maxAttempts: 1,
      shuffleQuestions: false,
      shuffleOptions: false,
      resultRelease: "immediate",
      allowReview: true,
      ...details,
    },
    sections: [
      { title: "", questions: questionIds.map((questionId) => ({ questionId, points: null })) },
    ],
  } satisfies ExamDraft);

async function publishedExam(
  author: UserClaims,
  questionIds: string[],
  details?: Partial<ExamDraft["details"]>,
) {
  const saved = await saveExam(db, author, null, examInput(questionIds, details));
  if (typeof saved === "string" || Array.isArray(saved)) throw new Error(JSON.stringify(saved));
  expect(await publishExam(db, author, saved.id)).toEqual({ id: saved.id });
  return saved.id;
}

/** A parent's exam, given to their child, who has the parent's second login. */
async function assigned(
  details?: Partial<ExamDraft["details"]>,
  bodies = [trueFalse(), trueFalse()],
) {
  const parent = await register("parent");
  const studentId = await addChild(parent);
  const questionIds: string[] = [];
  for (const body of bodies) questionIds.push(await publishedQuestion(parent, body));
  const examId = await publishedExam(parent, questionIds, details);
  await assignExam(db, parent, examId, { studentIds: [studentId], dueAt: null, maxAttempts: null });
  const child = newLogin(parent);
  expect(await enterStudentMode(db, child, studentId)).toBe(true);
  const [assignment] = await listStudentAssignments(db, child, studentId);
  return { parent, child, studentId, questionIds, examId, assignmentId: assignment!.id };
}

async function start(child: UserClaims, assignmentId: string, now?: Date) {
  const result = await startAttempt(db, child, assignmentId, now);
  if ("refused" in result) throw new Error(result.refused);
  const attempt = (await getOpenAttempt(db, child, result.attemptId, now))!;
  return { id: attempt.id, attempt, ids: attempt.questions.map(({ id }) => id) };
}

const answer = (questionId: string, value = true, sequence = 1): AnswerSave => ({
  questionId,
  sequence,
  markedForReview: false,
  answer: { type: "true_false", value },
});
const minutes = (count: number, from = new Date()) => new Date(from.getTime() + count * 60_000);

beforeAll(async () => {
  const { subjects, grades } = await getCurriculumTree(db, await register("teacher"));
  place = { subjectId: subjects[0]!.id, gradeId: grades[0]!.id };
});

afterAll(async () => {
  for (const id of users) await db.execute(sql`delete from auth.users where id = ${id}`);
  await close();
});

describe("student mode", () => {
  it("hides questions, answers and own exams from that login only", async () => {
    const { parent, child, studentId, questionIds, examId } = await assigned();
    const secret = await publishedExam(parent, questionIds);
    expect(await getStudentMode(db, child)).toEqual({ studentId });
    expect(await getStudentMode(db, parent)).toBeNull();
    await withUserContext(db, child, async (tx) => {
      for (const table of [questions, questionVersions, questionAssets, examQuestions]) {
        expect(await tx.select().from(table)).toEqual([]);
      }
      // The assigned one, without its questions. Not the one that was never assigned.
      expect(await tx.select({ id: exams.id }).from(exams)).toEqual([{ id: examId }]);
    });
    expect(await getExam(db, parent, secret)).not.toBeNull();
    expect(await getExam(db, newLogin(parent), secret)).not.toBeNull();
    expect(
      await saveExam(db, child, examId, examInput(questionIds)).catch(() => "refused"),
    ).not.toEqual({ id: examId });
  });

  it("cannot be left, moved to a sibling or forged", async () => {
    const { parent, child, studentId } = await assigned();
    const sibling = await addChild(parent, "Bình");
    expect(await enterStudentMode(db, child, sibling)).toBe(false);
    expect(await enterStudentMode(db, child, studentId)).toBe(true);
    const own = eq(studentSessions.userId, parent.sub);
    for (const work of [
      () => withUserContext(db, child, (tx) => tx.delete(studentSessions).where(own)),
      () =>
        withUserContext(db, child, (tx) =>
          tx.update(studentSessions).set({ studentId: sibling }).where(own),
        ),
      // For another login.
      () =>
        withUserContext(db, child, (tx) =>
          tx
            .insert(studentSessions)
            .values({ sessionId: randomUUID(), userId: parent.sub, studentId }),
        ),
    ]) {
      expect(await isRefused(work())).toBe(true);
    }
    const stranger = await register("parent");
    expect(await enterStudentMode(db, stranger, studentId)).toBe(false);
    expect(await enterStudentMode(db, { ...parent, session_id: undefined }, studentId)).toBe(false);
  });
});

describe("exams", () => {
  it("accepts only the author's own published questions", async () => {
    const [author, other] = [await register("teacher"), await register("teacher")];
    const own = await publishedQuestion(author);
    const foreign = await publishedQuestion(other);
    const draft = (await createQuestion(db, author, questionInput(trueFalse())))!;
    expect(
      (await listPublishedQuestions(db, author, questionFiltersSchema.parse({}))).map(
        ({ id }) => id,
      ),
    ).toEqual([own]);
    for (const id of [foreign, draft]) {
      expect(await saveExam(db, author, null, examInput([own, id]))).toBe("notFound");
    }
    const examId = await publishedExam(author, [own]);
    expect(await getExam(db, other, examId)).toBeNull();
    expect(await listExams(db, other, { archived: false })).toEqual([]);
    expect(await saveExam(db, other, examId, examInput([foreign]))).toBe("notFound");
    expect(await publishExam(db, other, examId)).toBe("notFound");
    expect(await deleteExam(db, other, examId)).toBe(false);
  });

  it("is not published empty", async () => {
    const author = await register("teacher");
    const saved = (await saveExam(db, author, null, examInput([]))) as { id: string };
    expect(await publishExam(db, author, saved.id)).toBeInstanceOf(Array);
    expect((await getExam(db, author, saved.id))?.status).toBe("draft");
  });

  it("is given only to the author's own students, and not deleted then", async () => {
    const { parent, studentId, examId, assignmentId } = await assigned();
    const stranger = await register("teacher");
    const theirs = await publishedExam(stranger, [await publishedQuestion(stranger)]);
    const give = (user: UserClaims, exam: string) =>
      assignExam(db, user, exam, { studentIds: [studentId], dueAt: null, maxAttempts: null });
    expect(await isRefused(give(stranger, theirs))).toBe(true);
    expect(await give(stranger, examId)).toBe("notFound");
    expect(await deleteExam(db, parent, examId)).toBe(false);
    expect(await withdrawAssignment(db, stranger, assignmentId)).toBe("notFound");
    expect(await withdrawAssignment(db, parent, assignmentId)).toBe("withdrawn");
    expect(await deleteExam(db, parent, examId)).toBe(true);
  });

  it("gives a new deadline before the start, and another turn after it", async () => {
    const { parent, child, studentId, examId, assignmentId } = await assigned();
    const dueAt = minutes(60);
    const again = () =>
      assignExam(db, parent, examId, { studentIds: [studentId], dueAt, maxAttempts: 2 });
    await again();
    expect(await listStudentAssignments(db, child, studentId)).toMatchObject([
      { id: assignmentId, closesAt: dueAt, maxAttempts: 2 },
    ]);
    await start(child, assignmentId);
    expect(await withdrawAssignment(db, parent, assignmentId)).toBe("started");
    await again();
    expect(await listStudentAssignments(db, child, studentId)).toHaveLength(2);
  });
});

describe("taking an exam", () => {
  it("starts one attempt, however often and by whom it is asked", async () => {
    const { parent, child, assignmentId } = await assigned();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => startAttempt(db, child, assignmentId)),
    );
    expect(new Set(results.map((result) => JSON.stringify(result))).size).toBe(1);
    expect(results[0]).toHaveProperty("attemptId");
    // The parent's own login only looks. A stranger does not even see it.
    for (const user of [parent, await register("teacher")]) {
      expect(await startAttempt(db, user, assignmentId)).toEqual({ refused: "notFound" });
    }
  });

  it("keeps the exam as it was at the start", async () => {
    const { parent, child, questionIds, examId, assignmentId } = await assigned();
    const { id, attempt } = await start(child, assignmentId);
    await updateQuestion(db, parent, questionIds[0]!, questionInput(trueFalse("Khác"), 9));
    await publishQuestion(db, parent, questionIds[0]!);
    await saveExam(db, parent, examId, examInput([questionIds[1]!], { title: "Khác" }));
    expect(await getOpenAttempt(db, child, id)).toEqual(attempt);
    // Not even the owner of the database can change it.
    const ofAttempt = eq(examAttemptQuestions.attemptId, id);
    expect(
      await isRefused(db.update(examAttemptQuestions).set({ maxScore: 9 }).where(ofAttempt)),
    ).toBe(true);
    expect(
      await isRefused(db.update(examAttempts).set({ maxScore: 9 }).where(eq(examAttempts.id, id))),
    ).toBe(true);
  });

  it("never gives the answers away before the end", async () => {
    const { parent, child, assignmentId } = await assigned();
    const { id, attempt } = await start(child, assignmentId);
    expect(JSON.stringify(attempt)).not.toContain("BÍ MẬT");
    expect(await getReview(db, child, id, "student")).toBeNull();
    for (const user of [child, parent]) {
      const read = withUserContext(db, user, (tx) =>
        tx.select({ key: examAttemptQuestions.answerKey }).from(examAttemptQuestions),
      );
      expect(await isRefused(read)).toBe(true);
    }
  });

  it("saves in order, and notices another device", async () => {
    const { child, assignmentId } = await assigned();
    const { id, ids } = await start(child, assignmentId);
    const save = (...saves: AnswerSave[]) => saveAnswers(db, child, id, saves);
    const [a, b] = ids as [string, string];
    expect(await save(answer(a, true, 1))).toBe("saved");
    expect(await save(answer(a, true, 1))).toBe("saved");
    expect(await save(answer(a, false, 3), answer(b))).toBe("saved");
    // Late, or from a tab that did not know.
    expect(await save(answer(a, true, 2))).toBe("conflict");
    expect(await save(answer(a, true, 3))).toBe("conflict");
    expect((await getOpenAttempt(db, child, id))?.questions).toMatchObject([
      { answer: { value: false }, sequence: 3 },
      { answer: { value: true }, sequence: 1 },
    ]);
    expect(await save(answer(randomUUID()))).toBe("invalid");
    expect(await save({ ...answer(a, true, 9), answer: { type: "essay", text: "x" } })).toBe(
      "invalid",
    );
    expect(await save(answer(a, true, 9), answer(a, true, 10))).toBe("invalid");
    expect(await submitAttempt(db, child, id, [answer(a, true, 2)])).toBe("conflict");
    expect(await submitAttempt(db, child, id, [])).toBe("submitted");
    expect(await save(answer(a, true, 9))).toBe("closed");
  });

  it("limits how often it saves", async () => {
    const { child, assignmentId } = await assigned();
    const { id } = await start(child, assignmentId);
    await db
      .update(examAttempts)
      .set({ saveCount: MAX_SAVES_PER_MINUTE })
      .where(eq(examAttempts.id, id));
    expect(await saveAnswers(db, child, id, [])).toBe("tooMany");
    expect(await saveAnswers(db, child, id, [], minutes(2))).toBe("saved");
  });

  it("grades once, also when it is submitted many times at once", async () => {
    const { child, studentId, assignmentId } = await assigned();
    const { id, ids } = await start(child, assignmentId);
    const saves = [answer(ids[0]!), answer(ids[1]!, false)];
    const results = await Promise.all(
      Array.from({ length: 5 }, () => submitAttempt(db, child, id, saves)),
    );
    expect(new Set(results)).toEqual(new Set(["submitted"]));
    expect(
      await db.select().from(gradingRecords).where(eq(gradingRecords.attemptId, id)),
    ).toHaveLength(2);
    expect(await getReview(db, child, id, "student")).toMatchObject({
      result: { score: 2, maxScore: 4, passed: true, pendingCount: 0 },
      questions: [{ grades: [{ outcome: "correct" }] }, { grades: [{ outcome: "incorrect" }] }],
    });
    expect(await listStudentAssignments(db, child, studentId)).toMatchObject([
      { availability: "noAttemptsLeft", attempts: [{ status: "submitted", result: { score: 2 } }] },
    ]);
    expect(await startAttempt(db, child, assignmentId)).toEqual({ refused: "noAttemptsLeft" });
  });

  it("ends when the time is up, with what was saved", async () => {
    const { child, studentId, assignmentId } = await assigned();
    const begin = minutes(-31);
    const { id, ids, attempt } = await start(child, assignmentId, begin);
    expect(attempt.deadlineAt).toEqual(minutes(30, begin));
    await saveAnswers(db, child, id, [answer(ids[0]!)], minutes(1, begin));
    // A last save that was on its way when the time ended still counts. A later one does not.
    const deadline = minutes(30, begin).getTime();
    expect(await saveAnswers(db, child, id, [answer(ids[1]!)], new Date(deadline + 3000))).toBe(
      "saved",
    );
    expect(await submitAttempt(db, child, id, [answer(ids[1]!, false, 2)])).toBe("submitted");
    expect(await getReview(db, child, id, "student")).toMatchObject({
      submittedAt: attempt.deadlineAt,
      result: { score: 4 },
    });

    const other = await assigned();
    const abandoned = await start(other.child, other.assignmentId, begin);
    // Nobody came back. Reading the list closes it.
    expect(await listStudentAssignments(db, other.child, other.studentId)).toMatchObject([
      { attempts: [{ status: "submitted", result: { score: 0 } }] },
    ]);
    expect(await getOpenAttempt(db, other.child, abandoned.id)).toBeNull();
    expect(studentId).not.toBe(other.studentId);
  });

  it("opens and closes with the exam", async () => {
    const early = await assigned({ startsAt: minutes(10), endsAt: minutes(20) });
    expect(await startAttempt(db, early.child, early.assignmentId)).toEqual({ refused: "notYet" });
    expect(await startAttempt(db, early.child, early.assignmentId, minutes(21))).toEqual({
      refused: "closed",
    });
    // Whoever starts late has less time.
    const { attempt } = await start(early.child, early.assignmentId, minutes(15));
    expect(attempt.deadlineAt!.getTime()).toBeLessThanOrEqual(minutes(20).getTime());
  });

  it("is hidden from strangers and siblings", async () => {
    const { parent, child, assignmentId } = await assigned();
    const { id, ids } = await start(child, assignmentId);
    const sibling = newLogin(parent);
    await enterStudentMode(db, sibling, await addChild(parent, "Bình"));
    for (const user of [parent, sibling, await register("teacher")]) {
      expect(await getOpenAttempt(db, user, id)).toBeNull();
      expect(await saveAnswers(db, user, id, [answer(ids[0]!)])).toBe("notFound");
      expect(await submitAttempt(db, user, id, [])).toBe("notFound");
    }
    await withUserContext(db, await register("teacher"), async (tx) => {
      for (const table of [
        examAttempts,
        examAnswers,
        examResults,
        gradingRecords,
        examAssignments,
      ]) {
        expect(await tx.select().from(table)).toEqual([]);
      }
    });
    // Nobody writes these but the server.
    for (const work of [
      () =>
        withUserContext(db, child, (tx) => tx.update(examAttempts).set({ status: "submitted" })),
      () =>
        withUserContext(db, child, (tx) =>
          tx.insert(examAnswers).values({
            attemptId: id,
            attemptQuestionId: ids[0]!,
            answer: null,
            markedForReview: false,
            sequence: 1,
          }),
        ),
    ]) {
      expect(await isRefused(work())).toBe(true);
    }
  });
});

describe("pictures", () => {
  it("open with the question, and those of the answer with the review", async () => {
    const parent = await register("parent");
    const studentId = await addChild(parent);
    const picture = async () => {
      const id = randomUUID();
      await withUserContext(db, parent, (tx) =>
        tx.insert(questionAssets).values({
          id,
          ownerId: parent.sub,
          storageKey: `test/${id}`,
          mimeType: "image/png",
          byteSize: 1,
        }),
      );
      return id;
    };
    const [inPrompt, inKey] = [await picture(), await picture()];
    const doc = (assetId: string) => ({
      type: "doc",
      content: [{ type: "image", attrs: { assetId, alt: "" } }],
    });
    const { content, answerKey } = trueFalse();
    const body = {
      content: { ...content, prompt: doc(inPrompt) },
      answerKey: { ...answerKey, explanation: doc(inKey) },
    } as QuestionBody;
    const examId = await publishedExam(parent, [await publishedQuestion(parent, body)]);
    await assignExam(db, parent, examId, {
      studentIds: [studentId],
      dueAt: null,
      maxAttempts: null,
    });
    const child = newLogin(parent);
    await enterStudentMode(db, child, studentId);
    const storage = { link: (key: string) => Promise.resolve(key) } as unknown as Storage;
    const see = async (user: UserClaims) => [
      (await getQuestionImageLink(db, storage, user, inPrompt)) !== null,
      (await getQuestionImageLink(db, storage, user, inKey)) !== null,
    ];
    expect(await see(child)).toEqual([false, false]);
    const [assignment] = await listStudentAssignments(db, child, studentId);
    const { id } = await start(child, assignment!.id);
    expect(await see(child)).toEqual([true, false]);
    await submitAttempt(db, child, id, []);
    expect(await see(child)).toEqual([true, true]);
    expect(await see(await register("teacher"))).toEqual([false, false]);
  });
});

describe("results", () => {
  it("wait for the author when the exam says so", async () => {
    const { parent, child, examId, assignmentId } = await assigned({ resultRelease: "manual" });
    const { id, ids } = await start(child, assignmentId);
    await submitAttempt(db, child, id, [answer(ids[0]!)]);
    expect(await getReview(db, child, id, "student")).toMatchObject({
      isReleased: false,
      result: null,
      questions: null,
    });
    for (const table of [examResults, gradingRecords]) {
      expect(await withUserContext(db, child, (tx) => tx.select().from(table))).toEqual([]);
    }
    expect(await getReview(db, parent, id, "author")).toMatchObject({ result: { score: 2 } });
    expect(await getReview(db, child, id, "author")).toBeNull();
    expect(await releaseResults(db, child, examId)).toBe(0);
    expect(await releaseResults(db, parent, examId)).toBe(1);
    expect((await getReview(db, child, id, "student"))?.questions).toHaveLength(2);
  });

  it("can keep the answers back", async () => {
    const { child, assignmentId } = await assigned({ allowReview: false });
    const { id } = await start(child, assignmentId);
    await submitAttempt(db, child, id, []);
    expect(await getReview(db, child, id, "student")).toMatchObject({
      result: { score: 0, passed: false },
      questions: null,
    });
  });

  it("have no score until a person has graded the essay", async () => {
    const { parent, child, assignmentId } = await assigned({}, [trueFalse(), essay()]);
    const { id, ids } = await start(child, assignmentId);
    await submitAttempt(db, child, id, [
      answer(ids[0]!),
      { ...answer(ids[1]!), answer: { type: "essay", text: "Bài văn" } },
    ]);
    const review = (await getReview(db, parent, id, "author"))!;
    expect(review.result).toMatchObject({ score: null, passed: null, pendingCount: 1 });
    const record = review.questions![1]!.grades[0]!.id;
    const grade = (user: UserClaims, score: number) =>
      gradeByTeacher(db, user, record, { score, comment: "Tốt" });
    expect(await grade(child, 2)).toBe(false);
    expect(await grade(await register("teacher"), 2)).toBe(false);
    expect(await grade(parent, 2.5)).toBe(false);
    expect(await grade(parent, 1.5)).toBe(true);
    expect(await getReview(db, child, id, "student")).toMatchObject({
      result: { score: 3.5, passed: true, pendingCount: 0 },
      questions: [{}, { grades: [{ outcome: "partial", method: "teacher", comment: "Tốt" }] }],
    });
  });

  it("belong to the teacher while they teach, and go with their account", async () => {
    const parent = await register("parent");
    const studentId = await addChild(parent);
    const teacher = await register("teacher");
    const token = await createInvitation(db, teacher, { kind: "teacher", groupId: null });
    expect(await acceptInvitation(db, parent, token, studentId)).toBe("accepted");
    const examId = await publishedExam(teacher, [await publishedQuestion(teacher)]);
    await assignExam(db, teacher, examId, {
      studentIds: [studentId],
      dueAt: null,
      maxAttempts: null,
    });
    const child = newLogin(parent);
    await enterStudentMode(db, child, studentId);
    const [assignment] = await listStudentAssignments(db, child, studentId);
    const { id } = await start(child, assignment!.id);
    await submitAttempt(db, child, id, []);
    expect(await getReview(db, teacher, id, "author")).not.toBeNull();
    expect(await listExamAssignments(db, teacher, examId)).toHaveLength(1);
    // The parent sees the result, but it is not theirs to grade.
    expect(await getReview(db, parent, id, "student")).not.toBeNull();
    expect(await getReview(db, parent, id, "author")).toBeNull();

    await endTeaching(db, parent, teacher.sub, studentId);
    expect(await getReview(db, teacher, id, "author")).toBeNull();
    expect(await listExamAssignments(db, teacher, examId)).toEqual([]);
    expect(await getReview(db, parent, id, "student")).not.toBeNull();

    await deleteAccount(db, teacher);
    expect(await db.select().from(examAttempts).where(eq(examAttempts.id, id))).toEqual([]);
  });

  it("are deleted with the family's account", async () => {
    const { parent, child, assignmentId, examId, questionIds } = await assigned();
    await addToCurriculum(db, parent, { kind: "subject", name: "Riêng" });
    const subject = (await getCurriculumTree(db, parent)).subjects.find(({ isOwn }) => isOwn)!;
    await publishedExam(parent, questionIds, { subjectId: subject.id });
    expect(await deleteFromCurriculum(db, parent, "subject", subject.id)).toBe("inUse");
    const { id } = await start(child, assignmentId);
    await submitAttempt(db, child, id, []);
    await deleteAccount(db, parent);
    expect(await db.select().from(exams).where(eq(exams.id, examId))).toEqual([]);
    expect(await db.select().from(examAttempts).where(eq(examAttempts.id, id))).toEqual([]);
  });
});

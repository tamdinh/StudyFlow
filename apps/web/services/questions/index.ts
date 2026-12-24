import "server-only";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { withUserContext, type Database, type UserTransaction } from "@studyflow/database";
import {
  curricula,
  grades,
  questionAssets,
  questions,
  questionTagRelations,
  questionTags,
  questionVersions,
  subjects,
  subtopics,
  topics,
} from "@studyflow/database/schema";
import {
  excerpt,
  findProblems,
  normalizeForSearch,
  questionBodySchema,
  questionImageIds,
  questionText,
  type ExcerptPart,
  type Problem,
  type QuestionBody,
  type QuestionType,
} from "@studyflow/question-schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  like,
  ne,
  notInArray,
  sql,
  type SQL,
} from "drizzle-orm";
import {
  PICKER_SIZE,
  totalScore,
  type Difficulty,
  type QuestionFilters,
  type QuestionInput,
  type QuestionStatus,
} from "@/lib/question-schemas";

export const PAGE_SIZE = 20;

export type QuestionSummary = {
  id: string;
  type: QuestionType;
  status: QuestionStatus;
  difficulty: Difficulty;
  subject: string;
  grade: string;
  topic: string | null;
  excerpt: ExcerptPart[];
  score: number;
  /** A published question with a newer version that is not published yet. */
  hasDraftChanges: boolean;
  updatedAt: Date;
};

const isLatest = and(
  eq(questionVersions.questionId, questions.id),
  eq(questionVersions.version, questions.latestVersion),
);

function matches(tx: UserTransaction, filters: QuestionFilters): SQL | undefined {
  const words = normalizeForSearch(filters.q).split(" ").filter(Boolean);
  return and(
    ...words.map((word) => like(questions.searchText, `%${word.replace(/[\\%_]/g, "\\$&")}%`)),
    filters.subject ? eq(questions.subjectId, filters.subject) : undefined,
    filters.grade ? eq(questions.gradeId, filters.grade) : undefined,
    filters.topic ? eq(questions.topicId, filters.topic) : undefined,
    filters.type ? eq(questions.type, filters.type) : undefined,
    filters.difficulty ? eq(questions.difficulty, filters.difficulty) : undefined,
    filters.status ? eq(questions.status, filters.status) : ne(questions.status, "archived"),
    filters.tag
      ? inArray(
          questions.id,
          tx
            .select({ id: questionTagRelations.questionId })
            .from(questionTagRelations)
            .where(eq(questionTagRelations.tagId, filters.tag)),
        )
      : undefined,
  );
}

/** One page of the user's questions, last changed first. Archived ones only when asked for. */
export function listQuestions(
  db: Database,
  claims: UserClaims,
  filters: QuestionFilters,
): Promise<{ questions: QuestionSummary[]; total: number }> {
  return withUserContext(db, claims, async (tx) => {
    const where = matches(tx, filters);
    const [counted] = await tx.select({ total: count() }).from(questions).where(where);
    const rows = await tx
      .select({
        id: questions.id,
        type: questions.type,
        status: questions.status,
        difficulty: questions.difficulty,
        subject: subjects.name,
        grade: grades.name,
        topic: topics.name,
        content: questionVersions.content,
        score: questionVersions.score,
        latestVersion: questions.latestVersion,
        publishedVersion: questions.publishedVersion,
        updatedAt: questions.updatedAt,
      })
      .from(questions)
      .innerJoin(questionVersions, isLatest)
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .innerJoin(grades, eq(grades.id, questions.gradeId))
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .where(where)
      .orderBy(desc(questions.updatedAt), desc(questions.createdAt), asc(questions.id))
      .limit(PAGE_SIZE)
      .offset((filters.page - 1) * PAGE_SIZE);
    return {
      questions: rows.map(({ content, latestVersion, publishedVersion, ...row }) => ({
        ...row,
        excerpt: excerpt(content.prompt),
        hasDraftChanges: publishedVersion !== null && publishedVersion !== latestVersion,
      })),
      total: counted?.total ?? 0,
    };
  });
}

export type PublishedQuestion = Pick<
  QuestionSummary,
  "id" | "type" | "difficulty" | "topic" | "excerpt" | "score"
>;

/**
 * Questions that an exam can use, as they were last published. With `draw`, that many at random;
 * otherwise the ones that changed last, up to `PICKER_SIZE`.
 */
export function listPublishedQuestions(
  db: Database,
  claims: UserClaims,
  filters: QuestionFilters,
  { without = [], draw }: { without?: string[]; draw?: number } = {},
): Promise<PublishedQuestion[]> {
  return withUserContext(db, claims, async (tx) => {
    const rows = await tx
      .select({
        id: questions.id,
        type: questions.type,
        difficulty: questions.difficulty,
        topic: topics.name,
        content: questionVersions.content,
        score: questionVersions.score,
      })
      .from(questions)
      .innerJoin(
        questionVersions,
        and(
          eq(questionVersions.questionId, questions.id),
          eq(questionVersions.version, questions.publishedVersion),
        ),
      )
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .where(
        and(
          matches(tx, { ...filters, status: "published" }),
          without.length > 0 ? notInArray(questions.id, without) : undefined,
        ),
      )
      .orderBy(draw === undefined ? desc(questions.updatedAt) : sql`random()`)
      .limit(draw ?? PICKER_SIZE);
    return rows.map(({ content, ...row }) => ({ ...row, excerpt: excerpt(content.prompt) }));
  });
}

export type VersionSummary = { version: number; publishedAt: Date | null; updatedAt: Date };

export type Question = {
  id: string;
  type: QuestionType;
  status: QuestionStatus;
  difficulty: Difficulty;
  subjectId: string;
  gradeId: string;
  curriculumId: string | null;
  topicId: string | null;
  subtopicId: string | null;
  subject: string;
  grade: string;
  curriculum: string | null;
  topic: string | null;
  subtopic: string | null;
  source: string | null;
  tags: string[];
  latestVersion: number;
  publishedVersion: number | null;
  createdAt: Date;
  updatedAt: Date;
  /** Newest first. */
  versions: VersionSummary[];
  /** The version asked for: the newest one, unless another was named. */
  version: number;
  score: number;
  estimatedSeconds: number | null;
  body: QuestionBody;
};

/** Null when there is no such question or version, or when it is someone else's. */
export function getQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
  version?: number,
): Promise<Question | null> {
  return withUserContext(db, claims, async (tx) => {
    const [row] = await tx
      .select({
        id: questions.id,
        type: questions.type,
        status: questions.status,
        difficulty: questions.difficulty,
        subjectId: questions.subjectId,
        gradeId: questions.gradeId,
        curriculumId: questions.curriculumId,
        topicId: questions.topicId,
        subtopicId: questions.subtopicId,
        subject: subjects.name,
        grade: grades.name,
        curriculum: curricula.name,
        topic: topics.name,
        subtopic: subtopics.name,
        source: questions.source,
        latestVersion: questions.latestVersion,
        publishedVersion: questions.publishedVersion,
        createdAt: questions.createdAt,
        updatedAt: questions.updatedAt,
        version: questionVersions.version,
        score: questionVersions.score,
        estimatedSeconds: questionVersions.estimatedSeconds,
        content: questionVersions.content,
        answerKey: questionVersions.answerKey,
      })
      .from(questions)
      .innerJoin(
        questionVersions,
        version === undefined
          ? isLatest
          : and(
              eq(questionVersions.questionId, questions.id),
              eq(questionVersions.version, version),
            ),
      )
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .innerJoin(grades, eq(grades.id, questions.gradeId))
      .leftJoin(curricula, eq(curricula.id, questions.curriculumId))
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .leftJoin(subtopics, eq(subtopics.id, questions.subtopicId))
      .where(eq(questions.id, id));
    if (!row) return null;
    const versions = await tx
      .select({
        version: questionVersions.version,
        publishedAt: questionVersions.publishedAt,
        updatedAt: questionVersions.updatedAt,
      })
      .from(questionVersions)
      .where(eq(questionVersions.questionId, id))
      .orderBy(desc(questionVersions.version));
    const { content, answerKey, ...question } = row;
    return {
      ...question,
      tags: await tagsOf(tx, id),
      versions,
      body: questionBodySchema.parse({ content, answerKey }),
    };
  });
}

async function tagsOf(tx: UserTransaction, questionId: string): Promise<string[]> {
  const rows = await tx
    .select({ name: questionTags.name })
    .from(questionTagRelations)
    .innerJoin(questionTags, eq(questionTags.id, questionTagRelations.tagId))
    .where(eq(questionTagRelations.questionId, questionId))
    .orderBy(asc(questionTags.name));
  return rows.map(({ name }) => name);
}

/** The tags that the user has given to questions. */
export function listTags(
  db: Database,
  claims: UserClaims,
): Promise<{ id: string; name: string }[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select({ id: questionTags.id, name: questionTags.name })
      .from(questionTags)
      .orderBy(asc(questionTags.name)),
  );
}

/** Gives questions their tags, creating the tags that do not exist yet. */
async function addTags(
  tx: UserTransaction,
  ownerId: string,
  tagged: { questionId: string; tags: string[] }[],
) {
  const names = [...new Set(tagged.flatMap(({ tags }) => tags))];
  if (names.length === 0) return;
  await tx
    .insert(questionTags)
    .values(names.map((name) => ({ ownerId, name })))
    .onConflictDoNothing();
  const known = await tx
    .select({ id: questionTags.id, name: questionTags.name })
    .from(questionTags)
    .where(inArray(questionTags.name, names));
  await tx
    .insert(questionTagRelations)
    .values(
      tagged.flatMap(({ questionId, tags }) =>
        known
          .filter(({ name }) => tags.includes(name))
          .map((tag) => ({ ownerId, questionId, tagId: tag.id })),
      ),
    );
}

/** A tag exists only as long as a question has it. */
const deleteUnusedTags = (tx: UserTransaction) =>
  tx
    .delete(questionTags)
    .where(
      notInArray(
        questionTags.id,
        tx.select({ id: questionTagRelations.tagId }).from(questionTagRelations),
      ),
    );

/** A picture that belongs to someone else, or does not exist, must not get into a question. */
async function ownsImages(tx: UserTransaction, bodies: QuestionBody[]): Promise<boolean> {
  const ids = [...new Set(bodies.flatMap(questionImageIds))];
  if (ids.length === 0) return true;
  const found = await tx
    .select({ id: questionAssets.id })
    .from(questionAssets)
    .where(inArray(questionAssets.id, ids));
  return found.length === ids.length;
}

function questionColumns(claims: UserClaims, { details, body }: QuestionInput) {
  const { subjectId, gradeId, curriculumId, topicId, subtopicId, difficulty, source } = details;
  return {
    subjectId,
    gradeId,
    curriculumId,
    topicId,
    subtopicId,
    difficulty,
    source,
    updatedBy: claims.sub,
    searchText: normalizeForSearch(questionText(body.content)),
  };
}

const versionColumns = ({ details, body }: QuestionInput) => ({
  content: body.content,
  answerKey: body.answerKey,
  score: totalScore(body, details.score),
  estimatedSeconds: details.estimatedSeconds,
});

async function insertQuestions(
  tx: UserTransaction,
  claims: UserClaims,
  inputs: QuestionInput[],
): Promise<string[]> {
  const rows = inputs.map((input) => ({ id: randomUUID(), input }));
  const now = Date.now();
  await tx.insert(questions).values(
    rows.map(({ id, input }, index) => ({
      ...questionColumns(claims, input),
      id,
      // A list shows the newest first, so this keeps questions from one import in their order.
      createdAt: new Date(now - index),
      createdBy: claims.sub,
      type: input.body.content.type,
    })),
  );
  await tx
    .insert(questionVersions)
    .values(
      rows.map(({ id, input }) => ({ ...versionColumns(input), questionId: id, version: 1 })),
    );
  await addTags(
    tx,
    claims.sub,
    rows.map(({ id, input }) => ({ questionId: id, tags: input.details.tags })),
  );
  return rows.map(({ id }) => id);
}

/** Locks the question, so that two changes to it happen one after the other. */
async function lockQuestion(tx: UserTransaction, id: string) {
  const [question] = await tx.select().from(questions).where(eq(questions.id, id)).for("update");
  if (!question) return null;
  const [latest] = await tx
    .select()
    .from(questionVersions)
    .where(
      and(
        eq(questionVersions.questionId, id),
        eq(questionVersions.version, question.latestVersion),
      ),
    );
  return latest ? { question, latest } : null;
}

/** Creates several questions, or none if any of them fails. Always as drafts. */
export function createQuestions(
  db: Database,
  claims: UserClaims,
  inputs: QuestionInput[],
): Promise<string[] | null> {
  return withUserContext(db, claims, async (tx) => {
    const bodies = inputs.map(({ body }) => body);
    return (await ownsImages(tx, bodies)) ? insertQuestions(tx, claims, inputs) : null;
  });
}

export async function createQuestion(
  db: Database,
  claims: UserClaims,
  input: QuestionInput,
): Promise<string | null> {
  return (await createQuestions(db, claims, [input]))?.[0] ?? null;
}

/**
 * Saves the details at once. What the question says goes into its draft; if the newest version is
 * already published, a new draft starts and the published version stays as it was.
 */
export function updateQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
  input: QuestionInput,
): Promise<boolean> {
  return withUserContext(db, claims, async (tx) => {
    const locked = await lockQuestion(tx, id);
    if (!locked || !(await ownsImages(tx, [input.body]))) return false;
    const { question, latest } = locked;
    if (question.status === "archived" || question.type !== input.body.content.type) return false;

    const next = versionColumns(input);
    const { content, answerKey, score, estimatedSeconds } = latest;
    let { latestVersion } = question;
    if (latest.publishedAt === null) {
      await tx.update(questionVersions).set(next).where(eq(questionVersions.id, latest.id));
    } else if (!isDeepStrictEqual(next, { content, answerKey, score, estimatedSeconds })) {
      latestVersion += 1;
      await tx.insert(questionVersions).values({ ...next, questionId: id, version: latestVersion });
    }
    await tx
      .update(questions)
      .set({ ...questionColumns(claims, input), latestVersion })
      .where(eq(questions.id, id));
    await tx.delete(questionTagRelations).where(eq(questionTagRelations.questionId, id));
    await addTags(tx, claims.sub, [{ questionId: id, tags: input.details.tags }]);
    await deleteUnusedTags(tx);
    return true;
  });
}

export type PublishResult = "published" | "notFound" | Problem[];

async function publishLatest(
  tx: UserTransaction,
  claims: UserClaims,
  id: string,
): Promise<PublishResult> {
  const locked = await lockQuestion(tx, id);
  if (!locked || locked.question.status === "archived") return "notFound";
  const { question, latest } = locked;
  if (latest.publishedAt !== null) return "published";
  const problems = findProblems(questionBodySchema.parse(latest));
  if (problems.length > 0) return problems;
  await tx
    .update(questionVersions)
    .set({ publishedAt: new Date() })
    .where(eq(questionVersions.id, latest.id));
  await tx
    .update(questions)
    .set({
      status: "published",
      publishedVersion: question.latestVersion,
      updatedBy: claims.sub,
    })
    .where(eq(questions.id, id));
  return "published";
}

/**
 * Publishes another version of a published question, with the answer that `change` gives it. Exams
 * use that version from then on; attempts that have started keep what they started with. False when
 * the question has changes that are not published, which would go out with it, or when `change`
 * leaves it unfinished.
 */
export async function publishAnswerChange(
  tx: UserTransaction,
  claims: UserClaims,
  id: string,
  change: (body: QuestionBody) => QuestionBody | null,
): Promise<boolean> {
  const locked = await lockQuestion(tx, id);
  if (!locked || !canChangeAnswer(locked.question)) return false;
  const { question, latest } = locked;
  const body = questionBodySchema.parse(latest);
  const next = change(body);
  if (!next || findProblems(next).length > 0 || !questionBodySchema.safeParse(next).success) {
    return false;
  }
  if (isDeepStrictEqual(next, body)) return true;
  const version = question.latestVersion + 1;
  await tx.insert(questionVersions).values({
    questionId: id,
    version,
    content: next.content,
    answerKey: next.answerKey,
    score: latest.score,
    estimatedSeconds: latest.estimatedSeconds,
  });
  await tx
    .update(questions)
    .set({
      latestVersion: version,
      updatedBy: claims.sub,
      // Only a short answer and a numeric question turn into each other.
      ...(next.content.type !== body.content.type && { type: next.content.type }),
    })
    .where(eq(questions.id, id));
  return (await publishLatest(tx, claims, id)) === "published";
}

/** Whether a question is published as it stands, so that a new answer changes nothing else. */
export const canChangeAnswer = (question: {
  status: QuestionStatus;
  latestVersion: number;
  publishedVersion: number | null;
}) => question.status === "published" && question.publishedVersion === question.latestVersion;

/** Makes the newest version final and gives it to new exams. Refuses an unfinished question. */
export function publishQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
): Promise<PublishResult> {
  return withUserContext(db, claims, (tx) => publishLatest(tx, claims, id));
}

/**
 * Creates a question that is published at once, as part of a larger change in the user's own
 * transaction. Creates nothing when it is unfinished, or uses a picture that is not theirs.
 */
export async function createPublishedQuestion(
  tx: UserTransaction,
  claims: UserClaims,
  input: QuestionInput,
): Promise<{ id: string } | { problems: Problem[] } | null> {
  const problems = findProblems(input.body);
  if (problems.length > 0) return { problems };
  if (!(await ownsImages(tx, [input.body]))) return null;
  const [id] = await insertQuestions(tx, claims, [input]);
  await publishLatest(tx, claims, id!);
  return { id: id! };
}

export type StatusChange = "requestReview" | "backToDraft" | "archive" | "restore";

/** Publishing is not here, because it needs checks: see `publishQuestion`. */
export function changeStatus(
  db: Database,
  claims: UserClaims,
  id: string,
  change: StatusChange,
): Promise<boolean> {
  return withUserContext(db, claims, async (tx) => {
    const locked = await lockQuestion(tx, id);
    if (!locked) return false;
    const { status, publishedVersion } = locked.question;
    const next = {
      requestReview: status === "draft" && "pending_review",
      backToDraft: status === "pending_review" && "draft",
      archive: status !== "archived" && "archived",
      restore: status === "archived" && (publishedVersion === null ? "draft" : "published"),
    } as const satisfies Record<StatusChange, QuestionStatus | false>;
    const target = next[change];
    if (!target) return false;
    await tx
      .update(questions)
      .set({ status: target, updatedBy: claims.sub })
      .where(eq(questions.id, id));
    return true;
  });
}

/** Throws away the changes made since a question was published. */
export function discardDraft(db: Database, claims: UserClaims, id: string): Promise<boolean> {
  return withUserContext(db, claims, async (tx) => {
    const locked = await lockQuestion(tx, id);
    if (!locked) return false;
    const { question, latest } = locked;
    if (question.publishedVersion === null || latest.publishedAt !== null) return false;
    await tx.delete(questionVersions).where(eq(questionVersions.id, latest.id));
    const [published] = await tx
      .select({ content: questionVersions.content })
      .from(questionVersions)
      .where(
        and(
          eq(questionVersions.questionId, id),
          eq(questionVersions.version, question.publishedVersion),
        ),
      );
    await tx
      .update(questions)
      .set({
        latestVersion: question.publishedVersion,
        searchText: normalizeForSearch(questionText(published!.content)),
        updatedBy: claims.sub,
      })
      .where(eq(questions.id, id));
    return true;
  });
}

/** A new draft that says the same as the newest version. */
export function duplicateQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
): Promise<string | null> {
  return withUserContext(db, claims, async (tx) => {
    const locked = await lockQuestion(tx, id);
    if (!locked) return null;
    const { question, latest } = locked;
    const [copy] = await insertQuestions(tx, claims, [
      {
        details: {
          ...question,
          tags: await tagsOf(tx, id),
          score: latest.score,
          estimatedSeconds: latest.estimatedSeconds,
        },
        body: questionBodySchema.parse(latest),
      },
    ]);
    return copy ?? null;
  });
}

/** Only for a question that was never published. Others are archived. */
export async function deleteQuestion(
  db: Database,
  claims: UserClaims,
  id: string,
): Promise<boolean> {
  return withUserContext(db, claims, async (tx) => {
    const deleted = await tx
      .delete(questions)
      .where(eq(questions.id, id))
      .returning({ id: questions.id });
    if (deleted.length > 0) await deleteUnusedTags(tx);
    return deleted.length > 0;
  });
}

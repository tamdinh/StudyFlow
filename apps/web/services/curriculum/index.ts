import "server-only";
import { withUserContext, type Database } from "@studyflow/database";
import { curricula, grades, subjects, subtopics, topics } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { asc, eq, sql } from "drizzle-orm";
import type { CurriculumEntry, CurriculumKind } from "@/lib/question-schemas";

type Named = { id: string; name: string };
export type Topic = Named & { subtopics: Named[] };
/** `isOwn` is false for what everyone shares, which nobody can change. */
export type Curriculum = Named & {
  subjectId: string;
  gradeId: string;
  isOwn: boolean;
  topics: Topic[];
};
export type CurriculumTree = {
  subjects: (Named & { isOwn: boolean })[];
  grades: (Named & { level: number })[];
  curricula: Curriculum[];
};

/** Everything the user can choose from: what is shared, and what they made. */
export function getCurriculumTree(db: Database, claims: UserClaims): Promise<CurriculumTree> {
  return withUserContext(db, claims, async (tx) => {
    const subjectRows = await tx
      .select({ id: subjects.id, name: subjects.name, ownerId: subjects.ownerId })
      .from(subjects)
      .orderBy(sql`${subjects.ownerId} is not null`, asc(subjects.name));
    const gradeRows = await tx
      .select({ id: grades.id, name: grades.name, level: grades.level })
      .from(grades)
      .orderBy(asc(grades.level));
    const curriculumRows = await tx
      .select({
        id: curricula.id,
        name: curricula.name,
        ownerId: curricula.ownerId,
        subjectId: curricula.subjectId,
        gradeId: curricula.gradeId,
      })
      .from(curricula)
      .innerJoin(subjects, eq(subjects.id, curricula.subjectId))
      .innerJoin(grades, eq(grades.id, curricula.gradeId))
      .orderBy(asc(subjects.name), asc(grades.level), asc(curricula.name));
    const topicRows = await tx
      .select({ id: topics.id, name: topics.name, curriculumId: topics.curriculumId })
      .from(topics)
      .orderBy(asc(topics.position), asc(topics.name));
    const subtopicRows = await tx
      .select({ id: subtopics.id, name: subtopics.name, topicId: subtopics.topicId })
      .from(subtopics)
      .orderBy(asc(subtopics.position), asc(subtopics.name));

    const withOwn = <Row extends { ownerId: string | null }>({ ownerId, ...row }: Row) => ({
      ...row,
      isOwn: ownerId !== null,
    });
    const childrenOf = <Row extends Named>(rows: Row[], isChild: (row: Row) => boolean) =>
      rows.filter(isChild).map(({ id, name }) => ({ id, name }));
    return {
      subjects: subjectRows.map(withOwn),
      grades: gradeRows,
      curricula: curriculumRows.map((row) => ({
        ...withOwn(row),
        topics: childrenOf(topicRows, (topic) => topic.curriculumId === row.id).map((topic) => ({
          ...topic,
          subtopics: childrenOf(subtopicRows, (subtopic) => subtopic.topicId === topic.id),
        })),
      })),
    };
  });
}

export type ChangeResult = "done" | "exists" | "inUse" | "notFound";

const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

async function change(work: Promise<{ id: string }[]>): Promise<ChangeResult> {
  try {
    return (await work).length > 0 ? "done" : "notFound";
  } catch (error) {
    const { code: ownCode, cause } = error as { code?: string; cause?: { code?: string } };
    // The driver's own error when it was checked at the end of the transaction.
    const code = cause?.code ?? ownCode;
    if (code === UNIQUE_VIOLATION) return "exists";
    if (code === FOREIGN_KEY_VIOLATION) return "inUse";
    throw error;
  }
}

export function addToCurriculum(
  db: Database,
  claims: UserClaims,
  entry: CurriculumEntry,
): Promise<ChangeResult> {
  const { name } = entry;
  const ownerId = claims.sub;
  return change(
    withUserContext(db, claims, (tx) => {
      switch (entry.kind) {
        case "subject":
          return tx.insert(subjects).values({ name, ownerId }).returning({ id: subjects.id });
        case "curriculum": {
          const { subjectId, gradeId } = entry;
          return tx
            .insert(curricula)
            .values({ name, ownerId, subjectId, gradeId })
            .returning({ id: curricula.id });
        }
        case "topic": {
          const { curriculumId } = entry;
          const position = sql`(select coalesce(max(position), 0) + 1 from topics where curriculum_id = ${curriculumId})`;
          return tx
            .insert(topics)
            .values({ name, curriculumId, position })
            .returning({ id: topics.id });
        }
        case "subtopic": {
          const { topicId } = entry;
          const position = sql`(select coalesce(max(position), 0) + 1 from subtopics where topic_id = ${topicId})`;
          return tx
            .insert(subtopics)
            .values({ name, topicId, position })
            .returning({ id: subtopics.id });
        }
      }
    }),
  );
}

const tables = { subject: subjects, curriculum: curricula, topic: topics, subtopic: subtopics };

export function renameInCurriculum(
  db: Database,
  claims: UserClaims,
  kind: CurriculumKind,
  id: string,
  name: string,
): Promise<ChangeResult> {
  const table = tables[kind];
  return change(
    withUserContext(db, claims, (tx) =>
      tx.update(table).set({ name }).where(eq(table.id, id)).returning({ id: table.id }),
    ),
  );
}

/** Also deletes what is under it. Refused while a question uses any of it. */
export function deleteFromCurriculum(
  db: Database,
  claims: UserClaims,
  kind: CurriculumKind,
  id: string,
): Promise<ChangeResult> {
  const table = tables[kind];
  return change(
    withUserContext(db, claims, (tx) =>
      tx.delete(table).where(eq(table.id, id)).returning({ id: table.id }),
    ),
  );
}

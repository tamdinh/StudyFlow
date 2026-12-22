import "server-only";
import { withUserContext, type Database } from "@studyflow/database";
import {
  groupMembers,
  learningGroups,
  profiles,
  studentProfiles,
  teacherStudentRelationships,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, asc, eq } from "drizzle-orm";

export type TaughtStudent = { id: string; displayName: string; gradeLevel: number | null };
export type Group = { id: string; name: string; studentIds: string[] };

/** A teacher's linked students, and their groups. */
export function getTeaching(
  db: Database,
  claims: UserClaims,
): Promise<{ students: TaughtStudent[]; groups: Group[] }> {
  return withUserContext(db, claims, async (tx) => {
    const students = await tx
      .select({
        id: studentProfiles.id,
        displayName: studentProfiles.displayName,
        gradeLevel: studentProfiles.gradeLevel,
      })
      .from(teacherStudentRelationships)
      .innerJoin(studentProfiles, eq(studentProfiles.id, teacherStudentRelationships.studentId))
      .where(eq(teacherStudentRelationships.teacherId, claims.sub))
      .orderBy(asc(studentProfiles.displayName), asc(studentProfiles.id));
    const groups = await tx
      .select({ id: learningGroups.id, name: learningGroups.name })
      .from(learningGroups)
      .orderBy(asc(learningGroups.createdAt));
    const members = await tx
      .select({ groupId: groupMembers.groupId, studentId: groupMembers.studentId })
      .from(groupMembers);
    return {
      students,
      groups: groups.map((group) => ({
        ...group,
        studentIds: members
          .filter(({ groupId }) => groupId === group.id)
          .map(({ studentId }) => studentId),
      })),
    };
  });
}

export async function createGroup(db: Database, claims: UserClaims, name: string): Promise<void> {
  await withUserContext(db, claims, (tx) =>
    tx.insert(learningGroups).values({ teacherId: claims.sub, name }),
  );
}

export async function deleteGroup(db: Database, claims: UserClaims, id: string): Promise<boolean> {
  const deleted = await withUserContext(db, claims, (tx) =>
    tx.delete(learningGroups).where(eq(learningGroups.id, id)).returning({ id: learningGroups.id }),
  );
  return deleted.length > 0;
}

/** Fails, by foreign key, unless both the group and the student are this teacher's. */
export async function addToGroup(
  db: Database,
  claims: UserClaims,
  groupId: string,
  studentId: string,
): Promise<void> {
  await withUserContext(db, claims, (tx) =>
    tx
      .insert(groupMembers)
      .values({ groupId, studentId, teacherId: claims.sub })
      .onConflictDoNothing(),
  );
}

export async function removeFromGroup(
  db: Database,
  claims: UserClaims,
  groupId: string,
  studentId: string,
): Promise<boolean> {
  const removed = await withUserContext(db, claims, (tx) =>
    tx
      .delete(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.studentId, studentId)))
      .returning({ id: groupMembers.id }),
  );
  return removed.length > 0;
}

/** The teachers who can see a student, for the student and their family. */
export function listTeachers(
  db: Database,
  claims: UserClaims,
  studentId: string,
): Promise<{ id: string; displayName: string }[]> {
  return withUserContext(db, claims, (tx) =>
    tx
      .select({ id: profiles.id, displayName: profiles.displayName })
      .from(teacherStudentRelationships)
      .innerJoin(profiles, eq(profiles.id, teacherStudentRelationships.teacherId))
      .where(eq(teacherStudentRelationships.studentId, studentId))
      .orderBy(asc(profiles.displayName)),
  );
}

/** Ends a teacher's access to a student. Either side can. */
export async function endTeaching(
  db: Database,
  claims: UserClaims,
  teacherId: string,
  studentId: string,
): Promise<boolean> {
  const ended = await withUserContext(db, claims, (tx) =>
    tx
      .delete(teacherStudentRelationships)
      .where(
        and(
          eq(teacherStudentRelationships.teacherId, teacherId),
          eq(teacherStudentRelationships.studentId, studentId),
        ),
      )
      .returning({ id: teacherStudentRelationships.id }),
  );
  return ended.length > 0;
}

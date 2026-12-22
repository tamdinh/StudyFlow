import "server-only";
import { withUserContext, type Database, type UserTransaction } from "@studyflow/database";
import { studentProfiles, studentSessions } from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, eq, or, sql } from "drizzle-orm";
import { z } from "zod";

/** `studentId` is null when the child was deleted after the login was handed over. */
export type StudentMode = { studentId: string | null };

const isThisSession = eq(studentSessions.sessionId, sql`(select app_private.current_session_id())`);

/** Whether a parent has handed this login to a child. Null when they have not. */
export async function getStudentMode(
  db: Database,
  claims: UserClaims,
): Promise<StudentMode | null> {
  const [locked] = await withUserContext(db, claims, (tx) =>
    tx.select({ studentId: studentSessions.studentId }).from(studentSessions).where(isThisSession),
  );
  return locked ?? null;
}

/**
 * Locks this login to one child's pages. Only a new login, which needs the password, gets out.
 * False when the child is not the user's, or the login is already locked to another one.
 */
export async function enterStudentMode(
  db: Database,
  claims: UserClaims,
  studentId: string,
): Promise<boolean> {
  const sessionId = z.uuid().safeParse(claims.session_id);
  if (!sessionId.success) return false;
  return withUserContext(db, claims, async (tx) => {
    const [student] = await tx
      .select({ id: studentProfiles.id })
      .from(studentProfiles)
      .where(
        and(
          eq(studentProfiles.id, studentId),
          sql`${studentProfiles.id} in (select app_private.managed_student_ids())`,
        ),
      );
    if (!student) return false;
    await tx
      .insert(studentSessions)
      .values({ sessionId: sessionId.data, userId: claims.sub, studentId })
      .onConflictDoNothing();
    const [locked] = await tx
      .select({ studentId: studentSessions.studentId })
      .from(studentSessions)
      .where(isThisSession);
    return locked?.studentId === studentId;
  });
}

/**
 * Whether it is this student who is using this login: it is their own, or a parent handed it to
 * them. A parent who only looks at a child's page cannot answer for them.
 */
export async function isTheStudent(tx: UserTransaction, claims: UserClaims, studentId: string) {
  const [found] = await tx
    .select({ id: studentProfiles.id })
    .from(studentProfiles)
    .leftJoin(studentSessions, isThisSession)
    .where(
      and(
        eq(studentProfiles.id, studentId),
        or(
          eq(studentProfiles.userId, claims.sub),
          eq(studentSessions.studentId, studentProfiles.id),
        ),
      ),
    );
  return found !== undefined;
}

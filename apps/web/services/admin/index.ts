import "server-only";
import { withOwnerRights, type Database, type UserTransaction } from "@studyflow/database";
import {
  appSettings,
  auditLog,
  documentImportPages,
  documentImports,
  importAnswerFiles,
  questionAssets,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { eq, sql } from "drizzle-orm";
import type { Account } from "@/lib/admin-accounts";

/*
 * The platform's administrator manages accounts, not what is in them. Everything here runs with the
 * owner's rights and so bypasses Row Level Security: a caller has to check `isAdminAccount` first.
 */

/**
 * Whether this user is one of the administrators. It asks the database rather than the token, and
 * only a confirmed address counts: anyone can register with an address that is not theirs.
 */
export async function isAdminAccount(
  db: Database,
  userId: string,
  adminEmails: string[],
): Promise<boolean> {
  if (adminEmails.length === 0) return false;
  const [user] = await db.execute<{ email: string | null }>(sql`
    select email from auth.users
    where id = ${userId} and email_confirmed_at is not null
      and (banned_until is null or banned_until <= now())`);
  return !!user?.email && adminEmails.includes(user.email.toLowerCase());
}

/** Every account that logs in, the newest first. Children without a login are only counted. */
export async function listAccounts(db: Database, adminEmails: string[]): Promise<Account[]> {
  const rows = await db.execute<{
    id: string;
    name: string;
    email: string | null;
    is_student: boolean;
    is_confirmed: boolean;
    is_locked: boolean;
    created_at: string;
    children: number;
  }>(sql`
    select p.id, p.display_name as name, u.email, 'student' = any(p.roles) as is_student,
      u.email_confirmed_at is not null as is_confirmed,
      coalesce(u.banned_until > now(), false) as is_locked,
      p.created_at,
      (select count(*)::int from public.student_profiles s
        where s.user_id is distinct from p.id and s.family_id in
          (select m.family_id from public.family_members m where m.user_id = p.id)) as children
    from public.profiles p
    join auth.users u on u.id = p.id
    order by p.created_at desc, p.id`);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email ?? "",
    isStudent: row.is_student,
    isAdmin: row.is_confirmed && adminEmails.includes((row.email ?? "").toLowerCase()),
    isConfirmed: row.is_confirmed,
    isLocked: row.is_locked,
    createdAt: new Date(row.created_at),
    children: row.children,
  }));
}

/** The account, held until the transaction ends, or null when an administrator may not touch it. */
async function findTarget(
  tx: UserTransaction,
  claims: UserClaims,
  userId: string,
  adminEmails: string[],
) {
  if (userId === claims.sub) return null;
  const [user] = await tx.execute<{ email: string | null; is_confirmed: boolean }>(sql`
    select email, email_confirmed_at is not null as is_confirmed
    from auth.users where id = ${userId} for update`);
  if (!user) return null;
  const email = (user.email ?? "").toLowerCase();
  return user.is_confirmed && adminEmails.includes(email) ? null : { email };
}

/**
 * Locks or unlocks an account. False when there is no such account, or it is an administrator's.
 * Locking is Supabase Auth's own ban, and the database hides everything from a banned login.
 */
export function setAccountLocked(
  db: Database,
  claims: UserClaims,
  userId: string,
  locked: boolean,
  adminEmails: string[],
): Promise<boolean> {
  return withOwnerRights(db, claims, async (tx) => {
    if (!(await findTarget(tx, claims, userId, adminEmails))) return false;
    const until = locked ? sql`now() + interval '100 years'` : sql`null`;
    await tx.execute(sql`update auth.users set banned_until = ${until} where id = ${userId}`);
    await tx.insert(auditLog).values({
      actorId: claims.sub,
      action: locked ? "lock" : "unlock",
      tableName: "users",
      recordId: userId,
    });
    return true;
  });
}

export type Deletion =
  { status: "deleted"; files: string[] } | { status: "refused" } | { status: "wrong_email" };

/**
 * Deletes an account and everything only that person is responsible for, as deleting one's own
 * account does. The typed address has to match. Returns the files to remove from storage.
 */
export function deleteAccountAsAdmin(
  db: Database,
  claims: UserClaims,
  userId: string,
  typedEmail: string,
  adminEmails: string[],
): Promise<Deletion> {
  return withOwnerRights(db, claims, async (tx): Promise<Deletion> => {
    const target = await findTarget(tx, claims, userId, adminEmails);
    if (!target) return { status: "refused" };
    if (typedEmail.trim().toLowerCase() !== target.email) return { status: "wrong_email" };
    const keys = [
      ...(await tx
        .select({ key: questionAssets.storageKey })
        .from(questionAssets)
        .where(eq(questionAssets.ownerId, userId))),
      ...(await tx
        .select({ key: documentImports.storageKey })
        .from(documentImports)
        .where(eq(documentImports.ownerId, userId))),
      ...(await tx
        .select({ key: documentImports.answersStorageKey })
        .from(documentImports)
        .where(eq(documentImports.ownerId, userId))),
      ...(await tx
        .select({ key: importAnswerFiles.storageKey })
        .from(importAnswerFiles)
        .where(eq(importAnswerFiles.ownerId, userId))),
      ...(await tx
        .select({ key: documentImportPages.imageKey })
        .from(documentImportPages)
        .where(eq(documentImportPages.ownerId, userId))),
    ];
    await tx.execute(sql`delete from auth.users where id = ${userId}`);
    return { status: "deleted", files: keys.flatMap(({ key }) => key ?? []) };
  });
}

export async function isRegistrationOpen(db: Database): Promise<boolean> {
  const [settings] = await db.select({ open: appSettings.registrationOpen }).from(appSettings);
  return settings?.open ?? true;
}

export async function setRegistrationOpen(
  db: Database,
  claims: UserClaims,
  open: boolean,
): Promise<void> {
  await withOwnerRights(db, claims, (tx) => tx.update(appSettings).set({ registrationOpen: open }));
}

import { userClaimsSchema, type UserClaims } from "@studyflow/validation/user-claims";
import { sql } from "drizzle-orm";
import type { Database } from "./client.ts";

export type UserTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/**
 * Runs `work` in a transaction as the signed-in user, so Row Level Security applies exactly as it
 * does through Supabase's own API and `auth.uid()` returns the user's id.
 *
 * `claims` must come from a token that has been verified, for example by `auth.getClaims()`.
 * The role and claims are local to the transaction, so they never leak to the next user of a
 * pooled connection.
 */
export async function withUserContext<Result>(
  db: Database,
  claims: UserClaims,
  work: (tx: UserTransaction) => Promise<Result>,
): Promise<Result> {
  const verified = JSON.stringify(userClaimsSchema.parse(claims));
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('request.jwt.claims', ${verified}, true)`);
    await tx.execute(sql`set local role authenticated`);
    return work(tx);
  });
}

import "server-only";
import type { Database, UserTransaction } from "@studyflow/database";
import { sql } from "drizzle-orm";

/* Keys and passwords that are entered on the admin page. Supabase Vault stores them encrypted. */

export const readSecret = async (tx: Database | UserTransaction, id: string) => {
  const [row] = await tx.execute<{ secret: string | null }>(
    sql`select decrypted_secret as secret from vault.decrypted_secrets where id = ${id}`,
  );
  return row?.secret ?? null;
};

/** Replaces the secret with this id, or stores a new one. Returns its id. */
export async function storeSecret(
  tx: UserTransaction,
  id: string | null,
  secret: string,
): Promise<string> {
  try {
    if (id) {
      await tx.execute(sql`select vault.update_secret(${id}::uuid, ${secret})`);
      return id;
    }
    const [row] = await tx.execute<{ id: string }>(
      sql`select vault.create_secret(${secret}) as id`,
    );
    return row!.id;
  } catch (error) {
    // A failed query's message lists its values, and this one must not reach a log.
    const cause = error instanceof Error ? error.cause : undefined;
    throw new Error("Could not store a secret in Supabase Vault", { cause });
  }
}

export const deleteSecret = async (tx: UserTransaction, id: string) => {
  await tx.execute(sql`delete from vault.secrets where id = ${id}`);
};

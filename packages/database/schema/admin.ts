import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";

/** The language models that the document worker can talk to; `settings.py` has the same names. */
const providers = sql.raw("'openai', 'anthropic', 'gemini', 'openrouter', 'compatible'");

/**
 * What the platform's administrator switches, in one row that a migration inserts. It has no
 * policies or grants: only the server reads and writes it.
 */
export const appSettings = pgTable(
  "app_settings",
  {
    id: primaryId(),
    /** Always true, and unique, so that there is only one row. */
    singleton: boolean("singleton").notNull().default(true),
    /** A trigger on `auth.users` refuses new accounts while this is false. */
    registrationOpen: boolean("registration_open").notNull().default(true),
    /**
     * Which of `ai_providers` reads documents, or "none" for simple rules. Null: the administrator
     * has not chosen, and the worker follows its own environment variables.
     */
    aiProvider: text("ai_provider"),
    ...timestamps(),
  },
  (table) => [
    unique("app_settings_singleton_unique").on(table.singleton),
    check("app_settings_singleton_check", sql`${table.singleton}`),
    check(
      "app_settings_ai_provider_check",
      sql`${table.aiProvider} = 'none' or ${table.aiProvider} in (${providers})`,
    ),
  ],
).enableRLS();

/**
 * What the administrator entered for a language model. It has no policies or grants: only the server
 * reads and writes it. The key itself is in Supabase Vault, which stores it encrypted.
 */
export const aiProviders = pgTable(
  "ai_providers",
  {
    id: primaryId(),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    /** Only of "compatible": the other providers have their own address. */
    baseUrl: text("base_url"),
    /** The key's id in `vault.secrets`. Null when a server of one's own asks for none. */
    secretId: uuid("secret_id"),
    /** The end of the key, to tell which one is stored. */
    keyHint: text("key_hint"),
    ...timestamps(),
  },
  (table) => [
    unique("ai_providers_provider_unique").on(table.provider),
    check("ai_providers_provider_check", sql`${table.provider} in (${providers})`),
    check("ai_providers_model_check", isTrimmed(table.model, 200)),
    check(
      "ai_providers_base_url_check",
      sql`(${table.provider} = 'compatible') = (${table.baseUrl} is not null)`,
    ),
  ],
).enableRLS();

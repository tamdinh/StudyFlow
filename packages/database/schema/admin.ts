import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { isTrimmed, primaryId, timestamps } from "./columns.ts";
import { subjects } from "./curriculum.ts";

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
    /**
     * Which provider and model suggest answers to the questions of a subject that has none of its own
     * in `ai_subject_models`. Null, both: the one that reads documents does. Its key and address are
     * those of its row in `ai_providers`.
     */
    solverProvider: text("solver_provider"),
    solverModel: text("solver_model"),
    ...timestamps(),
  },
  (table) => [
    unique("app_settings_singleton_unique").on(table.singleton),
    check("app_settings_singleton_check", sql`${table.singleton}`),
    check(
      "app_settings_ai_provider_check",
      sql`${table.aiProvider} = 'none' or ${table.aiProvider} in (${providers})`,
    ),
    check("app_settings_solver_provider_check", sql`${table.solverProvider} in (${providers})`),
    check(
      "app_settings_solver_check",
      sql`(${table.solverProvider} is null) = (${table.solverModel} is null)`,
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
    /**
     * Only of "openrouter": whether a document may go to a company that keeps it or trains with it.
     * The other providers follow the terms of the account.
     */
    allowTraining: boolean("allow_training").notNull().default(true),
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

/**
 * Another model that suggests answers to the questions of one shared subject. It has no policies or
 * grants: only the server and the worker read it.
 */
export const aiSubjectModels = pgTable(
  "ai_subject_models",
  {
    id: primaryId(),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => subjects.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    ...timestamps(),
  },
  (table) => [
    unique("ai_subject_models_subject_id_unique").on(table.subjectId),
    check("ai_subject_models_provider_check", sql`${table.provider} in (${providers})`),
    check("ai_subject_models_model_check", isTrimmed(table.model, 200)),
  ],
).enableRLS();

/**
 * Where and when the document worker backs everything up, in one row that the first save inserts. It
 * has no policies or grants: only the server and the worker read it. Every secret is in Supabase
 * Vault: the S3 secret key, Google's client secret and token, and the password of the backups.
 */
export const backupSettings = pgTable(
  "backup_settings",
  {
    id: primaryId(),
    /** Always true, and unique, so that there is only one row. */
    singleton: boolean("singleton").notNull().default(true),
    /** "s3" or "google_drive". The other one's columns keep what was entered for it. */
    destination: text("destination").notNull().default("s3"),
    frequency: text("frequency").notNull().default("off"),
    /** Of the day, in Vietnam, where everyone here lives. */
    hour: integer("hour").notNull().default(2),
    /** How many successful backups stay at the destination. */
    keep: integer("keep").notNull().default(14),
    /** The folder in the bucket, or the name of the folder in Google Drive. */
    folder: text("folder").notNull(),
    endpoint: text("endpoint"),
    region: text("region"),
    bucket: text("bucket"),
    accessKeyId: text("access_key_id"),
    secretKeyId: uuid("secret_key_id"),
    /** Of the OAuth client that the administrator made in Google Cloud. */
    googleClientId: text("google_client_id"),
    googleClientSecretId: uuid("google_client_secret_id"),
    /** The refresh token. Null until the administrator has connected an account. */
    googleTokenId: uuid("google_token_id"),
    /** Of the connected account, to show which one it is. */
    googleEmail: text("google_email"),
    passwordId: uuid("password_id").notNull(),
    /** New with every new password, so that the files are copied again under it. */
    passwordVersion: uuid("password_version").notNull().defaultRandom(),
    /** Null while nothing is scheduled. */
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    ...timestamps(),
  },
  (table) => [
    unique("backup_settings_singleton_unique").on(table.singleton),
    check("backup_settings_singleton_check", sql`${table.singleton}`),
    check("backup_settings_destination_check", sql`${table.destination} in ('s3', 'google_drive')`),
    check(
      "backup_settings_s3_check",
      sql`${table.destination} <> 's3' or num_nulls(${table.endpoint}, ${table.region}, ${table.bucket}, ${table.accessKeyId}, ${table.secretKeyId}) = 0`,
    ),
    check(
      "backup_settings_google_drive_check",
      sql`${table.destination} <> 'google_drive' or num_nulls(${table.googleClientId}, ${table.googleClientSecretId}) = 0`,
    ),
    check("backup_settings_frequency_check", sql`${table.frequency} in ('off', 'daily', 'weekly')`),
    check("backup_settings_hour_check", sql`${table.hour} between 0 and 23`),
    check("backup_settings_keep_check", sql`${table.keep} between 1 and 90`),
  ],
).enableRLS();

/**
 * The queue of backups, which is also their history. The web application adds a row for "back up
 * now", the worker one when the schedule is due. It has no policies or grants.
 */
export const backupRuns = pgTable(
  "backup_runs",
  {
    id: primaryId(),
    status: text("status").notNull().default("queued"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    /** The database's archive at the destination. */
    objectKey: text("object_key"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    /** The files at the destination that belong to this backup. */
    files: jsonb("files").$type<string[]>(),
    errorCode: text("error_code"),
    ...timestamps(),
  },
  (table) => [
    // One at a time.
    uniqueIndex("backup_runs_active_unique")
      .on(sql`(true)`)
      .where(sql`${table.status} in ('queued', 'running')`),
    check(
      "backup_runs_status_check",
      sql`${table.status} in ('queued', 'running', 'done', 'failed')`,
    ),
  ],
).enableRLS();

/**
 * The latest failures of the language model, for the admin page. The worker writes them and keeps only
 * the newest. It has no policies or grants. Nothing of a document belongs here.
 */
export const aiErrors = pgTable("ai_errors", {
  id: primaryId(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  /** As `document_imports.error_code`, or "unexpected". */
  code: text("code").notNull(),
  httpStatus: integer("http_status"),
  /** The provider's own words. */
  detail: text("detail"),
  /** True when rules read the document instead. */
  usedRules: boolean("used_rules").notNull(),
}).enableRLS();

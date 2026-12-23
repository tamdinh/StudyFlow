CREATE TABLE "backup_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"object_key" text,
	"size_bytes" bigint,
	"files" jsonb,
	"error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "backup_runs_status_check" CHECK ("backup_runs"."status" in ('queued', 'running', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "backup_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "backup_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"singleton" boolean DEFAULT true NOT NULL,
	"frequency" text DEFAULT 'off' NOT NULL,
	"hour" integer DEFAULT 2 NOT NULL,
	"keep" integer DEFAULT 14 NOT NULL,
	"endpoint" text NOT NULL,
	"region" text NOT NULL,
	"bucket" text NOT NULL,
	"folder" text NOT NULL,
	"access_key_id" text NOT NULL,
	"secret_key_id" uuid NOT NULL,
	"password_id" uuid NOT NULL,
	"password_version" uuid DEFAULT gen_random_uuid() NOT NULL,
	"next_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "backup_settings_singleton_unique" UNIQUE("singleton"),
	CONSTRAINT "backup_settings_singleton_check" CHECK ("backup_settings"."singleton"),
	CONSTRAINT "backup_settings_frequency_check" CHECK ("backup_settings"."frequency" in ('off', 'daily', 'weekly')),
	CONSTRAINT "backup_settings_hour_check" CHECK ("backup_settings"."hour" between 0 and 23),
	CONSTRAINT "backup_settings_keep_check" CHECK ("backup_settings"."keep" between 1 and 90)
);
--> statement-breakpoint
ALTER TABLE "backup_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "backup_runs_active_unique" ON "backup_runs" USING btree ((true)) WHERE "backup_runs"."status" in ('queued', 'running');--> statement-breakpoint

-- Everything from here on is written by hand; Drizzle does not generate it.

CREATE TRIGGER set_updated_at BEFORE UPDATE ON "backup_settings"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "backup_runs"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE POLICY "backup_settings_not_locked" ON "backup_settings" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));--> statement-breakpoint
CREATE POLICY "backup_runs_not_locked" ON "backup_runs" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));

CREATE TABLE "import_question_rereads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"found_id" uuid,
	"page_number" smallint,
	"region" jsonb,
	"storage_key" text,
	"file_type" "import_file_type",
	"status" "import_status" DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error_code" text,
	"data" jsonb,
	"confidence" numeric(3, 2),
	"warnings" text[],
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_question_rereads_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "import_question_rereads_found_id_unique" UNIQUE("found_id"),
	CONSTRAINT "import_question_rereads_source_check" CHECK (("import_question_rereads"."region" is null) <> ("import_question_rereads"."storage_key" is null) and ("import_question_rereads"."region" is null) = ("import_question_rereads"."page_number" is null) and ("import_question_rereads"."storage_key" is null) = ("import_question_rereads"."file_type" is null)),
	CONSTRAINT "import_question_rereads_error_check" CHECK (("import_question_rereads"."status" = 'failed') = ("import_question_rereads"."error_code" is not null)),
	CONSTRAINT "import_question_rereads_ready_check" CHECK ("import_question_rereads"."status" <> 'ready' or ("import_question_rereads"."data" is not null and "import_question_rereads"."confidence" is not null and "import_question_rereads"."warnings" is not null))
);
--> statement-breakpoint
ALTER TABLE "import_question_rereads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_question_rereads" ADD CONSTRAINT "import_question_rereads_found_id_extracted_questions_id_fk" FOREIGN KEY ("found_id") REFERENCES "public"."extracted_questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_question_rereads" ADD CONSTRAINT "import_question_rereads_import_fk" FOREIGN KEY ("import_id","owner_id") REFERENCES "public"."document_imports"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_question_rereads_import_id_index" ON "import_question_rereads" USING btree ("import_id");--> statement-breakpoint
CREATE INDEX "import_question_rereads_open_index" ON "import_question_rereads" USING btree ("created_at") WHERE "import_question_rereads"."status" in ('queued', 'processing');--> statement-breakpoint
CREATE POLICY "import_question_rereads_select_own" ON "import_question_rereads" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("import_question_rereads"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "import_question_rereads_not_in_student_mode" ON "import_question_rereads" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint

-- Everything below is written by hand; Drizzle does not generate it.

-- As with files of answers: only the server asks and takes over, and only the worker writes what was
-- read.
GRANT SELECT ON "import_question_rereads" TO authenticated;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "import_question_rereads"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
-- The daily limit counts these rows, so deleting one does not make room for another.
CREATE TRIGGER write_audit_log AFTER INSERT OR DELETE ON "import_question_rereads"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE POLICY "import_question_rereads_not_locked" ON "import_question_rereads" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));

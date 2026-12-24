CREATE TABLE "import_answer_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"file_type" "import_file_type" NOT NULL,
	"storage_key" text NOT NULL,
	"status" "import_status" DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error_code" text,
	"method" "import_method",
	"answers" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_answer_files_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "import_answer_files_file_name_check" CHECK (char_length("import_answer_files"."file_name") between 1 and 200 and "import_answer_files"."file_name" = btrim("import_answer_files"."file_name")),
	CONSTRAINT "import_answer_files_error_check" CHECK (("import_answer_files"."status" = 'failed') = ("import_answer_files"."error_code" is not null)),
	CONSTRAINT "import_answer_files_answers_check" CHECK ("import_answer_files"."status" <> 'ready' or ("import_answer_files"."answers" is not null and "import_answer_files"."method" is not null))
);
--> statement-breakpoint
ALTER TABLE "import_answer_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_answer_files" ADD CONSTRAINT "import_answer_files_import_fk" FOREIGN KEY ("import_id","owner_id") REFERENCES "public"."document_imports"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_answer_files_import_id_created_at_index" ON "import_answer_files" USING btree ("import_id","created_at");--> statement-breakpoint
CREATE INDEX "import_answer_files_open_index" ON "import_answer_files" USING btree ("created_at") WHERE "import_answer_files"."status" in ('queued', 'processing');--> statement-breakpoint
CREATE POLICY "import_answer_files_select_own" ON "import_answer_files" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("import_answer_files"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "import_answer_files_not_in_student_mode" ON "import_answer_files" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint

-- Everything below is written by hand; Drizzle does not generate it.

-- As with imports: only the server adds a file, and only the worker reads it.
GRANT SELECT ON "import_answer_files" TO authenticated;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "import_answer_files"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
-- The daily limit counts these rows, so deleting an import does not make room for another.
CREATE TRIGGER write_audit_log AFTER INSERT OR DELETE ON "import_answer_files"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE POLICY "import_answer_files_not_locked" ON "import_answer_files" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));--> statement-breakpoint

-- The type of a question stays as it is, with one exception: an answer that is a number makes a short
-- answer question numeric, which grades itself, and back.
GRANT UPDATE ("type") ON "questions" TO authenticated;--> statement-breakpoint
CREATE FUNCTION app_private.keep_question_type() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.type::text IN ('short_answer', 'numeric') AND NEW.type::text IN ('short_answer', 'numeric') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The type of a question cannot change';
END $$;--> statement-breakpoint
CREATE TRIGGER keep_question_type BEFORE UPDATE OF "type" ON "questions"
  FOR EACH ROW WHEN (OLD.type IS DISTINCT FROM NEW.type)
  EXECUTE FUNCTION app_private.keep_question_type();

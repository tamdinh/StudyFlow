CREATE TABLE "import_answer_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"status" "import_status" DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error_code" text,
	"model" text,
	"questions" jsonb NOT NULL,
	"suggestions" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_answer_suggestions_error_check" CHECK (("import_answer_suggestions"."status" = 'failed') = ("import_answer_suggestions"."error_code" is not null)),
	CONSTRAINT "import_answer_suggestions_ready_check" CHECK ("import_answer_suggestions"."status" <> 'ready' or "import_answer_suggestions"."suggestions" is not null)
);
--> statement-breakpoint
ALTER TABLE "import_answer_suggestions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_answer_suggestions" ADD CONSTRAINT "import_answer_suggestions_import_fk" FOREIGN KEY ("import_id","owner_id") REFERENCES "public"."document_imports"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_answer_suggestions_import_id_created_at_index" ON "import_answer_suggestions" USING btree ("import_id","created_at");--> statement-breakpoint
CREATE INDEX "import_answer_suggestions_open_index" ON "import_answer_suggestions" USING btree ("created_at") WHERE "import_answer_suggestions"."status" in ('queued', 'processing');--> statement-breakpoint
CREATE POLICY "import_answer_suggestions_select_own" ON "import_answer_suggestions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("import_answer_suggestions"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "import_answer_suggestions_not_in_student_mode" ON "import_answer_suggestions" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint

-- Everything below is written by hand; Drizzle does not generate it.

-- As with files of answers: only the server asks, and only the worker writes what was suggested.
GRANT SELECT ON "import_answer_suggestions" TO authenticated;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "import_answer_suggestions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
-- The daily limit counts these rows, so deleting an import does not make room for another.
CREATE TRIGGER write_audit_log AFTER INSERT OR DELETE ON "import_answer_suggestions"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE POLICY "import_answer_suggestions_not_locked" ON "import_answer_suggestions" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));

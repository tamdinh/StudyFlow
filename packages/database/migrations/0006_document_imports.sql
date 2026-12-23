CREATE TYPE "public"."extraction_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."import_file_type" AS ENUM('pdf', 'docx', 'png', 'jpeg');--> statement-breakpoint
CREATE TYPE "public"."import_method" AS ENUM('ai', 'rules');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('queued', 'processing', 'ready', 'failed');--> statement-breakpoint
CREATE TABLE "document_import_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"number" smallint NOT NULL,
	"text" text NOT NULL,
	"is_scanned" boolean NOT NULL,
	"image_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_import_pages_image_key_unique" UNIQUE("image_key"),
	CONSTRAINT "document_import_pages_import_id_number_unique" UNIQUE("import_id","number"),
	CONSTRAINT "document_import_pages_number_check" CHECK ("document_import_pages"."number" > 0)
);
--> statement-breakpoint
ALTER TABLE "document_import_pages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "document_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"file_name" text NOT NULL,
	"file_type" "import_file_type" NOT NULL,
	"byte_size" integer NOT NULL,
	"storage_key" text NOT NULL,
	"details" jsonb NOT NULL,
	"status" "import_status" DEFAULT 'queued' NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"retries" smallint DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error_code" text,
	"method" "import_method",
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_imports_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "document_imports_id_owner_id_unique" UNIQUE("id","owner_id"),
	CONSTRAINT "document_imports_file_name_check" CHECK (char_length("document_imports"."file_name") between 1 and 200 and "document_imports"."file_name" = btrim("document_imports"."file_name")),
	CONSTRAINT "document_imports_byte_size_check" CHECK ("document_imports"."byte_size" > 0),
	CONSTRAINT "document_imports_error_check" CHECK (("document_imports"."status" = 'failed') = ("document_imports"."error_code" is not null)),
	CONSTRAINT "document_imports_method_check" CHECK ("document_imports"."status" <> 'ready' or "document_imports"."method" is not null)
);
--> statement-breakpoint
ALTER TABLE "document_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "extracted_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"import_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"page_number" smallint NOT NULL,
	"region" jsonb,
	"data" jsonb NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	"warnings" text[] NOT NULL,
	"edited" jsonb,
	"status" "extraction_status" DEFAULT 'pending' NOT NULL,
	"reviewed_at" timestamp with time zone,
	"question_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extracted_questions_import_id_position_unique" UNIQUE("import_id","position"),
	CONSTRAINT "extracted_questions_confidence_check" CHECK ("extracted_questions"."confidence" between 0 and 1),
	CONSTRAINT "extracted_questions_reviewed_check" CHECK (("extracted_questions"."status" = 'pending') = ("extracted_questions"."reviewed_at" is null)),
	CONSTRAINT "extracted_questions_question_check" CHECK ("extracted_questions"."question_id" is null or "extracted_questions"."status" = 'approved')
);
--> statement-breakpoint
ALTER TABLE "extracted_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document_import_pages" ADD CONSTRAINT "document_import_pages_import_fk" FOREIGN KEY ("import_id","owner_id") REFERENCES "public"."document_imports"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_imports" ADD CONSTRAINT "document_imports_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extracted_questions" ADD CONSTRAINT "extracted_questions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "extracted_questions" ADD CONSTRAINT "extracted_questions_import_fk" FOREIGN KEY ("import_id","owner_id") REFERENCES "public"."document_imports"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_imports_owner_id_created_at_index" ON "document_imports" USING btree ("owner_id","created_at");--> statement-breakpoint
CREATE INDEX "document_imports_open_index" ON "document_imports" USING btree ("created_at") WHERE "document_imports"."status" in ('queued', 'processing');--> statement-breakpoint
CREATE INDEX "extracted_questions_question_id_index" ON "extracted_questions" USING btree ("question_id");--> statement-breakpoint

-- Everything from here to the first policy is written by hand; Drizzle does not generate it.

-- Only the server creates imports, and only the worker fills them. An import that a user could write
-- might name someone else's file.
GRANT SELECT, DELETE ON "document_imports" TO authenticated;--> statement-breakpoint
GRANT SELECT ON "document_import_pages" TO authenticated;--> statement-breakpoint
GRANT SELECT, UPDATE (edited, status, reviewed_at, question_id) ON "extracted_questions" TO authenticated;--> statement-breakpoint

CREATE TRIGGER set_updated_at BEFORE UPDATE ON "document_imports"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "document_import_pages"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "extracted_questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
-- The daily limit counts these rows, so deleting an import does not make room for another.
CREATE TRIGGER write_audit_log AFTER INSERT OR DELETE ON "document_imports"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER UPDATE OF status ON "extracted_questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint

CREATE POLICY "document_import_pages_select_own" ON "document_import_pages" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("document_import_pages"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "document_import_pages_not_in_student_mode" ON "document_import_pages" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "document_imports_select_own" ON "document_imports" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("document_imports"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "document_imports_delete_own" ON "document_imports" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("document_imports"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "document_imports_not_in_student_mode" ON "document_imports" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "extracted_questions_select_own" ON "extracted_questions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("extracted_questions"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "extracted_questions_update_own" ON "extracted_questions" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("extracted_questions"."owner_id" = (select auth.uid())) WITH CHECK ("extracted_questions"."owner_id" = (select auth.uid()) and ("extracted_questions"."question_id" is null or "extracted_questions"."question_id" in (select id from questions)));--> statement-breakpoint
CREATE POLICY "extracted_questions_not_in_student_mode" ON "extracted_questions" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));
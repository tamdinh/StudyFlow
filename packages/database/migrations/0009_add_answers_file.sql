ALTER TABLE "document_imports" ADD COLUMN "answers_file_type" "import_file_type";--> statement-breakpoint
ALTER TABLE "document_imports" ADD COLUMN "answers_storage_key" text;--> statement-breakpoint
ALTER TABLE "document_imports" ADD CONSTRAINT "document_imports_answers_storage_key_unique" UNIQUE("answers_storage_key");--> statement-breakpoint
ALTER TABLE "document_imports" ADD CONSTRAINT "document_imports_answers_check" CHECK (("document_imports"."answers_file_type" is null) = ("document_imports"."answers_storage_key" is null));
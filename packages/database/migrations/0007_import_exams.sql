ALTER TABLE "document_imports" ADD COLUMN "create_exam" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "document_imports" ADD COLUMN "exam_info" jsonb;--> statement-breakpoint
ALTER TABLE "document_imports" ADD COLUMN "exam_id" uuid;--> statement-breakpoint
ALTER TABLE "document_imports" ADD CONSTRAINT "document_imports_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_imports" ADD CONSTRAINT "document_imports_exam_id_unique" UNIQUE("exam_id");
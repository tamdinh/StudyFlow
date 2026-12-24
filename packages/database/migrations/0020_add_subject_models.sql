CREATE TABLE "ai_subject_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"subject_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_subject_models_subject_id_unique" UNIQUE("subject_id"),
	CONSTRAINT "ai_subject_models_provider_check" CHECK ("ai_subject_models"."provider" in ('openai', 'anthropic', 'gemini', 'openrouter', 'compatible')),
	CONSTRAINT "ai_subject_models_model_check" CHECK (char_length("ai_subject_models"."model") between 1 and 200 and "ai_subject_models"."model" = btrim("ai_subject_models"."model"))
);
--> statement-breakpoint
ALTER TABLE "ai_subject_models" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "import_answer_suggestions" ADD COLUMN "subject_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_subject_models" ADD CONSTRAINT "ai_subject_models_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_answer_suggestions" ADD CONSTRAINT "import_answer_suggestions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

-- Everything from here on is written by hand; Drizzle does not generate it.

CREATE TRIGGER set_updated_at BEFORE UPDATE ON "ai_subject_models"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE POLICY "ai_subject_models_not_locked" ON "ai_subject_models" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));

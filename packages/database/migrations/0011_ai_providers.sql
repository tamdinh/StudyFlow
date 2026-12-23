CREATE TABLE "ai_providers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"base_url" text,
	"secret_id" uuid,
	"key_hint" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_providers_provider_unique" UNIQUE("provider"),
	CONSTRAINT "ai_providers_provider_check" CHECK ("ai_providers"."provider" in ('openai', 'anthropic', 'gemini', 'openrouter', 'compatible')),
	CONSTRAINT "ai_providers_model_check" CHECK (char_length("ai_providers"."model") between 1 and 200 and "ai_providers"."model" = btrim("ai_providers"."model")),
	CONSTRAINT "ai_providers_base_url_check" CHECK (("ai_providers"."provider" = 'compatible') = ("ai_providers"."base_url" is not null))
);
--> statement-breakpoint
ALTER TABLE "ai_providers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "ai_provider" text;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_ai_provider_check" CHECK ("app_settings"."ai_provider" = 'none' or "app_settings"."ai_provider" in ('openai', 'anthropic', 'gemini', 'openrouter', 'compatible'));--> statement-breakpoint

-- Everything from here on is written by hand; Drizzle does not generate it.

-- Where the keys of the providers are kept, encrypted. Supabase has it installed already.
CREATE EXTENSION IF NOT EXISTS supabase_vault;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "ai_providers"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE POLICY "ai_providers_not_locked" ON "ai_providers" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));

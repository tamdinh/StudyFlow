ALTER TABLE "app_settings" ADD COLUMN "solver_provider" text;--> statement-breakpoint
ALTER TABLE "app_settings" ADD COLUMN "solver_model" text;--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_solver_provider_check" CHECK ("app_settings"."solver_provider" in ('openai', 'anthropic', 'gemini', 'openrouter', 'compatible'));--> statement-breakpoint
ALTER TABLE "app_settings" ADD CONSTRAINT "app_settings_solver_check" CHECK (("app_settings"."solver_provider" is null) = ("app_settings"."solver_model" is null));
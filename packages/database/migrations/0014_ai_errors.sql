CREATE TABLE "ai_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"code" text NOT NULL,
	"http_status" integer,
	"detail" text,
	"used_rules" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_errors" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- Everything from here on is written by hand; Drizzle does not generate it.

CREATE POLICY "ai_errors_not_locked" ON "ai_errors" AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT app_private.is_locked()));

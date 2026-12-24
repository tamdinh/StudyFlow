ALTER TABLE "exams" ADD COLUMN "is_official" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Drizzle does not write grants, and users may change only the columns that are listed for them.
GRANT UPDATE ("is_official") ON "exams" TO authenticated;

CREATE TYPE "public"."question_difficulty" AS ENUM('easy', 'medium', 'hard');--> statement-breakpoint
CREATE TYPE "public"."question_status" AS ENUM('draft', 'pending_review', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."question_type" AS ENUM('single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'numeric', 'matching', 'ordering', 'short_answer', 'essay', 'reading');--> statement-breakpoint
CREATE TABLE "curricula" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"subject_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "curricula_owner_id_subject_id_grade_id_name_unique" UNIQUE NULLS NOT DISTINCT("owner_id","subject_id","grade_id","name"),
	CONSTRAINT "curricula_id_subject_id_grade_id_unique" UNIQUE("id","subject_id","grade_id"),
	CONSTRAINT "curricula_name_check" CHECK (char_length("curricula"."name") between 1 and 80 and "curricula"."name" = btrim("curricula"."name"))
);
--> statement-breakpoint
ALTER TABLE "curricula" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "grades" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"level" smallint NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grades_level_unique" UNIQUE("level"),
	CONSTRAINT "grades_name_unique" UNIQUE("name"),
	CONSTRAINT "grades_name_check" CHECK (char_length("grades"."name") between 1 and 80 and "grades"."name" = btrim("grades"."name"))
);
--> statement-breakpoint
ALTER TABLE "grades" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subjects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subjects_owner_id_name_unique" UNIQUE NULLS NOT DISTINCT("owner_id","name"),
	CONSTRAINT "subjects_name_check" CHECK (char_length("subjects"."name") between 1 and 80 and "subjects"."name" = btrim("subjects"."name"))
);
--> statement-breakpoint
ALTER TABLE "subjects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subtopics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subtopics_topic_id_name_unique" UNIQUE("topic_id","name"),
	CONSTRAINT "subtopics_id_topic_id_unique" UNIQUE("id","topic_id"),
	CONSTRAINT "subtopics_name_check" CHECK (char_length("subtopics"."name") between 1 and 80 and "subtopics"."name" = btrim("subtopics"."name"))
);
--> statement-breakpoint
ALTER TABLE "subtopics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"curriculum_id" uuid NOT NULL,
	"name" text NOT NULL,
	"position" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topics_curriculum_id_name_unique" UNIQUE("curriculum_id","name"),
	CONSTRAINT "topics_id_curriculum_id_unique" UNIQUE("id","curriculum_id"),
	CONSTRAINT "topics_name_check" CHECK (char_length("topics"."name") between 1 and 80 and "topics"."name" = btrim("topics"."name"))
);
--> statement-breakpoint
ALTER TABLE "topics" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "question_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_assets_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "question_assets_mime_type_check" CHECK ("question_assets"."mime_type" in ('image/png', 'image/jpeg', 'image/webp')),
	CONSTRAINT "question_assets_byte_size_check" CHECK ("question_assets"."byte_size" > 0)
);
--> statement-breakpoint
ALTER TABLE "question_assets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "question_tag_relations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_tag_relations_question_id_tag_id_unique" UNIQUE("question_id","tag_id")
);
--> statement-breakpoint
ALTER TABLE "question_tag_relations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "question_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_tags_owner_id_name_unique" UNIQUE("owner_id","name"),
	CONSTRAINT "question_tags_id_owner_id_unique" UNIQUE("id","owner_id"),
	CONSTRAINT "question_tags_name_check" CHECK (char_length("question_tags"."name") between 1 and 40 and "question_tags"."name" = btrim("question_tags"."name") and "question_tags"."name" = lower("question_tags"."name"))
);
--> statement-breakpoint
ALTER TABLE "question_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "question_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"question_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"content" jsonb NOT NULL,
	"answer_key" jsonb NOT NULL,
	"score" numeric(7, 2) NOT NULL,
	"estimated_seconds" integer,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "question_versions_question_id_version_unique" UNIQUE("question_id","version"),
	CONSTRAINT "question_versions_version_check" CHECK ("question_versions"."version" > 0),
	CONSTRAINT "question_versions_score_check" CHECK ("question_versions"."score" > 0),
	CONSTRAINT "question_versions_estimated_seconds_check" CHECK ("question_versions"."estimated_seconds" > 0)
);
--> statement-breakpoint
ALTER TABLE "question_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_by" uuid,
	"type" "question_type" NOT NULL,
	"status" "question_status" DEFAULT 'draft' NOT NULL,
	"difficulty" "question_difficulty" NOT NULL,
	"subject_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"curriculum_id" uuid,
	"topic_id" uuid,
	"subtopic_id" uuid,
	"source" text,
	"latest_version" integer DEFAULT 1 NOT NULL,
	"published_version" integer,
	"search_text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "questions_id_created_by_unique" UNIQUE("id","created_by"),
	CONSTRAINT "questions_classification_check" CHECK (("questions"."topic_id" is null or "questions"."curriculum_id" is not null) and ("questions"."subtopic_id" is null or "questions"."topic_id" is not null)),
	CONSTRAINT "questions_source_check" CHECK (char_length("questions"."source") between 1 and 200 and "questions"."source" = btrim("questions"."source")),
	CONSTRAINT "questions_published_check" CHECK (case when "questions"."status" = 'published' then "questions"."published_version" is not null when "questions"."status" in ('draft', 'pending_review') then "questions"."published_version" is null else true end)
);
--> statement-breakpoint
ALTER TABLE "questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "curricula" ADD CONSTRAINT "curricula_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curricula" ADD CONSTRAINT "curricula_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curricula" ADD CONSTRAINT "curricula_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subtopics" ADD CONSTRAINT "subtopics_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_curriculum_id_curricula_id_fk" FOREIGN KEY ("curriculum_id") REFERENCES "public"."curricula"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_assets" ADD CONSTRAINT "question_assets_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_tag_relations" ADD CONSTRAINT "question_tag_relations_question_fk" FOREIGN KEY ("question_id","owner_id") REFERENCES "public"."questions"("id","created_by") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_tag_relations" ADD CONSTRAINT "question_tag_relations_tag_fk" FOREIGN KEY ("tag_id","owner_id") REFERENCES "public"."question_tags"("id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_tags" ADD CONSTRAINT "question_tags_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "question_versions" ADD CONSTRAINT "question_versions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_updated_by_profiles_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_curriculum_fk" FOREIGN KEY ("curriculum_id","subject_id","grade_id") REFERENCES "public"."curricula"("id","subject_id","grade_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_topic_fk" FOREIGN KEY ("topic_id","curriculum_id") REFERENCES "public"."topics"("id","curriculum_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_subtopic_fk" FOREIGN KEY ("subtopic_id","topic_id") REFERENCES "public"."subtopics"("id","topic_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "questions" ADD CONSTRAINT "questions_published_version_fk" FOREIGN KEY ("id","published_version") REFERENCES "public"."question_versions"("question_id","version") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "curricula_subject_id_index" ON "curricula" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "curricula_grade_id_index" ON "curricula" USING btree ("grade_id");--> statement-breakpoint
CREATE INDEX "question_assets_owner_id_index" ON "question_assets" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "question_tag_relations_tag_id_index" ON "question_tag_relations" USING btree ("tag_id");--> statement-breakpoint
CREATE UNIQUE INDEX "question_versions_one_draft" ON "question_versions" USING btree ("question_id") WHERE "question_versions"."published_at" is null;--> statement-breakpoint
CREATE INDEX "questions_created_by_updated_at_index" ON "questions" USING btree ("created_by","updated_at");--> statement-breakpoint
CREATE INDEX "questions_subject_id_index" ON "questions" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "questions_grade_id_index" ON "questions" USING btree ("grade_id");--> statement-breakpoint
CREATE INDEX "questions_curriculum_id_index" ON "questions" USING btree ("curriculum_id");--> statement-breakpoint
CREATE INDEX "questions_topic_id_index" ON "questions" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "questions_subtopic_id_index" ON "questions" USING btree ("subtopic_id");--> statement-breakpoint

-- Everything from here to the first policy is written by hand; Drizzle does not generate it.

GRANT SELECT, INSERT, UPDATE (name), DELETE ON "subjects" TO authenticated;--> statement-breakpoint
GRANT SELECT ON "grades" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name), DELETE ON "curricula" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name, position), DELETE ON "topics" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name, position), DELETE ON "subtopics" TO authenticated;--> statement-breakpoint
-- The type and the creator of a question never change.
GRANT SELECT, INSERT, DELETE, UPDATE (
  updated_by, status, difficulty, subject_id, grade_id, curriculum_id, topic_id, subtopic_id, source,
  latest_version, published_version, search_text
) ON "questions" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE, UPDATE (
  content, answer_key, score, estimated_seconds, published_at
) ON "question_versions" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "question_tags" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "question_tag_relations" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT ON "question_assets" TO authenticated;--> statement-breakpoint

CREATE TRIGGER set_updated_at BEFORE UPDATE ON "subjects"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "grades"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "curricula"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "topics"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "subtopics"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "question_versions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "question_tags"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "question_tag_relations"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "question_assets"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint

-- Policies already stop users. This stops every other writer as well. A published version goes away
-- only together with its question.
CREATE FUNCTION app_private.keep_published_version() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT FROM public.questions WHERE id = OLD.question_id) THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'A published question version cannot be changed'
    USING ERRCODE = 'restrict_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER keep_published_version BEFORE UPDATE OR DELETE ON "question_versions"
  FOR EACH ROW WHEN (OLD.published_at IS NOT NULL)
  EXECUTE FUNCTION app_private.keep_published_version();--> statement-breakpoint

-- What everyone starts with: the subjects and the example curriculum of the specification.
INSERT INTO "subjects" (name) VALUES ('Toán'), ('Tiếng Anh'), ('Khoa học');--> statement-breakpoint
INSERT INTO "grades" (level, name)
SELECT level, 'Lớp ' || level FROM generate_series(1, 12) AS level;--> statement-breakpoint
INSERT INTO "curricula" (subject_id, grade_id, name)
SELECT subjects.id, grades.id, 'Chương trình mẫu'
FROM "subjects" CROSS JOIN "grades"
WHERE subjects.owner_id IS NULL AND grades.level = 5;--> statement-breakpoint
INSERT INTO "topics" (curriculum_id, name, position)
SELECT curricula.id, example.name, example.position
FROM (VALUES
  ('Toán', 'Số tự nhiên', 1), ('Toán', 'Phân số', 2), ('Toán', 'Hình học', 3), ('Toán', 'Đo lường', 4),
  ('Tiếng Anh', 'Từ vựng', 1), ('Tiếng Anh', 'Ngữ pháp', 2), ('Tiếng Anh', 'Đọc hiểu', 3),
  ('Tiếng Anh', 'Nghe hiểu', 4),
  ('Khoa học', 'Sinh học', 1), ('Khoa học', 'Vật lý', 2), ('Khoa học', 'Hóa học', 3),
  ('Khoa học', 'Khoa học Trái Đất', 4)
) AS example (subject, name, position)
JOIN "subjects" ON subjects.name = example.subject AND subjects.owner_id IS NULL
JOIN "curricula" ON curricula.subject_id = subjects.id AND curricula.owner_id IS NULL;--> statement-breakpoint

CREATE POLICY "curricula_select" ON "curricula" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("curricula"."owner_id" is null or "curricula"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "curricula_insert_own" ON "curricula" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("curricula"."owner_id" = (select auth.uid()) and "curricula"."subject_id" in (select id from subjects));--> statement-breakpoint
CREATE POLICY "curricula_update_own" ON "curricula" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("curricula"."owner_id" = (select auth.uid())) WITH CHECK ("curricula"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "curricula_delete_own" ON "curricula" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("curricula"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "grades_select" ON "grades" AS PERMISSIVE FOR SELECT TO "authenticated" USING (true);--> statement-breakpoint
CREATE POLICY "subjects_select" ON "subjects" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("subjects"."owner_id" is null or "subjects"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "subjects_insert_own" ON "subjects" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("subjects"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "subjects_update_own" ON "subjects" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("subjects"."owner_id" = (select auth.uid())) WITH CHECK ("subjects"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "subjects_delete_own" ON "subjects" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("subjects"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "subtopics_select" ON "subtopics" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("subtopics"."topic_id" in (select id from topics));--> statement-breakpoint
CREATE POLICY "subtopics_insert_own" ON "subtopics" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("subtopics"."topic_id" in (select id from topics where curriculum_id in (select id from curricula where owner_id = (select auth.uid()))));--> statement-breakpoint
CREATE POLICY "subtopics_update_own" ON "subtopics" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("subtopics"."topic_id" in (select id from topics where curriculum_id in (select id from curricula where owner_id = (select auth.uid())))) WITH CHECK ("subtopics"."topic_id" in (select id from topics where curriculum_id in (select id from curricula where owner_id = (select auth.uid()))));--> statement-breakpoint
CREATE POLICY "subtopics_delete_own" ON "subtopics" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("subtopics"."topic_id" in (select id from topics where curriculum_id in (select id from curricula where owner_id = (select auth.uid()))));--> statement-breakpoint
CREATE POLICY "topics_select" ON "topics" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("topics"."curriculum_id" in (select id from curricula));--> statement-breakpoint
CREATE POLICY "topics_insert_own" ON "topics" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("topics"."curriculum_id" in (select id from curricula where owner_id = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "topics_update_own" ON "topics" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("topics"."curriculum_id" in (select id from curricula where owner_id = (select auth.uid()))) WITH CHECK ("topics"."curriculum_id" in (select id from curricula where owner_id = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "topics_delete_own" ON "topics" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("topics"."curriculum_id" in (select id from curricula where owner_id = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "question_assets_select_own" ON "question_assets" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("question_assets"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "question_assets_insert_own" ON "question_assets" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("question_assets"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "question_tag_relations_own" ON "question_tag_relations" AS PERMISSIVE FOR ALL TO "authenticated" USING ("question_tag_relations"."owner_id" = (select auth.uid())) WITH CHECK ("question_tag_relations"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "question_tags_own" ON "question_tags" AS PERMISSIVE FOR ALL TO "authenticated" USING ("question_tags"."owner_id" = (select auth.uid())) WITH CHECK ("question_tags"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "question_versions_select_own" ON "question_versions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("question_versions"."question_id" in (select id from questions where created_by = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "question_versions_insert_own" ON "question_versions" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("question_versions"."published_at" is null and "question_versions"."question_id" in (select id from questions where created_by = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "question_versions_update_own" ON "question_versions" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("question_versions"."published_at" is null and "question_versions"."question_id" in (select id from questions where created_by = (select auth.uid()))) WITH CHECK ("question_versions"."question_id" in (select id from questions where created_by = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "question_versions_delete_own" ON "question_versions" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("question_versions"."published_at" is null and "question_versions"."question_id" in (select id from questions where created_by = (select auth.uid())));--> statement-breakpoint
CREATE POLICY "questions_select_own" ON "questions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("questions"."created_by" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "questions_insert_own" ON "questions" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("questions"."created_by" = (select auth.uid()) and "questions"."updated_by" = (select auth.uid()) and "questions"."subject_id" in (select id from subjects) and ("questions"."curriculum_id" is null or "questions"."curriculum_id" in (select id from curricula)));--> statement-breakpoint
CREATE POLICY "questions_update_own" ON "questions" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("questions"."created_by" = (select auth.uid())) WITH CHECK ("questions"."created_by" = (select auth.uid()) and "questions"."updated_by" = (select auth.uid()) and "questions"."subject_id" in (select id from subjects) and ("questions"."curriculum_id" is null or "questions"."curriculum_id" in (select id from curricula)));--> statement-breakpoint
CREATE POLICY "questions_delete_own" ON "questions" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("questions"."created_by" = (select auth.uid()) and "questions"."published_version" is null);
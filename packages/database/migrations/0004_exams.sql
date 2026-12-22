CREATE TYPE "public"."attempt_status" AS ENUM('in_progress', 'submitted');--> statement-breakpoint
CREATE TYPE "public"."exam_mode" AS ENUM('practice', 'timed', 'homework');--> statement-breakpoint
CREATE TYPE "public"."exam_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."grading_method" AS ENUM('automatic', 'teacher');--> statement-breakpoint
CREATE TYPE "public"."grading_outcome" AS ENUM('correct', 'partial', 'incorrect', 'unanswered', 'pending');--> statement-breakpoint
CREATE TYPE "public"."result_release" AS ENUM('immediate', 'manual');--> statement-breakpoint
CREATE TABLE "exam_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"attempt_question_id" uuid NOT NULL,
	"answer" jsonb,
	"marked_for_review" boolean NOT NULL,
	"sequence" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_answers_attempt_question_id_unique" UNIQUE("attempt_question_id"),
	CONSTRAINT "exam_answers_sequence_check" CHECK ("exam_answers"."sequence" > 0)
);
--> statement-breakpoint
ALTER TABLE "exam_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exam_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"due_at" timestamp with time zone,
	"max_attempts" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_assignments_id_exam_id_student_id_unique" UNIQUE("id","exam_id","student_id"),
	CONSTRAINT "exam_assignments_max_attempts_check" CHECK ("exam_assignments"."max_attempts" between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "exam_assignments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exam_attempt_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"question_version" integer NOT NULL,
	"position" smallint NOT NULL,
	"section_title" text,
	"max_score" numeric(8, 2) NOT NULL,
	"content" jsonb NOT NULL,
	"answer_key" jsonb NOT NULL,
	"content_image_ids" uuid[] NOT NULL,
	"answer_image_ids" uuid[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_attempt_questions_attempt_id_position_unique" UNIQUE("attempt_id","position"),
	CONSTRAINT "exam_attempt_questions_id_attempt_id_unique" UNIQUE("id","attempt_id")
);
--> statement-breakpoint
ALTER TABLE "exam_attempt_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exam_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" uuid NOT NULL,
	"assignment_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"number" smallint NOT NULL,
	"status" "attempt_status" DEFAULT 'in_progress' NOT NULL,
	"settings" jsonb NOT NULL,
	"max_score" numeric(8, 2) NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"deadline_at" timestamp with time zone,
	"submitted_at" timestamp with time zone,
	"results_released_at" timestamp with time zone,
	"release_on_submit" boolean NOT NULL,
	"save_window_started_at" timestamp with time zone NOT NULL,
	"save_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_attempts_assignment_id_number_unique" UNIQUE("assignment_id","number"),
	CONSTRAINT "exam_attempts_submitted_check" CHECK (("exam_attempts"."status" = 'submitted') = ("exam_attempts"."submitted_at" is not null) and ("exam_attempts"."results_released_at" is null or "exam_attempts"."status" = 'submitted'))
);
--> statement-breakpoint
ALTER TABLE "exam_attempts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exam_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" uuid NOT NULL,
	"section_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"points" numeric(8, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_questions_exam_id_question_id_unique" UNIQUE("exam_id","question_id"),
	CONSTRAINT "exam_questions_section_id_position_unique" UNIQUE("section_id","position"),
	CONSTRAINT "exam_questions_points_check" CHECK ("exam_questions"."points" > 0)
);
--> statement-breakpoint
ALTER TABLE "exam_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exam_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"score" numeric(8, 2),
	"max_score" numeric(8, 2) NOT NULL,
	"passed" boolean,
	"pending_count" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_results_attempt_id_unique" UNIQUE("attempt_id"),
	CONSTRAINT "exam_results_final_check" CHECK (("exam_results"."pending_count" = 0) = ("exam_results"."score" is not null))
);
--> statement-breakpoint
ALTER TABLE "exam_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exam_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"exam_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exam_sections_exam_id_position_unique" UNIQUE("exam_id","position"),
	CONSTRAINT "exam_sections_id_exam_id_owner_id_unique" UNIQUE("id","exam_id","owner_id"),
	CONSTRAINT "exam_sections_title_check" CHECK (char_length("exam_sections"."title") between 1 and 200 and "exam_sections"."title" = btrim("exam_sections"."title"))
);
--> statement-breakpoint
ALTER TABLE "exam_sections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "exams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_by" uuid NOT NULL,
	"status" "exam_status" DEFAULT 'draft' NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"subject_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"mode" "exam_mode" NOT NULL,
	"duration_minutes" smallint,
	"passing_percent" smallint,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"max_attempts" smallint,
	"shuffle_questions" boolean NOT NULL,
	"shuffle_options" boolean NOT NULL,
	"result_release" "result_release" NOT NULL,
	"allow_review" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exams_id_created_by_unique" UNIQUE("id","created_by"),
	CONSTRAINT "exams_title_check" CHECK (char_length("exams"."title") between 1 and 200 and "exams"."title" = btrim("exams"."title")),
	CONSTRAINT "exams_description_check" CHECK (char_length("exams"."description") between 1 and 5000 and "exams"."description" = btrim("exams"."description")),
	CONSTRAINT "exams_duration_check" CHECK ("exams"."duration_minutes" between 1 and 1440),
	CONSTRAINT "exams_passing_percent_check" CHECK ("exams"."passing_percent" between 1 and 100),
	CONSTRAINT "exams_max_attempts_check" CHECK ("exams"."max_attempts" between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "exams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "grading_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"attempt_id" uuid NOT NULL,
	"attempt_question_id" uuid NOT NULL,
	"part_id" text,
	"max_score" numeric(8, 2) NOT NULL,
	"score" numeric(8, 2),
	"outcome" "grading_outcome" NOT NULL,
	"method" "grading_method" NOT NULL,
	"grader_id" uuid,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grading_records_attempt_question_id_part_id_unique" UNIQUE NULLS NOT DISTINCT("attempt_question_id","part_id"),
	CONSTRAINT "grading_records_score_check" CHECK ("grading_records"."score" between 0 and "grading_records"."max_score"),
	CONSTRAINT "grading_records_pending_check" CHECK (("grading_records"."outcome" = 'pending') = ("grading_records"."score" is null)),
	CONSTRAINT "grading_records_comment_check" CHECK (char_length("grading_records"."comment") between 1 and 2000 and "grading_records"."comment" = btrim("grading_records"."comment"))
);
--> statement-breakpoint
ALTER TABLE "grading_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "student_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"student_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_sessions_session_id_unique" UNIQUE("session_id")
);
--> statement-breakpoint
ALTER TABLE "student_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "exam_answers" ADD CONSTRAINT "exam_answers_question_fk" FOREIGN KEY ("attempt_question_id","attempt_id") REFERENCES "public"."exam_attempt_questions"("id","attempt_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_assignments" ADD CONSTRAINT "exam_assignments_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_assignments" ADD CONSTRAINT "exam_assignments_exam_fk" FOREIGN KEY ("exam_id","created_by") REFERENCES "public"."exams"("id","created_by") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempt_questions" ADD CONSTRAINT "exam_attempt_questions_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_exam_id_exams_id_fk" FOREIGN KEY ("exam_id") REFERENCES "public"."exams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_attempts" ADD CONSTRAINT "exam_attempts_assignment_fk" FOREIGN KEY ("assignment_id","exam_id","student_id") REFERENCES "public"."exam_assignments"("id","exam_id","student_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_section_fk" FOREIGN KEY ("section_id","exam_id","owner_id") REFERENCES "public"."exam_sections"("id","exam_id","owner_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_questions" ADD CONSTRAINT "exam_questions_question_fk" FOREIGN KEY ("question_id","owner_id") REFERENCES "public"."questions"("id","created_by") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_results" ADD CONSTRAINT "exam_results_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exam_sections" ADD CONSTRAINT "exam_sections_exam_fk" FOREIGN KEY ("exam_id","owner_id") REFERENCES "public"."exams"("id","created_by") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exams" ADD CONSTRAINT "exams_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_records" ADD CONSTRAINT "grading_records_grader_id_profiles_id_fk" FOREIGN KEY ("grader_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_records" ADD CONSTRAINT "grading_records_question_fk" FOREIGN KEY ("attempt_question_id","attempt_id") REFERENCES "public"."exam_attempt_questions"("id","attempt_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_sessions" ADD CONSTRAINT "student_sessions_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_sessions" ADD CONSTRAINT "student_sessions_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "exam_answers_attempt_id_index" ON "exam_answers" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "exam_assignments_exam_id_index" ON "exam_assignments" USING btree ("exam_id","created_by");--> statement-breakpoint
CREATE INDEX "exam_assignments_student_id_index" ON "exam_assignments" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "exam_attempt_questions_question_id_index" ON "exam_attempt_questions" USING btree ("question_id");--> statement-breakpoint
CREATE UNIQUE INDEX "exam_attempts_one_in_progress" ON "exam_attempts" USING btree ("assignment_id") WHERE "exam_attempts"."status" = 'in_progress';--> statement-breakpoint
CREATE INDEX "exam_attempts_exam_id_index" ON "exam_attempts" USING btree ("exam_id");--> statement-breakpoint
CREATE INDEX "exam_attempts_student_id_index" ON "exam_attempts" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "exam_questions_question_id_index" ON "exam_questions" USING btree ("question_id");--> statement-breakpoint
CREATE INDEX "exams_created_by_updated_at_index" ON "exams" USING btree ("created_by","updated_at");--> statement-breakpoint
CREATE INDEX "exams_subject_id_index" ON "exams" USING btree ("subject_id");--> statement-breakpoint
CREATE INDEX "exams_grade_id_index" ON "exams" USING btree ("grade_id");--> statement-breakpoint
CREATE INDEX "grading_records_attempt_id_index" ON "grading_records" USING btree ("attempt_id");--> statement-breakpoint
CREATE INDEX "grading_records_grader_id_index" ON "grading_records" USING btree ("grader_id");--> statement-breakpoint
CREATE INDEX "student_sessions_user_id_index" ON "student_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "student_sessions_student_id_index" ON "student_sessions" USING btree ("student_id");--> statement-breakpoint

-- Everything from here to the first policy is written by hand; Drizzle does not generate it.

-- Deleting an account reaches these rows in an order that nobody controls: a question before the
-- exam that uses it, for example. Checking at the end of the transaction makes the order irrelevant.
ALTER TABLE "exam_questions" ALTER CONSTRAINT "exam_questions_question_fk"
  DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "exam_attempts" ALTER CONSTRAINT "exam_attempts_assignment_fk"
  DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
ALTER TABLE "exams" ALTER CONSTRAINT "exams_subject_id_subjects_id_fk"
  DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint

-- Supabase gives every login an id, and keeps it when the token is refreshed.
CREATE FUNCTION app_private.current_session_id() RETURNS uuid
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT (auth.jwt() ->> 'session_id')::uuid;
$$;--> statement-breakpoint
CREATE FUNCTION app_private.in_student_mode() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT FROM public.student_sessions WHERE session_id = app_private.current_session_id());
$$;--> statement-breakpoint

-- Whether deleting an exam would take away someone's work. Counts students whom its author can no
-- longer see.
CREATE FUNCTION app_private.is_assigned(exam uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT FROM public.exam_assignments WHERE exam_id = exam);
$$;--> statement-breakpoint
CREATE FUNCTION app_private.graded_attempt_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT attempt.id
  FROM public.exam_attempts AS attempt
  JOIN public.exams AS exam ON exam.id = attempt.exam_id
  WHERE exam.created_by = (SELECT auth.uid())
    AND NOT (SELECT app_private.in_student_mode())
    AND (attempt.student_id IN (SELECT app_private.managed_student_ids())
      OR attempt.student_id IN (SELECT app_private.taught_student_ids()));
$$;--> statement-breakpoint
CREATE FUNCTION app_private.released_attempt_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM public.exam_attempts
  WHERE results_released_at IS NOT NULL
    AND student_id IN (SELECT app_private.managed_student_ids());
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION
  app_private.current_session_id(), app_private.in_student_mode(), app_private.is_assigned(uuid),
  app_private.graded_attempt_ids(), app_private.released_attempt_ids()
  TO authenticated;--> statement-breakpoint

-- Nobody can change or delete one: that would unlock the login.
GRANT SELECT, INSERT ON "student_sessions" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE, UPDATE (
  status, title, description, subject_id, grade_id, mode, duration_minutes, passing_percent,
  starts_at, ends_at, max_attempts, shuffle_questions, shuffle_options, result_release, allow_review
) ON "exams" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "exam_sections" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "exam_questions" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE, UPDATE (due_at, max_attempts) ON "exam_assignments" TO authenticated;--> statement-breakpoint
-- What a student did is only written by our server, which connects as the owner.
GRANT SELECT ON "exam_attempts" TO authenticated;--> statement-breakpoint
-- Every column but "answer_key".
GRANT SELECT (
  id, attempt_id, question_id, question_version, position, section_title, max_score, content,
  content_image_ids, answer_image_ids, created_at, updated_at
) ON "exam_attempt_questions" TO authenticated;--> statement-breakpoint
GRANT SELECT ON "exam_answers" TO authenticated;--> statement-breakpoint
GRANT SELECT ON "exam_results" TO authenticated;--> statement-breakpoint
GRANT SELECT ON "grading_records" TO authenticated;--> statement-breakpoint

CREATE TRIGGER set_updated_at BEFORE UPDATE ON "student_sessions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exams"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_sections"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_assignments"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_attempts"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_attempt_questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_answers"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "exam_results"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "grading_records"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT ON "student_sessions"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "exams"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "exam_assignments"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR DELETE OR UPDATE OF status, results_released_at ON "exam_attempts"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
-- Automatic grades are inserted. An update is a person giving or changing one.
CREATE TRIGGER write_audit_log AFTER UPDATE ON "grading_records"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint

CREATE FUNCTION app_private.keep_exam_snapshot() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'The questions of an attempt cannot be changed'
    USING ERRCODE = 'restrict_violation';
END;
$$;--> statement-breakpoint
CREATE TRIGGER keep_exam_snapshot BEFORE UPDATE ON "exam_attempt_questions"
  FOR EACH ROW EXECUTE FUNCTION app_private.keep_exam_snapshot();--> statement-breakpoint
-- The same for what an attempt was started with.
CREATE TRIGGER keep_exam_snapshot BEFORE UPDATE OF
  assignment_id, exam_id, student_id, number, settings, max_score, started_at, deadline_at
  ON "exam_attempts"
  FOR EACH ROW EXECUTE FUNCTION app_private.keep_exam_snapshot();--> statement-breakpoint

CREATE POLICY "question_assets_not_in_student_mode" ON "question_assets" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "question_versions_not_in_student_mode" ON "question_versions" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "questions_not_in_student_mode" ON "questions" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "exam_answers_select" ON "exam_answers" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("exam_answers"."attempt_id" in (select id from exam_attempts));--> statement-breakpoint
CREATE POLICY "exam_assignments_select" ON "exam_assignments" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("exam_assignments"."student_id" in (select app_private.managed_student_ids()) or ("exam_assignments"."created_by" = (select auth.uid()) and "exam_assignments"."student_id" in (select app_private.taught_student_ids())));--> statement-breakpoint
CREATE POLICY "exam_assignments_insert" ON "exam_assignments" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("exam_assignments"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode()) and ("exam_assignments"."student_id" in (select app_private.managed_student_ids()) or "exam_assignments"."student_id" in (select app_private.taught_student_ids())));--> statement-breakpoint
CREATE POLICY "exam_assignments_update" ON "exam_assignments" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("exam_assignments"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode())) WITH CHECK ("exam_assignments"."created_by" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "exam_assignments_delete" ON "exam_assignments" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("exam_assignments"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "exam_attempt_questions_select" ON "exam_attempt_questions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("exam_attempt_questions"."attempt_id" in (select id from exam_attempts));--> statement-breakpoint
CREATE POLICY "exam_attempts_select" ON "exam_attempts" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("exam_attempts"."student_id" in (select app_private.managed_student_ids()) or "exam_attempts"."id" in (select app_private.graded_attempt_ids()));--> statement-breakpoint
CREATE POLICY "exam_questions_own" ON "exam_questions" AS PERMISSIVE FOR ALL TO "authenticated" USING ("exam_questions"."owner_id" = (select auth.uid())) WITH CHECK ("exam_questions"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "exam_questions_not_in_student_mode" ON "exam_questions" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "exam_results_select" ON "exam_results" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("exam_results"."attempt_id" in (select app_private.graded_attempt_ids() union select app_private.released_attempt_ids()));--> statement-breakpoint
CREATE POLICY "exam_sections_own" ON "exam_sections" AS PERMISSIVE FOR ALL TO "authenticated" USING ("exam_sections"."owner_id" = (select auth.uid())) WITH CHECK ("exam_sections"."owner_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "exam_sections_not_in_student_mode" ON "exam_sections" AS RESTRICTIVE FOR ALL TO "authenticated" USING (not (select app_private.in_student_mode()));--> statement-breakpoint
CREATE POLICY "exams_select" ON "exams" AS PERMISSIVE FOR SELECT TO "authenticated" USING (("exams"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode())) or "exams"."id" in (select exam_id from exam_assignments where student_id in (select app_private.managed_student_ids())));--> statement-breakpoint
CREATE POLICY "exams_insert_own" ON "exams" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("exams"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode()) and "exams"."subject_id" in (select id from subjects));--> statement-breakpoint
CREATE POLICY "exams_update_own" ON "exams" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("exams"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode())) WITH CHECK ("exams"."created_by" = (select auth.uid()) and "exams"."subject_id" in (select id from subjects));--> statement-breakpoint
CREATE POLICY "exams_delete_own" ON "exams" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("exams"."created_by" = (select auth.uid()) and not (select app_private.in_student_mode()) and not (select app_private.is_assigned("exams"."id")));--> statement-breakpoint
CREATE POLICY "grading_records_select" ON "grading_records" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("grading_records"."attempt_id" in (select app_private.graded_attempt_ids() union select app_private.released_attempt_ids()));--> statement-breakpoint
CREATE POLICY "student_sessions_select_own" ON "student_sessions" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("student_sessions"."user_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "student_sessions_insert_own" ON "student_sessions" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("student_sessions"."user_id" = (select auth.uid()) and "student_sessions"."session_id" = (select app_private.current_session_id()) and "student_sessions"."student_id" in (select app_private.managed_student_ids()));
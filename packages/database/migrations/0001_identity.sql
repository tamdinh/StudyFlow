CREATE TYPE "public"."account_role" AS ENUM('parent', 'teacher', 'student');--> statement-breakpoint
CREATE TYPE "public"."family_role" AS ENUM('owner', 'parent');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"table_name" text NOT NULL,
	"record_id" uuid NOT NULL,
	"changed_columns" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "families" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "families_name_check" CHECK (char_length("families"."name") between 1 and 100 and "families"."name" = btrim("families"."name"))
);
--> statement-breakpoint
ALTER TABLE "families" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "family_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "family_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "family_members_family_id_user_id_unique" UNIQUE("family_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "family_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"roles" "account_role"[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_display_name_check" CHECK (char_length("profiles"."display_name") between 1 and 80 and "profiles"."display_name" = btrim("profiles"."display_name")),
	CONSTRAINT "profiles_roles_check" CHECK ("profiles"."roles" in ('{student}', '{parent}', '{teacher}', '{parent,teacher}'))
);
--> statement-breakpoint
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "student_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"family_id" uuid,
	"user_id" uuid,
	"display_name" text NOT NULL,
	"grade_level" smallint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_profiles_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "student_profiles_owner_check" CHECK ("student_profiles"."family_id" is not null or "student_profiles"."user_id" is not null),
	CONSTRAINT "student_profiles_display_name_check" CHECK (char_length("student_profiles"."display_name") between 1 and 80 and "student_profiles"."display_name" = btrim("student_profiles"."display_name")),
	CONSTRAINT "student_profiles_grade_level_check" CHECK ("student_profiles"."grade_level" between 1 and 12)
);
--> statement-breakpoint
ALTER TABLE "student_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "family_members" ADD CONSTRAINT "family_members_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_id_users_id_fk" FOREIGN KEY ("id") REFERENCES "auth"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_table_name_record_id_index" ON "audit_log" USING btree ("table_name","record_id");--> statement-breakpoint
CREATE INDEX "family_members_user_id_index" ON "family_members" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "family_members_one_owned_family" ON "family_members" USING btree ("user_id") WHERE "family_members"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "student_profiles_family_id_index" ON "student_profiles" USING btree ("family_id");--> statement-breakpoint

-- Everything from here to the first policy is written by hand; Drizzle does not generate it.

-- Policies call this. It runs as its owner, so that reading "family_members" does not trigger that
-- table's own policy, which calls this function again.
CREATE FUNCTION app_private.current_family_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT family_id FROM public.family_members WHERE user_id = (SELECT auth.uid());
$$;--> statement-breakpoint
GRANT USAGE ON SCHEMA app_private TO authenticated;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_private.current_family_ids() TO authenticated;--> statement-breakpoint

GRANT SELECT, UPDATE (display_name, roles) ON "profiles" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT ON "families" TO authenticated;--> statement-breakpoint
GRANT SELECT ON "family_members" TO authenticated;--> statement-breakpoint
-- "user_id" and "family_id" cannot be updated, so nobody can link a profile to a login or move it to
-- another family. The insert policy covers both columns for new rows.
GRANT SELECT, INSERT, UPDATE (display_name, grade_level), DELETE ON "student_profiles" TO authenticated;--> statement-breakpoint

CREATE TRIGGER set_updated_at BEFORE UPDATE ON "profiles"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "families"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "family_members"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "student_profiles"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint

CREATE FUNCTION app_private.write_audit_log() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  changed jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_agg(field.key ORDER BY field.key) INTO changed
    FROM jsonb_each(to_jsonb(NEW)) AS field
    WHERE field.key <> 'updated_at' AND field.value IS DISTINCT FROM to_jsonb(OLD) -> field.key;
    IF changed IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO public.audit_log (actor_id, action, table_name, record_id, changed_columns)
  VALUES (auth.uid(), lower(TG_OP), TG_TABLE_NAME, COALESCE(NEW.id, OLD.id), changed);
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "profiles"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "families"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "family_members"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "student_profiles"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint

-- The metadata comes from the registration form, or from anyone who calls the Auth API, so nothing
-- in it is trusted. A bad value gets a safe default: an error here would block the registration.
CREATE FUNCTION app_private.create_profile(user_id uuid, email text, metadata jsonb) RETURNS void
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  account_role public.account_role :=
    CASE metadata ->> 'account_role'
      WHEN 'student' THEN 'student'
      WHEN 'teacher' THEN 'teacher'
      ELSE 'parent'
    END;
  clean_name text := btrim(left(btrim(regexp_replace(
    COALESCE(metadata ->> 'display_name', ''), '\s+', ' ', 'g')), 80));
BEGIN
  IF clean_name = '' THEN
    clean_name := COALESCE(NULLIF(btrim(left(split_part(email, '@', 1), 80)), ''), 'StudyFlow');
  END IF;
  INSERT INTO public.profiles (id, display_name, roles)
  VALUES (user_id, clean_name, ARRAY[account_role]);
  IF account_role = 'student' THEN
    INSERT INTO public.student_profiles (user_id, display_name) VALUES (user_id, clean_name);
  END IF;
END;
$$;--> statement-breakpoint
CREATE FUNCTION app_private.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM app_private.create_profile(NEW.id, NEW.email, NEW.raw_user_meta_data);
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER create_profile AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION app_private.handle_new_user();--> statement-breakpoint
-- Users who registered before this migration.
SELECT app_private.create_profile(id, email, raw_user_meta_data) FROM auth.users;--> statement-breakpoint

-- Whoever creates a family owns it. Nothing else lets a user add themselves to a family.
CREATE FUNCTION app_private.add_family_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    INSERT INTO public.family_members (family_id, user_id, role)
    VALUES (NEW.id, auth.uid(), 'owner');
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER add_family_owner AFTER INSERT ON "families"
  FOR EACH ROW EXECUTE FUNCTION app_private.add_family_owner();--> statement-breakpoint

-- Deleting an account removes the data that nobody else is responsible for, and only that:
-- a student profile without a family, and a family without adults, with the children it manages.
-- A student who has a login keeps their profile when their family is deleted.
CREATE FUNCTION app_private.delete_own_student_profile() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.student_profiles WHERE user_id = OLD.id AND family_id IS NULL;
  RETURN OLD;
END;
$$;--> statement-breakpoint
CREATE TRIGGER delete_own_student_profile BEFORE DELETE ON "profiles"
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_own_student_profile();--> statement-breakpoint
CREATE FUNCTION app_private.delete_empty_family() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.families
  WHERE id = OLD.family_id
    AND NOT EXISTS (SELECT FROM public.family_members WHERE family_id = OLD.family_id);
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER delete_empty_family AFTER DELETE ON "family_members"
  FOR EACH ROW EXECUTE FUNCTION app_private.delete_empty_family();--> statement-breakpoint
CREATE FUNCTION app_private.keep_students_with_login() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.student_profiles SET family_id = NULL
  WHERE family_id = OLD.id AND user_id IS NOT NULL;
  RETURN OLD;
END;
$$;--> statement-breakpoint
CREATE TRIGGER keep_students_with_login BEFORE DELETE ON "families"
  FOR EACH ROW EXECUTE FUNCTION app_private.keep_students_with_login();--> statement-breakpoint

CREATE POLICY "families_select_member" ON "families" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("families"."id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "families_insert" ON "families" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((select auth.uid()) is not null);--> statement-breakpoint
CREATE POLICY "family_members_select_member" ON "family_members" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("family_members"."family_id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "profiles_select_own" ON "profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("profiles"."id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "profiles_update_own" ON "profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("profiles"."id" = (select auth.uid())) WITH CHECK ("profiles"."id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "student_profiles_select" ON "student_profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("student_profiles"."user_id" = (select auth.uid()) or "student_profiles"."family_id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "student_profiles_insert_family" ON "student_profiles" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("student_profiles"."user_id" is null and "student_profiles"."family_id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "student_profiles_update" ON "student_profiles" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ("student_profiles"."user_id" = (select auth.uid()) or "student_profiles"."family_id" in (select app_private.current_family_ids())) WITH CHECK ("student_profiles"."user_id" = (select auth.uid()) or "student_profiles"."family_id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "student_profiles_delete_family" ON "student_profiles" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("student_profiles"."user_id" is null and "student_profiles"."family_id" in (select app_private.current_family_ids()));
CREATE TYPE "public"."invitation_kind" AS ENUM('family_parent', 'family_student', 'teacher');--> statement-breakpoint
CREATE TABLE "group_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_members_group_id_student_id_unique" UNIQUE("group_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "group_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "invitation_kind" NOT NULL,
	"created_by" uuid NOT NULL,
	"family_id" uuid,
	"group_id" uuid,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitations_target_check" CHECK (case when "invitations"."kind" = 'teacher' then "invitations"."family_id" is null else "invitations"."family_id" is not null and "invitations"."group_id" is null end)
);
--> statement-breakpoint
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "learning_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learning_groups_id_teacher_id_unique" UNIQUE("id","teacher_id"),
	CONSTRAINT "learning_groups_name_check" CHECK (char_length("learning_groups"."name") between 1 and 80 and "learning_groups"."name" = btrim("learning_groups"."name"))
);
--> statement-breakpoint
ALTER TABLE "learning_groups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "teacher_student_relationships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"student_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_student_relationships_teacher_id_student_id_unique" UNIQUE("teacher_id","student_id")
);
--> statement-breakpoint
ALTER TABLE "teacher_student_relationships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_group_fk" FOREIGN KEY ("group_id","teacher_id") REFERENCES "public"."learning_groups"("id","teacher_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_relationship_fk" FOREIGN KEY ("teacher_id","student_id") REFERENCES "public"."teacher_student_relationships"("teacher_id","student_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_family_id_families_id_fk" FOREIGN KEY ("family_id") REFERENCES "public"."families"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_group_fk" FOREIGN KEY ("group_id","created_by") REFERENCES "public"."learning_groups"("id","teacher_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_groups" ADD CONSTRAINT "learning_groups_teacher_id_profiles_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_student_relationships" ADD CONSTRAINT "teacher_student_relationships_teacher_id_profiles_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_student_relationships" ADD CONSTRAINT "teacher_student_relationships_student_id_student_profiles_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."student_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_members_teacher_id_student_id_index" ON "group_members" USING btree ("teacher_id","student_id");--> statement-breakpoint
CREATE INDEX "invitations_created_by_index" ON "invitations" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "invitations_family_id_index" ON "invitations" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "invitations_group_id_index" ON "invitations" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "learning_groups_teacher_id_index" ON "learning_groups" USING btree ("teacher_id");--> statement-breakpoint
CREATE INDEX "teacher_student_relationships_student_id_index" ON "teacher_student_relationships" USING btree ("student_id");--> statement-breakpoint

-- Everything from here to the first policy is written by hand; Drizzle does not generate it.

-- Policies call these. They run as their owner, so that reading one table does not depend on the
-- policies of another.
CREATE FUNCTION app_private.managed_student_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT id FROM public.student_profiles
  WHERE user_id = (SELECT auth.uid())
    OR family_id IN (SELECT app_private.current_family_ids());
$$;--> statement-breakpoint
CREATE FUNCTION app_private.taught_student_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT student_id FROM public.teacher_student_relationships
  WHERE teacher_id = (SELECT auth.uid());
$$;--> statement-breakpoint
CREATE FUNCTION app_private.own_student_family_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT family_id FROM public.student_profiles WHERE user_id = (SELECT auth.uid());
$$;--> statement-breakpoint
CREATE FUNCTION app_private.owned_family_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT family_id FROM public.family_members
  WHERE user_id = (SELECT auth.uid()) AND role = 'owner';
$$;--> statement-breakpoint
CREATE FUNCTION app_private.visible_profile_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid()
  UNION
  SELECT user_id FROM public.family_members
  WHERE family_id IN (SELECT app_private.current_family_ids())
  UNION
  SELECT teacher_id FROM public.teacher_student_relationships
  WHERE student_id IN (SELECT app_private.managed_student_ids());
$$;--> statement-breakpoint

-- What an invitation offers, for the person who holds its link. No row when it cannot be used.
CREATE FUNCTION app_private.find_invitation(hash text)
RETURNS TABLE (kind public.invitation_kind, inviter_name text, target_name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT invitation.kind, inviter.display_name, COALESCE(family.name, learning_group.name)
  FROM public.invitations AS invitation
  JOIN public.profiles AS inviter ON inviter.id = invitation.created_by
  LEFT JOIN public.families AS family ON family.id = invitation.family_id
  LEFT JOIN public.learning_groups AS learning_group ON learning_group.id = invitation.group_id
  WHERE invitation.token_hash = hash
    AND invitation.expires_at > now()
    -- Someone who has left a family can no longer let others in.
    AND (invitation.family_id IS NULL OR EXISTS (
      SELECT FROM public.family_members AS member
      WHERE member.family_id = invitation.family_id AND member.user_id = invitation.created_by));
$$;--> statement-breakpoint

-- The only way to join a family or to link a teacher. Returns what happened:
--   accepted, already (nothing to do), invalid (unknown, used or expired link),
--   wrong_account (this kind of account cannot accept it), has_family (the student is in another one)
CREATE FUNCTION app_private.accept_invitation(hash text, for_student uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  me uuid := auth.uid();
  is_student boolean;
  current_family uuid;
  invitation public.invitations;
BEGIN
  -- The lock makes a second use of the same link wait, and then find that it is gone.
  SELECT * INTO invitation FROM public.invitations WHERE token_hash = hash FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT FROM app_private.find_invitation(hash)) THEN
    RETURN 'invalid';
  END IF;
  SELECT 'student' = ANY (roles) INTO is_student FROM public.profiles WHERE id = me;
  IF NOT FOUND THEN
    RETURN 'wrong_account';
  END IF;

  IF invitation.kind = 'teacher' THEN
    IF for_student IS NULL OR for_student NOT IN (SELECT app_private.managed_student_ids()) THEN
      RETURN 'wrong_account';
    END IF;
    INSERT INTO public.teacher_student_relationships (teacher_id, student_id)
    VALUES (invitation.created_by, for_student) ON CONFLICT DO NOTHING;
    IF invitation.group_id IS NOT NULL THEN
      INSERT INTO public.group_members (group_id, teacher_id, student_id)
      VALUES (invitation.group_id, invitation.created_by, for_student) ON CONFLICT DO NOTHING;
    END IF;
    RETURN 'accepted';
  END IF;

  IF invitation.kind = 'family_parent' THEN
    IF is_student THEN
      RETURN 'wrong_account';
    END IF;
    INSERT INTO public.family_members (family_id, user_id, role)
    VALUES (invitation.family_id, me, 'parent') ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      RETURN 'already';
    END IF;
    UPDATE public.profiles SET roles = '{parent,teacher}' WHERE id = me AND roles = '{teacher}';
  ELSE
    SELECT family_id INTO current_family FROM public.student_profiles WHERE user_id = me FOR UPDATE;
    IF NOT FOUND THEN
      RETURN 'wrong_account';
    ELSIF current_family = invitation.family_id THEN
      RETURN 'already';
    ELSIF current_family IS NOT NULL THEN
      RETURN 'has_family';
    END IF;
    UPDATE public.student_profiles SET family_id = invitation.family_id WHERE user_id = me;
  END IF;
  DELETE FROM public.invitations WHERE id = invitation.id;
  RETURN 'accepted';
END;
$$;--> statement-breakpoint

-- Takes a student who has a login out of their family: they can do it, and so can its adults.
CREATE FUNCTION app_private.remove_student_from_family(student uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.student_profiles SET family_id = NULL
  WHERE id = student AND user_id IS NOT NULL AND family_id IS NOT NULL
    AND id IN (SELECT app_private.managed_student_ids());
  RETURN FOUND;
END;
$$;--> statement-breakpoint

CREATE FUNCTION app_private.delete_own_account() RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM auth.users WHERE id = auth.uid();
$$;--> statement-breakpoint

-- As before, and when the owner of a family is gone, its longest-standing adult becomes the owner.
CREATE OR REPLACE FUNCTION app_private.delete_empty_family() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.families
  WHERE id = OLD.family_id
    AND NOT EXISTS (SELECT FROM public.family_members WHERE family_id = OLD.family_id);
  IF OLD.role = 'owner' THEN
    UPDATE public.family_members SET role = 'owner'
    WHERE id = (
      SELECT member.id FROM public.family_members AS member
      WHERE member.family_id = OLD.family_id
        -- A user owns at most one family.
        AND NOT EXISTS (
          SELECT FROM public.family_members AS other
          WHERE other.user_id = member.user_id AND other.role = 'owner')
      ORDER BY member.created_at, member.id LIMIT 1);
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint

GRANT EXECUTE ON FUNCTION
  app_private.managed_student_ids(), app_private.taught_student_ids(),
  app_private.own_student_family_id(), app_private.owned_family_id(),
  app_private.visible_profile_ids(), app_private.find_invitation(text),
  app_private.accept_invitation(text, uuid), app_private.remove_student_from_family(uuid),
  app_private.delete_own_account()
  TO authenticated;--> statement-breakpoint

GRANT DELETE ON "family_members" TO authenticated;--> statement-breakpoint
GRANT SELECT, DELETE ON "teacher_student_relationships" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name), DELETE ON "learning_groups" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "group_members" TO authenticated;--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "invitations" TO authenticated;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "teacher_student_relationships"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "teacher_student_relationships"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "learning_groups"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "learning_groups"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "group_members"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "group_members"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "invitations"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER INSERT OR UPDATE OR DELETE ON "invitations"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint

DROP POLICY "profiles_select_own" ON "profiles" CASCADE;--> statement-breakpoint
CREATE POLICY "family_members_delete" ON "family_members" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("family_members"."role" = 'parent' and ("family_members"."user_id" = (select auth.uid()) or "family_members"."family_id" = (select app_private.owned_family_id())));--> statement-breakpoint
CREATE POLICY "profiles_select_visible" ON "profiles" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("profiles"."id" in (select app_private.visible_profile_ids()));--> statement-breakpoint
CREATE POLICY "group_members_teacher" ON "group_members" AS PERMISSIVE FOR ALL TO "authenticated" USING ("group_members"."teacher_id" = (select auth.uid())) WITH CHECK ("group_members"."teacher_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "invitations_select" ON "invitations" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("invitations"."created_by" = (select auth.uid()) or "invitations"."family_id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "invitations_insert" ON "invitations" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ("invitations"."created_by" = (select auth.uid()) and ("invitations"."family_id" is null or "invitations"."family_id" in (select app_private.current_family_ids())));--> statement-breakpoint
CREATE POLICY "invitations_delete" ON "invitations" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("invitations"."created_by" = (select auth.uid()) or "invitations"."family_id" in (select app_private.current_family_ids()));--> statement-breakpoint
CREATE POLICY "learning_groups_teacher" ON "learning_groups" AS PERMISSIVE FOR ALL TO "authenticated" USING ("learning_groups"."teacher_id" = (select auth.uid())) WITH CHECK ("learning_groups"."teacher_id" = (select auth.uid()));--> statement-breakpoint
CREATE POLICY "teacher_student_relationships_select" ON "teacher_student_relationships" AS PERMISSIVE FOR SELECT TO "authenticated" USING ("teacher_student_relationships"."teacher_id" = (select auth.uid()) or "teacher_student_relationships"."student_id" in (select app_private.managed_student_ids()));--> statement-breakpoint
CREATE POLICY "teacher_student_relationships_delete" ON "teacher_student_relationships" AS PERMISSIVE FOR DELETE TO "authenticated" USING ("teacher_student_relationships"."teacher_id" = (select auth.uid()) or "teacher_student_relationships"."student_id" in (select app_private.managed_student_ids()));--> statement-breakpoint
ALTER POLICY "families_select_member" ON "families" TO authenticated USING ("families"."id" in (select app_private.current_family_ids()) or "families"."id" = (select app_private.own_student_family_id()));--> statement-breakpoint
ALTER POLICY "student_profiles_select" ON "student_profiles" TO authenticated USING ("student_profiles"."user_id" = (select auth.uid()) or "student_profiles"."family_id" in (select app_private.current_family_ids()) or "student_profiles"."id" in (select app_private.taught_student_ids()));
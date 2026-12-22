-- The platform is for families only. Teachers' links to students, groups and open invitations stay
-- stored, but no longer give anyone access. Restoring the two functions from the migrations before
-- this one would bring the access back.

-- Policies and graded_attempt_ids() ask this function which students a teacher may see: none.
CREATE OR REPLACE FUNCTION app_private.taught_student_ids() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT NULL::uuid WHERE false;
$$;--> statement-breakpoint

-- As before, but a teacher's link is unknown. accept_invitation() asks this function first.
CREATE OR REPLACE FUNCTION app_private.find_invitation(hash text)
RETURNS TABLE (kind public.invitation_kind, inviter_name text, target_name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT invitation.kind, inviter.display_name, family.name
  FROM public.invitations AS invitation
  JOIN public.profiles AS inviter ON inviter.id = invitation.created_by
  JOIN public.families AS family ON family.id = invitation.family_id
  WHERE invitation.token_hash = hash
    AND invitation.kind <> 'teacher'
    AND invitation.expires_at > now()
    -- Someone who has left a family can no longer let others in.
    AND EXISTS (
      SELECT FROM public.family_members AS member
      WHERE member.family_id = invitation.family_id AND member.user_id = invitation.created_by);
$$;

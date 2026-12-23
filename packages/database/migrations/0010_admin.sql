CREATE TABLE "app_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"singleton" boolean DEFAULT true NOT NULL,
	"registration_open" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_settings_singleton_unique" UNIQUE("singleton"),
	CONSTRAINT "app_settings_singleton_check" CHECK ("app_settings"."singleton")
);
--> statement-breakpoint
ALTER TABLE "app_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

-- Everything from here on is written by hand; Drizzle does not generate it.

INSERT INTO "app_settings" DEFAULT VALUES;--> statement-breakpoint
CREATE TRIGGER set_updated_at BEFORE UPDATE ON "app_settings"
  FOR EACH ROW EXECUTE FUNCTION app_private.set_updated_at();--> statement-breakpoint
CREATE TRIGGER write_audit_log AFTER UPDATE ON "app_settings"
  FOR EACH ROW EXECUTE FUNCTION app_private.write_audit_log();--> statement-breakpoint

-- The browser registers with Supabase Auth directly, so only the database can close registration.
CREATE FUNCTION app_private.refuse_closed_registration() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT COALESCE((SELECT registration_open FROM public.app_settings), true) THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER refuse_closed_registration BEFORE INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION app_private.refuse_closed_registration();--> statement-breakpoint

-- A locked account is one that Supabase Auth has banned: it cannot log in or renew a token. A token
-- from before stays valid for up to an hour, so the database shows such a login nothing.
CREATE FUNCTION app_private.is_locked() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT FROM auth.users WHERE id = (SELECT auth.uid()) AND banned_until > now()
  );
$$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_private.is_locked() TO authenticated;--> statement-breakpoint

-- One restrictive policy on every table. A table added later needs its own; a test checks that.
DO $$
DECLARE
  name text;
BEGIN
  FOR name IN SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT app_private.is_locked()))',
      name || '_not_locked', name);
  END LOOP;
END;
$$;

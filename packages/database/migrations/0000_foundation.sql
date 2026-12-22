-- Deny by default.
-- Supabase normally grants the API roles full access to every new object in "public", so a table
-- without Row Level Security is readable by anyone who has the publishable key. After this, each
-- migration has to grant exactly the access it means to give.
-- Default privileges belong to the role that sets them: create objects only through migrations.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;--> statement-breakpoint
-- PostgreSQL itself lets everyone execute new functions. That default can only be revoked globally.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;--> statement-breakpoint

-- Holds internal functions. It is not one of the schemas that Supabase exposes through its API.
CREATE SCHEMA app_private;--> statement-breakpoint
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;--> statement-breakpoint

CREATE FUNCTION app_private.set_updated_at() RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

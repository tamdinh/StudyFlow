import { httpUrlSchema, parseEnv, supabasePublishableKeySchema } from "@studyflow/validation/env";
import { z } from "zod";

/** Variables that are compiled into the browser bundle. Nothing here may be secret. */
export const publicEnv = parseEnv(
  z.object({
    NEXT_PUBLIC_SUPABASE_URL: httpUrlSchema,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabasePublishableKeySchema,
  }),
  {
    // Next.js inlines these only where they are written out in full.
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  },
);

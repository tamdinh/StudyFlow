import { z } from "zod";

/**
 * The claims of a signed-in Supabase user that authorization relies on. Other claims are kept,
 * so that policies can read them. The input must come from an already verified token.
 */
export const userClaimsSchema = z.looseObject({
  sub: z.uuid(),
  role: z.literal("authenticated"),
});

export type UserClaims = z.infer<typeof userClaimsSchema>;

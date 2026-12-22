import { z } from "zod";

/** Response body of `GET /api/v1/health`. */
export const healthResponseSchema = z.object({
  status: z.enum(["ok", "unavailable"]),
  checks: z.object({
    database: z.enum(["ok", "unavailable"]),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

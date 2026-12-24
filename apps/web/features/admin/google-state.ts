import { z } from "zod";

/** Holds what a consent was asked with, until Google sends the administrator back. */
export const GOOGLE_STATE_COOKIE = "google-drive-consent";

export const googleStateSchema = z.object({ state: z.string().min(1), redirectUri: z.url() });

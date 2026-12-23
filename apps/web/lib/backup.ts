import { z } from "zod";
import { getMessages } from "@/lib/i18n";

const text = getMessages().admin.backup;

export const backupFrequencies = ["off", "daily", "weekly"] as const;
export type BackupFrequency = (typeof backupFrequencies)[number];

/** The shortest password that may protect the backups, which hold everything about the children. */
export const MIN_BACKUP_PASSWORD = 12;

/** What it takes to reach the destination. An empty secret key keeps the stored one. */
export const backupDestinationSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .max(500, text.badAddress)
    .transform((value) => value.replace(/\/+$/, ""))
    .pipe(z.url({ protocol: /^https?$/, error: text.badAddress })),
  region: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]{1,50}$/, text.badRegion),
  bucket: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,255}$/, text.badBucket),
  folder: z
    .string()
    .trim()
    .transform((value) => value.replace(/^\/+|\/+$/g, ""))
    // Each part starts with something other than a dot, so that none is "." or "..".
    .pipe(
      z
        .string()
        .regex(/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/, text.badFolder)
        .max(200, text.badFolder),
    ),
  accessKeyId: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{1,200}$/, text.badKeyText),
  secretKey: z
    .string()
    .trim()
    .regex(/^[\x21-\x7e]{0,500}$/, text.badKeyText),
});
export type BackupDestinationInput = z.infer<typeof backupDestinationSchema>;

export const backupSettingsSchema = backupDestinationSchema.extend({
  /** Empty keeps the stored one. */
  password: z
    .string()
    .max(200, text.badPassword)
    .refine(
      (value) => value === "" || (value.length >= MIN_BACKUP_PASSWORD && !/[\r\n]/.test(value)),
      text.badPassword,
    ),
  frequency: z.enum(backupFrequencies),
  hour: z.number().int().min(0).max(23),
  keep: z.number(text.badKeep).int(text.badKeep).min(1, text.badKeep).max(90, text.badKeep),
});
export type BackupSettingsInput = z.infer<typeof backupSettingsSchema>;

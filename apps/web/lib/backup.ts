import { z } from "zod";
import { getMessages } from "@/lib/i18n";

const text = getMessages().admin.backup;

export const backupFrequencies = ["off", "daily", "weekly"] as const;
export type BackupFrequency = (typeof backupFrequencies)[number];

export const backupDestinations = ["s3", "google_drive"] as const;
export type BackupDestinationKind = (typeof backupDestinations)[number];

/** Where Google sends the administrator back to. The OAuth client has to list it. */
export const GOOGLE_CALLBACK_PATH = "/admin/backup/google";

/** The shortest password that may protect the backups, which hold everything about the children. */
export const MIN_BACKUP_PASSWORD = 12;

const printable = (pattern: RegExp) => z.string().trim().regex(pattern, text.badKeyText);

const withoutSlashesAround = z
  .string()
  .trim()
  .transform((value) => value.replace(/^\/+|\/+$/g, ""));

/** What it takes to reach S3 storage. An empty secret key keeps the stored one. */
export const s3DestinationSchema = z.object({
  folder: withoutSlashesAround
    // Each part starts with something other than a dot, so that none is "." or "..".
    .pipe(
      z
        .string()
        .regex(/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/, text.badFolder)
        .max(200, text.badFolder),
    ),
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
  accessKeyId: printable(/^[\x21-\x7e]{1,200}$/),
  secretKey: printable(/^[\x21-\x7e]{0,500}$/),
});
export type S3DestinationInput = z.infer<typeof s3DestinationSchema>;

const common = z.object({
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

export const backupSettingsSchema = z.discriminatedUnion("destination", [
  common.extend(s3DestinationSchema.shape).extend({ destination: z.literal("s3") }),
  common.extend({
    destination: z.literal("google_drive"),
    // One folder at the top of the Drive.
    folder: withoutSlashesAround.pipe(z.string().regex(/^[^/\\]{1,200}$/, text.badDriveFolder)),
    clientId: printable(/^[\x21-\x7e]{1,200}$/),
    /** Empty keeps the stored one. */
    clientSecret: printable(/^[\x21-\x7e]{0,200}$/),
  }),
]);
export type BackupSettingsInput = z.infer<typeof backupSettingsSchema>;

// Every table must be exported from here: drizzle-kit reads this file to generate migrations.
export { primaryId, timestamps } from "./columns.ts";
export * from "./curriculum.ts";
export * from "./identity.ts";
export * from "./questions.ts";

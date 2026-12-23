// Every table must be exported from here: drizzle-kit reads this file to generate migrations.
export * from "./admin.ts";
export * from "./curriculum.ts";
export * from "./exams.ts";
export * from "./identity.ts";
export * from "./imports.ts";
export * from "./questions.ts";
export * from "./student-mode.ts";
export { primaryId, timestamps } from "./columns.ts";

import "server-only";
import { randomUUID } from "node:crypto";
import { withOwnerRights, withUserContext, type Database } from "@studyflow/database";
import {
  documentImports,
  importAnswerSuggestions,
  subjects,
  type SuggestedAnswer,
} from "@studyflow/database/schema";
import type { UserClaims } from "@studyflow/validation/user-claims";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { askedOf, canSuggest, mainSubject, wordingOf } from "@/lib/answer-suggestions";
import {
  MAX_ASKED_QUESTIONS,
  MAX_SUGGESTION_RUNS_PER_DAY,
  type ImportStatus,
  type SuggestionError,
} from "@/lib/import-schemas";
import { isWithinDailyLimit } from ".";
import { loadSheetRows, type SheetRow } from "./answers";

/*
 * Answers that a language model suggests. Nothing here changes a question: the owner takes a
 * suggestion over on the answer sheet and saves it, as if it had been typed.
 */

export type Suggestions = {
  /** The newest time the model was asked. */
  run: {
    status: ImportStatus;
    errorCode: string | null;
    createdAt: Date;
    subjectId: string | null;
  } | null;
  /** By the key of the line of the sheet. */
  byKey: Record<string, SuggestedAnswer>;
};

/** Empty when there is no such import, or when it is someone else's. */
export function getSuggestions(
  db: Database,
  claims: UserClaims,
  importId: string,
  rows: SheetRow[],
): Promise<Suggestions> {
  return withUserContext(db, claims, async (tx) => {
    const runs = await tx
      .select({
        status: importAnswerSuggestions.status,
        errorCode: importAnswerSuggestions.errorCode,
        createdAt: importAnswerSuggestions.createdAt,
        subjectId: importAnswerSuggestions.subjectId,
        questions: importAnswerSuggestions.questions,
        suggestions: importAnswerSuggestions.suggestions,
      })
      .from(importAnswerSuggestions)
      .where(eq(importAnswerSuggestions.importId, importId))
      .orderBy(desc(importAnswerSuggestions.createdAt))
      .limit(MAX_SUGGESTION_RUNS_PER_DAY);
    const wording = new Map(rows.map((row) => [row.key, wordingOf(askedOf(row))]));
    const byKey: Suggestions["byKey"] = {};
    // The newest first: an older one stays where a later one said nothing.
    for (const { questions, suggestions } of runs) {
      const asked = new Map(questions.map((question) => [question.key, wordingOf(question)]));
      for (const suggestion of suggestions ?? []) {
        const { key } = suggestion;
        // Not for a question that has been worded differently since.
        if (!byKey[key] && asked.get(key) && asked.get(key) === wording.get(key)) {
          byKey[key] = suggestion;
        }
      }
    }
    const [newest] = runs;
    return {
      run: newest
        ? {
            status: newest.status,
            errorCode: newest.errorCode,
            createdAt: newest.createdAt,
            subjectId: newest.subjectId,
          }
        : null,
      byKey,
    };
  });
}

/**
 * Queues the questions that have no answer yet, for the worker to ask a language model about. The
 * subject picks the model; without one, the questions' own does.
 */
export async function requestSuggestions(
  db: Database,
  claims: UserClaims,
  importId: string,
  subjectId?: string,
): Promise<{ id: string } | { error: SuggestionError }> {
  const found = await withUserContext(db, claims, async (tx) => {
    const [own] = await tx
      .select({ id: documentImports.id })
      .from(documentImports)
      .where(and(eq(documentImports.id, importId), eq(documentImports.status, "ready")));
    if (!own) return null;
    if (subjectId) {
      // Only a subject that the user can see.
      const [subject] = await tx
        .select({ id: subjects.id })
        .from(subjects)
        .where(eq(subjects.id, subjectId));
      if (!subject) return null;
    }
    return loadSheetRows(tx, importId);
  });
  if (!found) return { error: "notFound" };
  const questions = found.filter(canSuggest).slice(0, MAX_ASKED_QUESTIONS).map(askedOf);
  if (questions.length === 0) return { error: "nothing" };
  const id = randomUUID();
  // Users have no right to insert, because the worker sends what is here to a paid service.
  return withOwnerRights(db, claims, async (tx) => {
    // The same lock as for imports, so that parallel requests cannot pass a limit together.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${claims.sub}, 5))`);
    const busy = await tx
      .select({ id: importAnswerSuggestions.id })
      .from(importAnswerSuggestions)
      .where(
        and(
          eq(importAnswerSuggestions.importId, importId),
          inArray(importAnswerSuggestions.status, ["queued", "processing"]),
        ),
      );
    if (busy.length > 0) return { error: "busy" as const };
    const within = await isWithinDailyLimit(
      tx,
      claims,
      "import_answer_suggestions",
      MAX_SUGGESTION_RUNS_PER_DAY,
    );
    if (!within) return { error: "tooMany" as const };
    await tx.insert(importAnswerSuggestions).values({
      id,
      importId,
      ownerId: claims.sub,
      subjectId: subjectId ?? mainSubject(found),
      questions,
    });
    return { id };
  });
}

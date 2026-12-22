import { formatDateTime } from "@/lib/dates";
import { getMessages } from "@/lib/i18n";
import type { AttemptSummary, StudentAssignment } from "@/services/assignments";

const { assignments, exams, learn, results } = getMessages();

/** What a student should know before opening an assignment. */
export function assignmentFacts(assignment: StudentAssignment): string[] {
  const { subject, mode, startsAt, closesAt, durationMinutes, availability } = assignment;
  return [
    exams.modes[mode],
    subject,
    durationMinutes === null ? learn.noTimeLimit : learn.minutes(durationMinutes),
    availability === "notYet" && startsAt ? learn.opensAt(formatDateTime(startsAt)) : null,
    availability === "closed" && assignment.attempts.length === 0
      ? learn.missed
      : closesAt
        ? learn.closesAt(formatDateTime(closesAt))
        : learn.noDeadline,
  ].filter((fact) => fact !== null);
}

/** The state of an attempt in one line. */
export function describeAttempt(attempt: AttemptSummary): string {
  const { status, submittedAt, isReleased, result } = attempt;
  if (status === "in_progress" || !submittedAt) return learn.inProgress;
  return [
    result &&
      (result.score === null
        ? assignments.waitingShort
        : results.score(result.score, result.maxScore)),
    result && result.passed !== null && (result.passed ? results.passed : results.failed),
    learn.submittedAt(formatDateTime(submittedAt)),
    !isReleased && assignments.notReleased,
  ]
    .filter(Boolean)
    .join(" · ");
}

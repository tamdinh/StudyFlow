"use client";

import type { ExamProblem } from "@studyflow/exam-engine";
import Link from "@/components/link";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { usePendingAction } from "@/components/use-pending-action";
import type { ExamStatus, SaveExamResult } from "@/lib/exam-schemas";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import {
  archiveExamAction,
  deleteExamAction,
  publishExamAction,
  setExamOfficialAction,
} from "./actions";
import { ExamProblems } from "./exam-problems";

type ExamActionsProps = {
  examId: string;
  status: ExamStatus;
  isAssigned: boolean;
  isOfficial: boolean;
  /** Whether it can be marked as official: it was made of a document, or is marked already. */
  canBeOfficial: boolean;
};

/** What can be done with an exam in its present state. */
export function ExamActions({
  examId,
  status,
  isAssigned,
  isOfficial,
  canBeOfficial,
}: ExamActionsProps) {
  const { exams: text, form } = getMessages();
  const [error, setError] = useState<string>();
  const [problems, setProblems] = useState<ExamProblem[]>([]);
  const { pending, isRunning, start } = usePendingAction();

  const run = (name: string, action: () => Promise<ActionResult | SaveExamResult>) =>
    start(name, async () => {
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      const found = ("problems" in result && result.problems) || [];
      setProblems(found);
      setError(result.ok || found.length > 0 ? undefined : result.error);
    });

  const outline = buttonVariants({ variant: "outline", size: "sm" });
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert variant="error">{error}</Alert>}
      {problems.length > 0 && <ExamProblems problems={problems} />}
      <div className="flex flex-wrap gap-3">
        {status === "draft" && (
          <Button
            size="sm"
            disabled={pending}
            pending={isRunning("publish")}
            onClick={() => run("publish", () => publishExamAction(examId))}
          >
            {text.publish}
          </Button>
        )}
        {status === "archived" ? (
          <Button
            size="sm"
            disabled={pending}
            pending={isRunning("restore")}
            onClick={() => run("restore", () => archiveExamAction(examId, false))}
          >
            {text.restore}
          </Button>
        ) : (
          <Link href={`/exams/${examId}/edit`} className={outline}>
            {text.edit}
          </Link>
        )}
        <Link href={`/exams/${examId}/preview`} className={outline}>
          {text.preview}
        </Link>
        {status !== "archived" && canBeOfficial && (
          <ConfirmAction
            size="sm"
            variant="default"
            label={isOfficial ? text.official.unmark : text.official.mark}
            title={isOfficial ? text.official.unmarkTitle : text.official.markTitle}
            hint={isOfficial ? text.official.unmarkHint : text.official.markHint}
            action={setExamOfficialAction.bind(null, examId, !isOfficial)}
          />
        )}
        {status !== "archived" && (
          <ConfirmAction
            size="sm"
            label={text.archive}
            title={text.archiveTitle}
            hint={text.archiveHint}
            action={archiveExamAction.bind(null, examId, true)}
          />
        )}
        {!isAssigned && (
          <ConfirmAction
            size="sm"
            label={text.delete}
            title={text.deleteTitle}
            hint={text.deleteHint}
            action={deleteExamAction.bind(null, examId)}
            returnTo="/exams"
          />
        )}
      </div>
    </div>
  );
}

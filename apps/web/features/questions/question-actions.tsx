"use client";

import type { Problem } from "@studyflow/question-schema";
import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { usePendingAction } from "@/components/use-pending-action";
import type { ActionResult } from "@/lib/form-schemas";
import { getMessages } from "@/lib/i18n";
import type { QuestionStatus, SaveQuestionResult } from "@/lib/question-schemas";
import {
  changeStatusAction,
  deleteQuestionAction,
  discardDraftAction,
  duplicateQuestionAction,
  publishQuestionAction,
} from "./actions";
import { ProblemList } from "./problem-list";

type QuestionActionsProps = {
  questionId: string;
  status: QuestionStatus;
  wasPublished: boolean;
  /** The newest version is not published. */
  hasDraft: boolean;
};

/** What can be done with a question in its present state. */
export function QuestionActions({
  questionId,
  status,
  wasPublished,
  hasDraft,
}: QuestionActionsProps) {
  const { form, questions: text } = getMessages();
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [problems, setProblems] = useState<Problem[]>([]);
  const { pending, isRunning, start } = usePendingAction();

  const run = (
    name: string,
    action: () => Promise<ActionResult | SaveQuestionResult>,
    then?: (id: string) => void,
  ) =>
    start(name, async () => {
      setError(undefined);
      setProblems([]);
      const result = await action().catch(() => ({ ok: false, error: form.failed }) as const);
      if (!result.ok) {
        const found = ("problems" in result && result.problems) || [];
        setProblems(found);
        if (found.length === 0) setError(result.error);
      } else if (then && "id" in result) {
        then(result.id);
      }
    });

  const isArchived = status === "archived";
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert variant="error">{error}</Alert>}
      {problems.length > 0 && <ProblemList problems={problems} />}
      <div className="flex flex-wrap gap-3">
        {isArchived ? (
          <Button
            size="sm"
            disabled={pending}
            pending={isRunning("restore")}
            onClick={() => run("restore", () => changeStatusAction(questionId, "restore"))}
          >
            {text.restore}
          </Button>
        ) : (
          <>
            {hasDraft && (
              <Button
                size="sm"
                disabled={pending}
                pending={isRunning("publish")}
                onClick={() => run("publish", () => publishQuestionAction(questionId))}
              >
                {text.publish}
              </Button>
            )}
            <Link
              href={`/questions/${questionId}/edit`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {text.edit}
            </Link>
          </>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          pending={isRunning("duplicate")}
          onClick={() =>
            run(
              "duplicate",
              () => duplicateQuestionAction(questionId),
              (id) => router.push(`/questions/${id}/edit`),
            )
          }
        >
          {text.duplicate}
        </Button>
        {status === "draft" && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            pending={isRunning("requestReview")}
            onClick={() =>
              run("requestReview", () => changeStatusAction(questionId, "requestReview"))
            }
          >
            {text.requestReview}
          </Button>
        )}
        {status === "pending_review" && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            pending={isRunning("backToDraft")}
            onClick={() => run("backToDraft", () => changeStatusAction(questionId, "backToDraft"))}
          >
            {text.backToDraft}
          </Button>
        )}
        {wasPublished && hasDraft && !isArchived && (
          <ConfirmAction
            size="sm"
            label={text.discard}
            title={text.discardTitle}
            hint={text.discardHint}
            action={discardDraftAction.bind(null, questionId)}
          />
        )}
        {!isArchived && (
          <ConfirmAction
            size="sm"
            label={text.archive}
            title={text.archiveTitle}
            hint={text.archiveHint}
            action={changeStatusAction.bind(null, questionId, "archive")}
          />
        )}
        {!wasPublished && (
          <ConfirmAction
            size="sm"
            label={text.delete}
            title={text.deleteTitle}
            hint={text.deleteHint}
            action={deleteQuestionAction.bind(null, questionId)}
            returnTo="/questions"
          />
        )}
      </div>
    </div>
  );
}

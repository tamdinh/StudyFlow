"use client";

import type { ComponentProps } from "react";
import { QuestionForm } from "@/features/questions/question-form";
import { getMessages } from "@/lib/i18n";
import { approveFoundQuestionAction, saveFoundQuestionAction } from "./actions";

type FoundQuestionFormProps = { importId: string; foundId: string } & Omit<
  ComponentProps<typeof QuestionForm>,
  "questionId" | "destination"
>;

/** The question editor, for a question that is not in the question bank yet. */
export function FoundQuestionForm({ importId, foundId, ...props }: FoundQuestionFormProps) {
  const path = `/imports/${importId}#${foundId}`;
  return (
    <QuestionForm
      {...props}
      questionId={null}
      destination={{
        save: (draft) => saveFoundQuestionAction(foundId, draft),
        publish: () => approveFoundQuestionAction(foundId),
        publishLabel: getMessages().imports.saveAndApprove,
        pathAfter: () => path,
      }}
    />
  );
}

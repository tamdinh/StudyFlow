"use client";

import Link from "@/components/link";
import { useState } from "react";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { ExamView, type AnswerState, type ExamViewQuestion } from "./exam-view";

type ExamPreviewProps = { title: string; questions: ExamViewQuestion[]; closePath: string };

/** The exam page for its author. It can be tried out, and saves nothing. */
export function ExamPreview({ title, questions, closePath }: ExamPreviewProps) {
  const { attempt: text } = getMessages();
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  return (
    <ExamView
      title={title}
      questions={questions}
      answers={answers}
      onChange={(id, next) => setAnswers((current) => ({ ...current, [id]: next }))}
      notice={<Alert>{text.preview}</Alert>}
      finish={
        <Link href={closePath} className={buttonVariants({ variant: "outline" })}>
          {text.closePreview}
        </Link>
      }
    />
  );
}

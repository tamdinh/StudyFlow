import type {
  AnswerKey,
  QuestionContent,
  SimpleAnswer,
  SimpleContent,
} from "@studyflow/question-schema";
import { hasTranslations } from "@studyflow/question-schema";
import type { Outcome } from "@studyflow/scoring-engine";
import { Check, Clock, Minus, X } from "lucide-react";
import type { ReactNode } from "react";
import { QuestionView } from "@/components/question/question-view";
import { LanguageView } from "@/components/question/language-view";
import { RichContent } from "@/components/question/rich-content";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ReviewGrade, ReviewQuestion } from "@/services/attempts";
import { GivenAnswer } from "./given-answer";

type GradedQuestionsProps = {
  questions: ReviewQuestion[];
  /** For whoever may change a grade. */
  renderForm?: (grade: ReviewGrade) => ReactNode;
};

/** Every question of a submitted attempt: what was answered, what was right, and the score. */
export function GradedQuestions({ questions, renderForm }: GradedQuestionsProps) {
  const { attempt, questions: questionText, results } = getMessages();
  const gradeOf = ({ grades }: ReviewQuestion, partId: string | null) =>
    grades.find((grade) => grade.partId === partId);
  return (
    <section aria-labelledby="answers" className="flex flex-col gap-2">
      <h2 id="answers" className="text-xl font-bold">
        {results.questions}
      </h2>
      <LanguageView translated={hasTranslations(questions.map(({ content }) => content))}>
        <ol className="flex flex-col">
          {questions.map((question, index) => {
            const { id, sectionTitle, content, answerKey, answer } = question;
            return (
              <li key={id} className="flex min-w-0 gap-3 border-t border-line py-5 sm:gap-4">
                <Mark grades={question.grades} />
                <div className="flex min-w-0 flex-1 flex-col gap-4">
                  <h3 className="font-bold">
                    {attempt.goTo(index + 1)}
                    {sectionTitle && (
                      <span className="font-normal text-muted-foreground"> · {sectionTitle}</span>
                    )}
                  </h3>
                  {content.type !== "reading" ? (
                    <GradedAnswer
                      content={content}
                      answerKey={answerKey}
                      answer={answer?.type === "reading" ? null : answer}
                      grade={gradeOf(question, null)}
                      renderForm={renderForm}
                    />
                  ) : (
                    <>
                      <RichContent doc={content.prompt} />
                      {content.questions.map((child, position) => (
                        <section
                          key={child.id}
                          aria-label={questionText.subquestion(position + 1)}
                          className="flex flex-col gap-4 border-t border-line pt-4"
                        >
                          <h4 className="font-semibold text-muted-foreground">
                            {questionText.subquestion(position + 1)}
                          </h4>
                          <GradedAnswer
                            content={child.content}
                            answerKey={
                              answerKey.type === "reading"
                                ? answerKey.answers.find((own) => own.id === child.id)?.key
                                : undefined
                            }
                            answer={
                              answer?.type === "reading"
                                ? (answer.answers.find((own) => own.id === child.id)?.answer ??
                                  null)
                                : null
                            }
                            grade={gradeOf(question, child.id)}
                            renderForm={renderForm}
                          />
                        </section>
                      ))}
                      {answerKey.explanation && <RichContent doc={answerKey.explanation} />}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </LanguageView>
    </section>
  );
}

/** The tick or cross of a marker's red pen. */
function Mark({ grades }: { grades: ReviewGrade[] }) {
  const Icon = grades.some(({ outcome }) => outcome === "pending")
    ? Clock
    : grades.every(({ outcome }) => outcome === "correct")
      ? Check
      : grades.some(({ outcome }) => outcome === "correct" || outcome === "partial")
        ? Minus
        : X;
  return (
    <Icon
      aria-hidden
      strokeWidth={3}
      className={cn(
        "size-7 shrink-0",
        Icon === Check ? "text-success" : Icon === Clock ? "text-muted-foreground" : "text-pen",
      )}
    />
  );
}

const colors: Record<Outcome, string> = {
  correct: "bg-success-soft text-success",
  partial: "bg-warning text-warning-foreground",
  incorrect: "bg-destructive/10 text-destructive",
  unanswered: "bg-muted text-muted-foreground",
  pending: "bg-warning text-warning-foreground",
};

function GradedAnswer({
  content,
  answerKey,
  answer,
  grade,
  renderForm,
}: {
  content: QuestionContent & SimpleContent;
  answerKey: AnswerKey | undefined;
  answer: SimpleAnswer | null;
  grade: ReviewGrade | undefined;
  renderForm: GradedQuestionsProps["renderForm"];
}) {
  const { results: text } = getMessages();
  return (
    <>
      <QuestionView content={content} answerKey={answerKey} />
      <div className="flex flex-col gap-2 rounded-md bg-background px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-bold">{text.yourAnswer}</p>
          {grade && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className={cn("rounded-sm px-2 py-0.5 font-semibold", colors[grade.outcome])}>
                {text.outcomes[grade.outcome]}
              </span>
              {grade.score !== null && text.score(grade.score, grade.maxScore)}
              {grade.method === "teacher" && ` (${text.gradedByTeacher})`}
            </p>
          )}
        </div>
        <GivenAnswer content={content} answer={answer} />
        {grade?.comment && (
          <p className="border-t pt-2 whitespace-pre-wrap wrap-anywhere">
            <span className="font-medium">{text.comment}:</span> {grade.comment}
          </p>
        )}
      </div>
      {grade && renderForm?.(grade)}
    </>
  );
}

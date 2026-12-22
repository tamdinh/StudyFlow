import type { Problem } from "@studyflow/question-schema";
import { getMessages } from "@/lib/i18n";

/** What is missing before a question can be published. */
export function ProblemList({ problems }: { problems: Problem[] }) {
  const text = getMessages().questions;
  return (
    <div
      role="alert"
      className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
    >
      <p className="font-medium">{text.problemsTitle}</p>
      <ul className="mt-1 list-disc pl-5">
        {problems.map(({ code, question }) => (
          <li key={`${question ?? 0}-${code}`}>
            {question && `${text.subquestion(question)}: `}
            {text.problems[code]}
          </li>
        ))}
      </ul>
    </div>
  );
}

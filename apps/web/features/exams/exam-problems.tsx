import type { ExamProblem } from "@studyflow/exam-engine";
import { getMessages } from "@/lib/i18n";

/** What is missing before an exam can be published. */
export function ExamProblems({ problems }: { problems: ExamProblem[] }) {
  const text = getMessages().exams;
  return (
    <div
      role="alert"
      className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
    >
      <p className="font-medium">{text.problemsTitle}</p>
      <ul className="mt-1 list-disc pl-5">
        {problems.map((problem) => (
          <li key={problem}>{text.problems[problem]}</li>
        ))}
      </ul>
    </div>
  );
}

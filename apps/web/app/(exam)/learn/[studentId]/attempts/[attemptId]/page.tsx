import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ExamPlayer } from "@/features/attempts/exam-player";
import { requireLearner } from "@/features/students/find-student";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getOpenAttempt } from "@/services/attempts";

export const metadata: Metadata = { title: getMessages().learn.inProgress };

/** Without the site's navigation, so that nothing distracts from the exam. */
export default async function AttemptPage({
  params,
}: PageProps<"/learn/[studentId]/attempts/[attemptId]">) {
  const { studentId, attemptId } = await params;
  const { claims, student } = await requireLearner(studentId);
  const id = z.uuid().safeParse(attemptId);
  const attempt = id.success && (await getOpenAttempt(getDatabase(), claims, id.data));
  const resultPath = `/learn/${student.id}/attempts/${attemptId}/result`;
  // That page also explains to a parent why they cannot go on with it here.
  if (!attempt) redirect(resultPath);
  return (
    <ExamPlayer
      key={attempt.id}
      attemptId={attempt.id}
      title={attempt.settings.title}
      deadline={attempt.deadlineAt?.getTime() ?? null}
      questions={attempt.questions}
      resultPath={resultPath}
    />
  );
}

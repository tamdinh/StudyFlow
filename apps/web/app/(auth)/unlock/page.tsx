import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { UnlockForm } from "@/features/student-mode/unlock-form";
import { requireLogin, studentModePath } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { studentMode: text } = getMessages();

export const metadata: Metadata = { title: text.unlock };

/** The way out for a parent who handed their login to a child. */
export default async function UnlockPage() {
  const { claims, studentMode } = await requireLogin();
  if (!studentMode) redirect("/family");
  return (
    <AuthCard title={text.unlockTitle} description={text.unlockHint}>
      <UnlockForm email={typeof claims.email === "string" ? claims.email : ""} />
      {studentMode.studentId && (
        <Link
          href={studentModePath(studentMode)}
          className="text-primary underline underline-offset-4"
        >
          {text.backToLearn}
        </Link>
      )}
    </AuthCard>
  );
}

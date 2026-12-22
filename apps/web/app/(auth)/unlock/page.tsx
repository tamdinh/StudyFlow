import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { UnlockForm } from "@/features/student-mode/unlock-form";
import { requireLogin, studentModePath } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { studentMode: text } = getMessages();

export const metadata: Metadata = { title: text.unlock };

/** The way out for a parent who handed their login to a child. */
export default async function UnlockPage() {
  const { claims, studentMode } = await requireLogin();
  if (!studentMode) redirect("/dashboard");
  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold">{text.unlockTitle}</h1>
        <p className="mt-1 text-muted-foreground">{text.unlockHint}</p>
      </div>
      <UnlockForm email={typeof claims.email === "string" ? claims.email : ""} />
      {studentMode.studentId && (
        <Link
          href={studentModePath(studentMode)}
          className="text-sm text-primary underline underline-offset-4"
        >
          {text.backToLearn}
        </Link>
      )}
    </>
  );
}

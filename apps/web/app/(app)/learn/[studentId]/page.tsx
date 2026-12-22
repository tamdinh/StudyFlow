import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { findStudent } from "@/features/students/find-student";
import { requireUser } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { learn, nav, students } = getMessages();

export const metadata: Metadata = { title: nav.learn };

/** The student's own page. A child without a login uses it from a parent's account. */
export default async function StudentPage({ params }: PageProps<"/learn/[studentId]">) {
  const { claims } = await requireUser();
  const student = await findStudent(claims, (await params).studentId);
  return (
    <>
      {student.userId !== claims.sub && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-accent px-4 py-3 text-accent-foreground">
          <p className="text-sm">{learn.managed}</p>
          <Link href="/dashboard" className={buttonVariants({ size: "sm", variant: "outline" })}>
            {learn.back}
          </Link>
        </div>
      )}
      <div>
        <h1 className="text-2xl font-semibold wrap-anywhere">{learn.title(student.displayName)}</h1>
        <p className="mt-1 text-muted-foreground">
          {student.gradeLevel ? students.grade(student.gradeLevel) : students.noGrade}
        </p>
      </div>
      <section aria-labelledby="assignments" className="flex flex-col gap-4">
        <h2 id="assignments" className="text-lg font-semibold">
          {learn.assignments}
        </h2>
        <p className="rounded-lg border border-dashed bg-card p-6 text-muted-foreground">
          {learn.noAssignments}
        </p>
      </section>
    </>
  );
}

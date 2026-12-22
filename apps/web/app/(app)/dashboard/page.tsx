import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { requireAdult } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { listFamilyStudents } from "@/services/students";

const { dashboard, students: text } = getMessages();

export const metadata: Metadata = { title: dashboard.title };

export default async function DashboardPage() {
  const { claims, profile } = await requireAdult();
  const students = await listFamilyStudents(getDatabase(), claims);
  const showChildren = profile.roles.includes("parent") || students.length > 0;
  return (
    <>
      <h1 className="text-2xl font-semibold text-balance">
        {dashboard.greeting(profile.displayName)}
      </h1>

      {showChildren && (
        <section aria-labelledby="children" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="children" className="text-lg font-semibold">
              {dashboard.children}
            </h2>
            <Link href="/students/new" className={buttonVariants()}>
              {dashboard.addChild}
            </Link>
          </div>
          {students.length === 0 ? (
            <div className="rounded-lg border border-dashed bg-card p-6">
              <p className="font-medium">{dashboard.noChildren}</p>
              <p className="mt-1 text-muted-foreground">{dashboard.noChildrenHint}</p>
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2">
              {students.map((student) => (
                <li
                  key={student.id}
                  aria-label={student.displayName}
                  className="flex flex-col gap-4 rounded-lg border bg-card p-5"
                >
                  <div>
                    <h3 className="font-semibold wrap-anywhere">{student.displayName}</h3>
                    <p className="text-sm text-muted-foreground">
                      {student.gradeLevel ? text.grade(student.gradeLevel) : text.noGrade}
                      {student.userId && ` · ${text.ownLogin}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <Link href={`/learn/${student.id}`} className={buttonVariants({ size: "sm" })}>
                      {dashboard.openLearn}
                    </Link>
                    <Link
                      href={`/students/${student.id}`}
                      className={buttonVariants({ size: "sm", variant: "outline" })}
                    >
                      {dashboard.edit}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {profile.roles.includes("teacher") && (
        <section aria-labelledby="teaching" className="flex flex-col gap-2">
          <h2 id="teaching" className="text-lg font-semibold">
            {dashboard.teaching}
          </h2>
          <p className="text-muted-foreground">{dashboard.teachingHint}</p>
          <Link
            href="/teaching"
            className={buttonVariants({ variant: "outline", className: "self-start" })}
          >
            {dashboard.openTeaching}
          </Link>
        </section>
      )}
    </>
  );
}

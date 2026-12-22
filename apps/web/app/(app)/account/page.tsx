import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { updateStudentAccountAction } from "@/features/account/actions";
import { AdultAccountForm } from "@/features/account/adult-account-form";
import { StudentForm } from "@/features/students/student-form";
import { requireUser, type CurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getOwnStudent } from "@/services/students";

const { account, fields, form } = getMessages();

export const metadata: Metadata = { title: account.title };

export default async function AccountPage() {
  const user = await requireUser();
  const { email } = user.claims;
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{account.title}</h1>
        {typeof email === "string" && (
          <p className="mt-1 wrap-anywhere text-muted-foreground">{email}</p>
        )}
      </div>
      <AccountForm {...user} />
      <section aria-labelledby="password" className="flex flex-col gap-3 border-t pt-6">
        <h2 id="password" className="text-lg font-semibold">
          {account.password}
        </h2>
        <Link
          href="/reset-password"
          className={buttonVariants({ variant: "outline", className: "self-start" })}
        >
          {account.changePassword}
        </Link>
      </section>
    </div>
  );
}

async function AccountForm({ claims, profile }: CurrentUser) {
  const { displayName } = profile;
  const roles = profile.roles.filter((role) => role !== "student");
  if (roles.length > 0) return <AdultAccountForm defaultValues={{ displayName, roles }} />;

  const student = (await getOwnStudent(getDatabase(), claims)) ?? notFound();
  return (
    <StudentForm
      save={updateStudentAccountAction}
      submitLabel={form.save}
      nameLabel={fields.displayName}
      defaultValues={{ displayName, gradeLevel: student.gradeLevel }}
    />
  );
}

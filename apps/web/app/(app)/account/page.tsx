import type { Metadata } from "next";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { updateStudentAccountAction } from "@/features/account/actions";
import { DeleteAccount } from "@/features/account/delete-account";
import { AdultAccountForm } from "@/features/account/adult-account-form";
import { StudentFamily } from "@/features/family/student-family";
import { StudentForm } from "@/features/students/student-form";
import { isStudentAccount, requireUser, type CurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { getOwnStudent } from "@/services/students";

const { account, fields, form } = getMessages();

export const metadata: Metadata = { title: account.title };

export default async function AccountPage() {
  const user = await requireUser();
  const { email } = user.claims;
  const student = isStudentAccount(user) && (await getOwnStudent(getDatabase(), user.claims));
  const deleteHint = student ? account.deleteStudentHint : account.deleteAdultHint;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6">
      <div>
        <h1 className="text-3xl font-extrabold">{account.title}</h1>
        {typeof email === "string" && (
          <p className="mt-1 wrap-anywhere text-muted-foreground">{email}</p>
        )}
      </div>
      <AccountForm {...user} />
      {student && <StudentFamily claims={user.claims} studentId={student.id} />}
      <section aria-labelledby="password" className="flex flex-col gap-3 border-t pt-6">
        <h2 id="password" className="text-xl font-bold">
          {account.password}
        </h2>
        <Link
          href="/reset-password"
          className={buttonVariants({ variant: "outline", className: "self-start" })}
        >
          {account.changePassword}
        </Link>
      </section>
      {typeof email === "string" && (
        <section aria-labelledby="delete" className="flex flex-col gap-3 border-t pt-6">
          <h2 id="delete" className="text-xl font-bold">
            {account.delete}
          </h2>
          <p className="text-muted-foreground">{deleteHint}</p>
          <DeleteAccount email={email} hint={account.deleteConfirm} />
        </section>
      )}
    </div>
  );
}

async function AccountForm(user: CurrentUser) {
  const { displayName } = user.profile;
  if (!isStudentAccount(user)) return <AdultAccountForm defaultValues={{ displayName }} />;

  const student = (await getOwnStudent(getDatabase(), user.claims)) ?? notFound();
  return (
    <StudentForm
      save={updateStudentAccountAction}
      submitLabel={form.save}
      nameLabel={fields.displayName}
      defaultValues={{ displayName, gradeLevel: student.gradeLevel }}
    />
  );
}

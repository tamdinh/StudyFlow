import type { Metadata } from "next";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";
import { requireUser } from "@/lib/auth/current-user";
import { getMessages } from "@/lib/i18n";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.reset.title };

/** Reached from the email link, which signs the user in, or from the account page. */
export default async function ResetPasswordPage() {
  await requireUser();
  return (
    <>
      <h1 className="text-2xl font-semibold">{auth.reset.title}</h1>
      <ResetPasswordForm />
    </>
  );
}

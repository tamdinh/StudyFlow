import type { Metadata } from "next";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";
import { getMessages } from "@/lib/i18n";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.forgot.title };

export default async function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  const { notice } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold">{auth.forgot.title}</h1>
      {notice === "reset-failed" && <Alert>{auth.notices.resetFailed}</Alert>}
      <ForgotPasswordForm />
      <p className="text-sm">
        <Link href="/login" className="text-primary underline underline-offset-4">
          {auth.checkEmail.backToLogin}
        </Link>
      </p>
    </>
  );
}

import type { Metadata } from "next";
import Link from "@/components/link";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth-card";
import { Alert } from "@/components/ui/alert";
import { RegisterForm } from "@/features/auth/register-form";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { isRegistrationOpen } from "@/services/admin";

const { auth } = getMessages();

export const metadata: Metadata = { title: auth.register.title };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/start");
  const open = await isRegistrationOpen(getDatabase());
  return (
    <AuthCard
      title={auth.register.title}
      description={auth.register.description}
      mascot
      className="max-w-xl"
    >
      {open ? <RegisterForm /> : <Alert>{auth.errors.signupDisabled}</Alert>}
      <p className="border-t border-line pt-4">
        {auth.register.hasAccount}{" "}
        <Link href="/login" className="font-bold text-primary underline underline-offset-4">
          {auth.login.title}
        </Link>
      </p>
    </AuthCard>
  );
}

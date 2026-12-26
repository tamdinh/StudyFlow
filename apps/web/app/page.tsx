import Link from "@/components/link";
import { redirect } from "next/navigation";
import { PageMessage } from "@/components/page-message";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getMessages } from "@/lib/i18n";
import { isRegistrationOpen } from "@/services/admin";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  // Supabase sends email links here when its redirect allow list does not have our callback.
  const { code } = await searchParams;
  if (typeof code === "string") {
    redirect(`/auth/callback/confirm?code=${encodeURIComponent(code)}`);
  }
  if (await getCurrentUser()) redirect("/start");
  const registrationOpen = await isRegistrationOpen(getDatabase());

  const { app, auth, home } = getMessages();
  return (
    <PageMessage title={app.name} description={app.description}>
      <p>{home.status}</p>
      <div className="flex flex-wrap gap-3 pt-2">
        {registrationOpen && (
          <Link href="/register" className={buttonVariants()}>
            {auth.register.title}
          </Link>
        )}
        <Link href="/login" className={buttonVariants({ variant: "outline" })}>
          {auth.login.title}
        </Link>
      </div>
    </PageMessage>
  );
}

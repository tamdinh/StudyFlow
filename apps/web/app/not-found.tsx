import type { Metadata } from "next";
import Link from "@/components/link";
import { PageMessage } from "@/components/page-message";
import { buttonVariants } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";

const { notFound } = getMessages();

export const metadata: Metadata = { title: notFound.title };

export default function NotFoundPage() {
  return (
    <PageMessage title={notFound.title} description={notFound.description}>
      <Link href="/" className={buttonVariants({ className: "self-start" })}>
        {notFound.action}
      </Link>
    </PageMessage>
  );
}

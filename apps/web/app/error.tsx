"use client";

import { PageMessage } from "@/components/page-message";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";

export default function ErrorPage() {
  const { error } = getMessages();
  return (
    <PageMessage title={error.title} description={error.description}>
      <Button className="self-start" onClick={() => window.location.reload()}>
        {error.action}
      </Button>
    </PageMessage>
  );
}

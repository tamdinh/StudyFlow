import { PageMessage } from "@/components/page-message";
import { getMessages } from "@/lib/i18n";

export default function HomePage() {
  const { app, home } = getMessages();
  return (
    <PageMessage title={app.name} description={app.description}>
      <p>{home.status}</p>
    </PageMessage>
  );
}

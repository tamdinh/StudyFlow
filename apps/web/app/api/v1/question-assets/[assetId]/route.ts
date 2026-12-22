import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getDatabase } from "@/lib/db";
import { getQuestionImageLink } from "@/services/files";
import { getStorage } from "@/services/files/storage";

/** Sends the browser to a short-lived link, if the user may see the picture. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/question-assets/[assetId]">,
) {
  const id = z.uuid().safeParse((await params).assetId);
  const user = await getCurrentUser();
  const storage = getStorage();
  const link =
    id.success && user && storage
      ? await getQuestionImageLink(getDatabase(), storage, user.claims, id.data)
      : null;
  if (!link) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 302,
    // Shorter than the link lasts, and only in this person's browser.
    headers: { Location: link, "Cache-Control": "private, max-age=240" },
  });
}

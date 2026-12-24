import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { GOOGLE_STATE_COOKIE, googleStateSchema } from "@/features/admin/google-state";
import { requireAdmin } from "@/lib/auth/current-user";
import { GOOGLE_CALLBACK_PATH } from "@/lib/backup";
import { getDatabase } from "@/lib/db";
import { connectGoogle } from "@/services/admin/backup";

const parse = (value: string) => {
  try {
    return googleStateSchema.safeParse(JSON.parse(value)).data;
  } catch {
    return undefined;
  }
};

/** Where Google sends the administrator back to, with a code or with a refusal. */
export async function GET(request: NextRequest) {
  const { claims } = await requireAdmin();
  const jar = await cookies();
  const asked = parse(jar.get(GOOGLE_STATE_COOKIE)?.value ?? "");
  jar.delete({ name: GOOGLE_STATE_COOKIE, path: GOOGLE_CALLBACK_PATH });

  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  // The state ties the answer to a consent that this browser asked for.
  const isConnected =
    !!code &&
    !!asked &&
    searchParams.get("state") === asked.state &&
    (await connectGoogle(getDatabase(), claims, code, asked.redirectUri));
  redirect(`/admin/backup?google=${isConnected ? "connected" : "failed"}`);
}

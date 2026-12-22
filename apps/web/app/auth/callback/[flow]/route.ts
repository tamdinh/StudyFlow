import { notFound, redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { callbackFlows, type CallbackFlow } from "@/features/auth/callback-url";
import { createClient } from "@/lib/supabase/server";

const isFlow = (value: string): value is CallbackFlow => Object.hasOwn(callbackFlows, value);

/**
 * Receives the visitor from a link in an email and signs them in. The one-time code works only in
 * the browser that asked for the email, so a link opened elsewhere ends at the failure page.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/auth/callback/[flow]">) {
  const { flow } = await params;
  if (!isFlow(flow)) notFound();
  const { success, failure } = callbackFlows[flow];

  const code = request.nextUrl.searchParams.get("code");
  if (!code) redirect(failure);
  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  redirect(error ? failure : success);
}

import type { NextRequest } from "next/server";
import { refreshSession } from "@/lib/supabase/session";

export function proxy(request: NextRequest) {
  return refreshSession(request);
}

export const config = {
  // Everything except static files and the health check, which have no session.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/v1/health|.*\\.(?:svg|png|jpg|webp)$).*)",
  ],
};

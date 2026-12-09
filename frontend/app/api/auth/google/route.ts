import { rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { oauthRedirectUri } from "@/lib/oauth";
import { beginOAuth, setStartCookies } from "@/lib/oauth-flow";

// Google OAuth 2.0, authorization-code flow for a confidential server-side
// client. Register an app at https://console.cloud.google.com/apis/credentials,
// add `${NEXT_PUBLIC_BASE_URL}/api/auth/google/callback` as an authorized
// redirect URI, and set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.
//
// Start with /api/auth/google?address=<wallet>&return_to=<path>. The wallet is
// required: the link proof and gas grant the callback mints are bound to it.
// `state` and the rest live in httpOnly cookies (see lib/oauth-flow.ts).
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "oauth-start", 20, 600);
  if (limited) return limited;
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return new Response("GOOGLE_CLIENT_ID is not set", { status: 500 });
  }

  const start = beginOAuth(req, "google", "/register");
  if ("error" in start) return start.error;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: oauthRedirectUri("/api/auth/google/callback"),
    response_type: "code",
    scope: "openid email profile",
    prompt: "select_account",
    state: start.state,
  });

  const res = NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
  setStartCookies(res, "google", start);
  return res;
}

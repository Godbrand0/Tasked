import { rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { oauthRedirectUri } from "@/lib/oauth";
import { beginOAuth, setStartCookies } from "@/lib/oauth-flow";

// Start with /api/auth/github?address=<wallet>&return_to=<path>; see
// lib/oauth-flow.ts for the state / result cookies.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "oauth-start", 20, 600);
  if (limited) return limited;
  const clientId = process.env.GITHUB_CLIENT_ID;
  if (!clientId) {
    return new Response("GITHUB_CLIENT_ID is not set", { status: 500 });
  }

  const start = beginOAuth(req, "github", "/settings");
  if ("error" in start) return start.error;

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: oauthRedirectUri("/api/auth/github/callback"),
    scope: "read:user",
    state: start.state,
  });

  const res = NextResponse.redirect(`https://github.com/login/oauth/authorize?${params}`);
  setStartCookies(res, "github", start);
  return res;
}

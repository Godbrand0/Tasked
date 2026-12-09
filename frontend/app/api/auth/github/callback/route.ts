import { NextRequest } from "next/server";
import { oauthRedirectUri } from "@/lib/oauth";
import { mintLinkProof } from "@/lib/link-proof";
import { failRedirect, readCallback, successRedirect } from "@/lib/oauth-flow";

export async function GET(req: NextRequest) {
  const { returnTo, address, stateOk } = readCallback(req, "github", "/settings");
  const fail = (reason: string) => failRedirect(req, "github", returnTo, reason);

  const code = req.nextUrl.searchParams.get("code");
  if (!code) return fail("no_code");
  // Rejects a callback link that this browser didn't start (login CSRF).
  if (!stateOk) return fail("state_mismatch");
  if (!address) return fail("no_wallet");

  // Exchange code for access token
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: oauthRedirectUri("/api/auth/github/callback"),
    }),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (tokenData.error || !tokenData.access_token) return fail("token_exchange");

  // Fetch the authenticated user's profile
  const userRes = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/vnd.github+json" },
  });
  if (!userRes.ok) return fail("profile_fetch");
  const user = await userRes.json();

  return successRedirect(req, "github", returnTo, {
    github_handle: user.login,
    github_name: user.name ?? user.login,
    github_avatar: user.avatar_url ?? "",
    link_proof: mintLinkProof("github", { github_handle: user.login, github_display_name: user.name ?? user.login, github_avatar_url: user.avatar_url ?? null }, address),
  });
}

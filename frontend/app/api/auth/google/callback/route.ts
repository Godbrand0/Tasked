import { NextRequest } from "next/server";
import { mintGasGrant } from "@/lib/gas-grant";
import { oauthRedirectUri } from "@/lib/oauth";
import { mintLinkProof } from "@/lib/link-proof";
import { failRedirect, readCallback, successRedirect } from "@/lib/oauth-flow";

export async function GET(req: NextRequest) {
  const { returnTo, address, stateOk } = readCallback(req, "google", "/register");
  const fail = (reason: string) => failRedirect(req, "google", returnTo, reason);

  if (req.nextUrl.searchParams.get("error")) return fail("no_code");
  const code = req.nextUrl.searchParams.get("code");
  if (!code) return fail("no_code");
  // Rejects a callback link that this browser didn't start (login CSRF).
  if (!stateOk) return fail("state_mismatch");
  if (!address) return fail("no_wallet");

  // Exchange code for an access token
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID ?? "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET ?? "",
      code,
      redirect_uri: oauthRedirectUri("/api/auth/google/callback"),
      grant_type: "authorization_code",
    }),
  });
  const tokenData = await tokenRes.json().catch(() => ({}));
  if (tokenData.error || !tokenData.access_token) return fail("token_exchange");

  // Fetch the authenticated user's profile
  const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  if (!userRes.ok) return fail("profile_fetch");
  const user = await userRes.json();
  if (!user.email) return fail("no_email");

  const name = user.name ?? user.email.split("@")[0];
  return successRedirect(req, "google", returnTo, {
    google_email: user.email,
    google_name: name,
    google_avatar: user.picture ?? "",
    link_proof: mintLinkProof("google", { google_email: user.email, google_name: name, google_avatar_url: user.picture ?? null }, address),
    // Only minted when gas sponsorship is on; deduped on the Google `sub`.
    gas_grant: mintGasGrant(String(user.id ?? ""), address),
  });
}

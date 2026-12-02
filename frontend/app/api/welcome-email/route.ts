import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { requireCaller } from "@/lib/verify-caller";
import { sendWelcomeEmail } from "@/lib/welcome-email-send";

// Sends the one-time welcome email after /register's on-chain registerUser
// confirms. Only the signed-in owner of the wallet may ask; the rest is
// checked in lib/welcome-email-send.ts.

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const raw = typeof body?.address === "string" ? body.address : "";
  if (!isAddress(raw)) return NextResponse.json({ error: "A valid address is required" }, { status: 400 });
  const address = getAddress(raw).toLowerCase();

  const denied = await requireCaller(req, address);
  if (denied) return denied;

  const result = await sendWelcomeEmail(address);
  if (result === "not_registered") return NextResponse.json({ sent: false, reason: result }, { status: 409 });
  return NextResponse.json({ sent: result === "sent", ...(result === "sent" ? {} : { reason: result }) });
}

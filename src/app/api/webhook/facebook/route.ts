import { NextRequest, NextResponse } from "next/server";
import { getOrCreateSession, saveSession } from "@/lib/sessions";
import { greeting, processMessage } from "@/lib/conversation";
import { sendFacebook } from "@/lib/messaging";
import { verifyMetaSignature } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Facebook Messenger webhook.
 *
 * GET  -> verification handshake (hub.challenge).
 * POST -> inbound messaging events; run triage engine and reply.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  if (mode === "subscribe" && token === (process.env.FB_VERIFY_TOKEN || "my-verify-token")) {
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  return new NextResponse("Forbidden", { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }

  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }

  try {
    if (body?.object === "page") {
      for (const entry of body.entry ?? []) {
        for (const event of entry?.messaging ?? []) {
          const psid = event?.sender?.id;
          if (!psid) continue;
          const text = event?.message?.text ?? event?.postback?.title ?? "";
          if (event?.message?.is_echo) continue;

          const session = await getOrCreateSession("facebook", psid);
          const isFirst = session.messages.length === 0;
          session.messages.push({ role: "user", text, ts: Date.now() });

          const turn = isFirst && !text ? await greeting(session) : await processMessage(session, text || "");
          for (const r of turn.replies) session.messages.push({ role: "assistant", text: r, ts: Date.now() });
          await saveSession(session);

          await sendFacebook(psid, turn);
        }
      }
    }
  } catch (err) {
    console.error("[facebook] webhook error:", (err as Error).message);
  }

  return NextResponse.json({ ok: true });
}

import { NextRequest, NextResponse } from "next/server";
import { getOrCreateSession, saveSession } from "@/lib/sessions";
import { greeting, processMessage } from "@/lib/conversation";
import { sendWhatsApp } from "@/lib/messaging";
import { verifyMetaSignature } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * WhatsApp (Meta Cloud API) webhook.
 *
 * GET  -> verification handshake (hub.challenge).
 * POST -> inbound messages; we run the triage engine and reply.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  if (mode === "subscribe" && token === (process.env.WHATSAPP_VERIFY_TOKEN || "my-verify-token")) {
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
    const entries = body?.entry ?? [];
    for (const entry of entries) {
      for (const change of entry?.changes ?? []) {
        const value = change?.value;
        const messages = value?.messages ?? [];
        for (const msg of messages) {
          const from = msg?.from;
          const text = msg?.text?.body ?? msg?.button?.text ?? msg?.interactive?.list_reply?.title ?? "";
          if (!from) continue;

          const session = await getOrCreateSession("whatsapp", from);
          const isFirst = session.messages.length === 0;
          session.messages.push({ role: "user", text, ts: Date.now() });

          const turn = isFirst && !text ? await greeting(session) : await processMessage(session, text || "");
          for (const r of turn.replies) session.messages.push({ role: "assistant", text: r, ts: Date.now() });
          await saveSession(session);

          await sendWhatsApp(from, turn);
        }
      }
    }
  } catch (err) {
    console.error("[whatsapp] webhook error:", (err as Error).message);
  }

  // Always 200 quickly so Meta doesn't retry.
  return NextResponse.json({ ok: true });
}

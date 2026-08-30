import { NextRequest, NextResponse } from "next/server";
import { getOrCreateSession, resetSession, saveSession } from "@/lib/sessions";
import { greeting, processMessage } from "@/lib/conversation";
import type { AgentTurn } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Web chat endpoint. Body:
 *   { sessionId: string, message?: string, init?: boolean, reset?: boolean }
 * Returns an AgentTurn (assistant replies + quick replies + stage).
 */
export async function POST(req: NextRequest) {
  let body: { sessionId?: string; message?: string; init?: boolean; reset?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const sessionId = (body.sessionId || "").trim();
  if (!sessionId) {
    return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
  }

  if (body.reset) {
    await resetSession("web", sessionId);
  }

  const session = await getOrCreateSession("web", sessionId);

  let turn: AgentTurn;
  if (body.init || (session.messages.length === 0 && !body.message)) {
    turn = await greeting(session);
  } else {
    const message = (body.message || "").trim();
    if (!message) {
      return NextResponse.json({ error: "message is required" }, { status: 400 });
    }
    session.messages.push({ role: "user", text: message, ts: Date.now() });
    turn = await processMessage(session, message);
  }

  for (const r of turn.replies) {
    session.messages.push({ role: "assistant", text: r, ts: Date.now() });
  }
  await saveSession(session);

  return NextResponse.json(turn);
}

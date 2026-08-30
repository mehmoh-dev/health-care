import type { AgentTurn } from "./types";

/**
 * Outbound message senders for WhatsApp (Meta Cloud API) and Facebook
 * Messenger. If the relevant tokens are not configured, messages are
 * logged to the console so webhooks can be tested without live channels.
 */

/** Combine an agent turn's replies (and quick replies) into channel text. */
export function turnToText(turn: AgentTurn): string {
  const lines = [...turn.replies];
  if (turn.quickReplies && turn.quickReplies.length) {
    lines.push("", "Options: " + turn.quickReplies.join(" | "));
  }
  return lines.join("\n");
}

export async function sendWhatsApp(to: string, turn: AgentTurn): Promise<void> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const text = turnToText(turn);

  if (!token || !phoneId) {
    console.log(`[whatsapp -> ${to}] (not sent, token unconfigured)\n${text}\n`);
    return;
  }

  const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: text },
    }),
  });
  if (!res.ok) {
    console.error("[whatsapp] send failed:", res.status, await safeText(res));
  }
}

export async function sendFacebook(psid: string, turn: AgentTurn): Promise<void> {
  const token = process.env.FB_PAGE_ACCESS_TOKEN;
  const text = turnToText(turn);

  if (!token) {
    console.log(`[facebook -> ${psid}] (not sent, token unconfigured)\n${text}\n`);
    return;
  }

  const res = await fetch(`https://graph.facebook.com/v20.0/me/messages?access_token=${token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      recipient: { id: psid },
      messaging_type: "RESPONSE",
      message: { text },
    }),
  });
  if (!res.ok) {
    console.error("[facebook] send failed:", res.status, await safeText(res));
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "<no body>";
  }
}

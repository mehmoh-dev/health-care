import type { Channel, Session } from "./types";

/**
 * In-memory session store keyed by a channel-scoped id (e.g. a web
 * session id, a WhatsApp phone number, or a Facebook PSID).
 *
 * For a hackathon/demo this keeps conversation state without extra
 * infrastructure. For production behind multiple instances, back this
 * with Redis or a database using the same get/set interface.
 */

const sessions = new Map<string, Session>();

// Basic TTL cleanup so memory doesn't grow unbounded.
const TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

function key(channel: Channel, id: string): string {
  return `${channel}:${id}`;
}

export function getSession(channel: Channel, id: string): Session | undefined {
  const s = sessions.get(key(channel, id));
  if (!s) return undefined;
  if (Date.now() - s.updatedAt > TTL_MS) {
    sessions.delete(key(channel, id));
    return undefined;
  }
  return s;
}

export function createSession(channel: Channel, id: string): Session {
  const now = Date.now();
  const s: Session = {
    id,
    channel,
    stage: "greeting",
    createdAt: now,
    updatedAt: now,
    messages: [],
    symptomText: "",
    categories: [],
    askedFollowUps: [],
    answers: {},
    patient: {},
    offeredLocations: [],
    offeredSlots: [],
  };
  sessions.set(key(channel, id), s);
  return s;
}

export function getOrCreateSession(channel: Channel, id: string): Session {
  return getSession(channel, id) ?? createSession(channel, id);
}

export function saveSession(session: Session): void {
  session.updatedAt = Date.now();
  sessions.set(key(session.channel, session.id), session);
}

export function resetSession(channel: Channel, id: string): Session {
  sessions.delete(key(channel, id));
  return createSession(channel, id);
}

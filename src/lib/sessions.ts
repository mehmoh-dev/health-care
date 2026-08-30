import type { Channel, Session } from "./types";
import { dbEnabled, ensureSchema, sql } from "./db";

/**
 * Conversation session store, keyed by a channel-scoped id (web session id,
 * WhatsApp phone number, or Facebook PSID).
 *
 * - With DATABASE_URL set, sessions persist in Neon Postgres so chat state is
 *   shared across serverless instances (required for Vercel).
 * - Otherwise an in-memory Map is used (fine for a single local process).
 */

const TTL_MS = 1000 * 60 * 60 * 6; // 6 hours
const mem = new Map<string, Session>();

function key(channel: Channel, id: string): string {
  return `${channel}:${id}`;
}

function blank(channel: Channel, id: string): Session {
  const now = Date.now();
  return {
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
}

export async function getSession(channel: Channel, id: string): Promise<Session | undefined> {
  const k = key(channel, id);
  if (dbEnabled()) {
    try {
      await ensureSchema();
      const rows = (await sql()`SELECT data, updated_at FROM sessions WHERE id = ${k}`) as {
        data: Session;
        updated_at: number;
      }[];
      if (!rows.length) return undefined;
      if (Date.now() - Number(rows[0].updated_at) > TTL_MS) {
        await sql()`DELETE FROM sessions WHERE id = ${k}`;
        return undefined;
      }
      return rows[0].data;
    } catch (err) {
      console.error("[sessions] getSession failed:", (err as Error).message);
      return undefined;
    }
  }
  const s = mem.get(k);
  if (!s) return undefined;
  if (Date.now() - s.updatedAt > TTL_MS) {
    mem.delete(k);
    return undefined;
  }
  return s;
}

export async function createSession(channel: Channel, id: string): Promise<Session> {
  const s = blank(channel, id);
  await persist(s);
  return s;
}

export async function getOrCreateSession(channel: Channel, id: string): Promise<Session> {
  return (await getSession(channel, id)) ?? (await createSession(channel, id));
}

export async function saveSession(session: Session): Promise<void> {
  session.updatedAt = Date.now();
  await persist(session);
}

export async function resetSession(channel: Channel, id: string): Promise<Session> {
  const k = key(channel, id);
  if (dbEnabled()) {
    try {
      await ensureSchema();
      await sql()`DELETE FROM sessions WHERE id = ${k}`;
    } catch (err) {
      console.error("[sessions] resetSession failed:", (err as Error).message);
    }
  } else {
    mem.delete(k);
  }
  return createSession(channel, id);
}

async function persist(session: Session): Promise<void> {
  const k = key(session.channel, session.id);
  if (dbEnabled()) {
    try {
      await ensureSchema();
      await sql()`INSERT INTO sessions (id, updated_at, data)
        VALUES (${k}, ${session.updatedAt}, ${JSON.stringify(session)}::jsonb)
        ON CONFLICT (id) DO UPDATE SET updated_at = EXCLUDED.updated_at, data = EXCLUDED.data`;
    } catch (err) {
      console.error("[sessions] persist failed:", (err as Error).message);
    }
  } else {
    mem.set(k, session);
  }
}

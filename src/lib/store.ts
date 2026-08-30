import { promises as fs } from "fs";
import os from "os";
import path from "path";
import type { Appointment } from "./types";
import { dbEnabled, ensureSchema, sql } from "./db";

/**
 * Appointment store.
 *
 * - With DATABASE_URL set, appointments live in Neon Postgres -> durable and
 *   shared across serverless instances.
 * - Otherwise a JSON file is used: `./data` locally, or the OS temp dir on
 *   serverless (Vercel) where the project dir is read-only. File/temp storage
 *   is fine for local dev/demo but not durable on Vercel.
 */

function resolveDataDir(): string {
  const serverless = !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  return serverless ? path.join(os.tmpdir(), "health-care-data") : path.join(process.cwd(), "data");
}

const DATA_DIR = resolveDataDir();
const FILE = path.join(DATA_DIR, "appointments.json");

async function ensureFile(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(FILE);
  } catch {
    await fs.writeFile(FILE, "[]", "utf8");
  }
}

export async function listAppointments(): Promise<Appointment[]> {
  try {
    if (dbEnabled()) {
      await ensureSchema();
      const rows = (await sql()`SELECT data FROM appointments ORDER BY created_at ASC`) as { data: Appointment }[];
      return rows.map((r) => r.data);
    }
    await ensureFile();
    const parsed = JSON.parse(await fs.readFile(FILE, "utf8")) as Appointment[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error("[store] listAppointments failed:", (err as Error).message);
    return [];
  }
}

export async function saveAppointment(appt: Appointment): Promise<Appointment> {
  if (dbEnabled()) {
    await ensureSchema();
    await sql()`INSERT INTO appointments (id, created_at, data)
      VALUES (${appt.id}, ${appt.createdAt}, ${JSON.stringify(appt)}::jsonb)
      ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`;
    return appt;
  }
  const all = await listAppointments();
  all.push(appt);
  await ensureFile();
  await fs.writeFile(FILE, JSON.stringify(all, null, 2), "utf8");
  return appt;
}

export async function getAppointment(id: string): Promise<Appointment | undefined> {
  const all = await listAppointments();
  return all.find((a) => a.id === id);
}

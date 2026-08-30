import { promises as fs } from "fs";
import os from "os";
import path from "path";
import type { Appointment } from "./types";

/**
 * Minimal file-based appointment store.
 *
 * On a normal server it writes to `./data`. On serverless platforms
 * (Vercel, AWS Lambda) the project directory is READ-ONLY - only the OS
 * temp dir is writable - so we transparently store there instead. Note
 * that temp storage is EPHEMERAL and per-instance: fine for a demo, but
 * for durable, shared persistence swap this module for a real database
 * (Vercel KV/Postgres, Upstash Redis, Mongo, etc.) keeping these signatures.
 */

function resolveDataDir(): string {
  const serverless = !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT);
  if (serverless) return path.join(os.tmpdir(), "health-care-data");
  return path.join(process.cwd(), "data");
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
    await ensureFile();
    const raw = await fs.readFile(FILE, "utf8");
    const parsed = JSON.parse(raw) as Appointment[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    // Never let a storage hiccup 500 the endpoint - just report empty.
    console.error("[store] listAppointments failed:", (err as Error).message);
    return [];
  }
}

export async function saveAppointment(appt: Appointment): Promise<Appointment> {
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

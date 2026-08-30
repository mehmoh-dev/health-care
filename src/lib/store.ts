import { promises as fs } from "fs";
import path from "path";
import type { Appointment } from "./types";

/**
 * Minimal file-based appointment store. Good enough for a hackathon demo
 * and has no native dependencies. Replace with a real database (Postgres,
 * Mongo, etc.) for production by keeping the same function signatures.
 */

const DATA_DIR = path.join(process.cwd(), "data");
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
  await ensureFile();
  const raw = await fs.readFile(FILE, "utf8");
  try {
    const parsed = JSON.parse(raw) as Appointment[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveAppointment(appt: Appointment): Promise<Appointment> {
  const all = await listAppointments();
  all.push(appt);
  await fs.writeFile(FILE, JSON.stringify(all, null, 2), "utf8");
  return appt;
}

export async function getAppointment(id: string): Promise<Appointment | undefined> {
  const all = await listAppointments();
  return all.find((a) => a.id === id);
}

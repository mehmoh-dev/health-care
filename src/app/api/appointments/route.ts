import { NextResponse } from "next/server";
import { listAppointments } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Returns all booked appointments (for the admin dashboard). */
export async function GET() {
  const appts = await listAppointments();
  // newest first
  appts.sort((a, b) => b.createdAt - a.createdAt);
  return NextResponse.json({ appointments: appts, total: appts.length });
}

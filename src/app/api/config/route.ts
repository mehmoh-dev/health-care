import { NextResponse } from "next/server";
import { clinic } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public clinic info used by the chat UI (header, emergency call button). */
export async function GET() {
  return NextResponse.json({
    name: clinic.name,
    address: clinic.address,
    phone: clinic.phone,
    emergencyNumber: clinic.emergencyNumber,
  });
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface Appointment {
  id: string;
  createdAt: number;
  channel: string;
  patientName: string;
  patientEmail: string;
  triageLevel: "mild" | "urgent" | "critical";
  triageReasons: string[];
  symptomSummary: string;
  slotLabel: string;
  locationName?: string;
  locationAddress?: string;
  needsAmbulance?: boolean;
  ambulancePhone?: string;
  ambulanceAddress?: string;
  status: string;
  emailSent: boolean;
}

const LEVEL_STYLES: Record<string, string> = {
  mild: "bg-green-100 text-green-800",
  urgent: "bg-orange-100 text-orange-800",
  critical: "bg-red-100 text-red-800",
};

const CHANNEL_ICON: Record<string, string> = {
  web: "🌐",
  whatsapp: "🟢",
  facebook: "🔵",
};

export default function AdminPage() {
  const [appts, setAppts] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/appointments", { cache: "no-store" });
      const data = await res.json();
      setAppts(data.appointments || []);
    } catch {
      setError("Failed to load appointments.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    const t = setInterval(load, 8000); // light polling
    return () => clearInterval(t);
  }, []);

  const counts = {
    total: appts.length,
    urgent: appts.filter((a) => a.triageLevel === "urgent").length,
    critical: appts.filter((a) => a.triageLevel === "critical").length,
    mild: appts.filter((a) => a.triageLevel === "mild").length,
  };

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <header className="mb-8 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Clinic Dashboard</h1>
          <p className="text-sm text-slate-500">Appointments booked through the pre-diagnosis agent</p>
        </div>
        <Link href="/" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-white">
          Back to chat
        </Link>
      </header>

      <div className="mb-8 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard label="Total" value={counts.total} className="text-slate-800" />
        <StatCard label="Mild" value={counts.mild} className="text-green-700" />
        <StatCard label="Urgent" value={counts.urgent} className="text-orange-700" />
        <StatCard label="Critical" value={counts.critical} className="text-red-700" />
      </div>

      {loading ? (
        <p className="text-slate-500">Loading...</p>
      ) : error ? (
        <p className="text-red-600">{error}</p>
      ) : appts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
          No appointments yet. Book one from the chat to see it here.
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Ref</th>
                <th className="px-4 py-3">Patient</th>
                <th className="px-4 py-3">Triage</th>
                <th className="px-4 py-3">Appointment</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Email</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {appts.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{a.id}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-800">{a.patientName}</div>
                    <div className="text-xs text-slate-400">{a.patientEmail}</div>
                    <div className="mt-1 max-w-xs truncate text-xs text-slate-400" title={a.symptomSummary}>
                      {a.symptomSummary}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${LEVEL_STYLES[a.triageLevel]}`}>
                      {a.triageLevel.toUpperCase()}
                    </span>
                    {a.needsAmbulance && (
                      <span
                        className="ml-1 rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800"
                        title={`Ambulance requested${a.ambulanceAddress ? ` - pickup: ${a.ambulanceAddress}` : ""}${a.ambulancePhone ? ` - phone: ${a.ambulancePhone}` : ""}`}
                      >
                        🚑
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{a.slotLabel}</td>
                  <td className="px-4 py-3 text-slate-700">
                    <div className="font-medium">{a.locationName || "—"}</div>
                    {a.locationAddress && <div className="text-xs text-slate-400">{a.locationAddress}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <span title={a.channel}>
                      {CHANNEL_ICON[a.channel] || "•"} {a.channel}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {a.emailSent ? (
                      <span className="text-green-600">Sent</span>
                    ) : (
                      <span className="text-slate-400">Demo</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}

function StatCard({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-1 text-3xl font-bold ${className || ""}`}>{value}</p>
    </div>
  );
}

import Link from "next/link";
import ChatWidget from "@/components/ChatWidget";

const features = [
  {
    title: "Chat-based symptom intake",
    desc: "Patients describe symptoms in plain language. The agent asks dynamic follow-up questions to gather what matters.",
    icon: "💬",
  },
  {
    title: "AI triage: mild / urgent / critical",
    desc: "A clinical rule engine scores each case and routes it appropriately, filtering minor cases from urgent ones.",
    icon: "🩺",
  },
  {
    title: "Instant emergency redirect",
    desc: "Red-flag symptoms (chest pain, stroke signs, severe bleeding) trigger an immediate emergency alert.",
    icon: "🚨",
  },
  {
    title: "Appointment booking + email",
    desc: "Non-emergency cases are offered smart time slots and receive an email confirmation on the spot.",
    icon: "📅",
  },
];

const channels = [
  { name: "Website", note: "This embedded widget", ready: true },
  { name: "WhatsApp", note: "Meta Cloud API webhook", ready: true },
  { name: "Facebook", note: "Messenger webhook", ready: true },
];

export default function Home() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:py-16">
      {/* Nav */}
      <header className="mb-10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded-lg bg-brand-600 font-bold text-white">A</div>
          <span className="text-lg font-semibold text-slate-800">AI Pre-Diagnosis Agent</span>
        </div>
        <Link
          href="/admin"
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-white"
        >
          Clinic dashboard
        </Link>
      </header>

      <div className="grid items-start gap-10 lg:grid-cols-2">
        {/* Left: pitch */}
        <div>
          <span className="inline-block rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-700">
            Healthcare · Patient triage
          </span>
          <h1 className="mt-4 text-4xl font-bold leading-tight text-slate-900 sm:text-5xl">
            Stop clinic overcrowding before it starts.
          </h1>
          <p className="mt-4 text-lg text-slate-600">
            An AI assistant that pre-screens patients through chat, triages symptoms into mild, urgent, or
            critical, redirects emergencies instantly, and books the right appointment with an email confirmation.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {features.map((f) => (
              <div key={f.title} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="text-2xl">{f.icon}</div>
                <h3 className="mt-2 font-semibold text-slate-800">{f.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{f.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-8">
            <p className="text-sm font-semibold text-slate-500">Available across channels</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {channels.map((c) => (
                <div
                  key={c.name}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
                >
                  <span className="h-2 w-2 rounded-full bg-green-500" />
                  <span className="font-medium text-slate-800">{c.name}</span>
                  <span className="text-slate-400">· {c.note}</span>
                </div>
              ))}
            </div>
          </div>

          <p className="mt-8 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Disclaimer: This tool provides triage guidance only and is not a medical diagnosis. In an emergency,
            call your local emergency number immediately.
          </p>
        </div>

        {/* Right: live chat */}
        <div className="lg:sticky lg:top-8">
          <ChatWidget />
          <p className="mt-3 text-center text-xs text-slate-400">
            Try: &quot;I&apos;ve had a fever and cough for 3 days&quot; or &quot;severe chest pain&quot;
          </p>
        </div>
      </div>
    </main>
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Role = "assistant" | "user";
type Level = "mild" | "urgent" | "critical";
type MsgType = "text" | "triage" | "slots" | "locations" | "ambulance" | "appointment" | "emergency";

interface TriageResult {
  level: Level;
  score: number;
  reasons: string[];
}
interface Slot {
  id: string;
  start: string;
  label: string;
}
interface Location {
  id: string;
  name: string;
  area: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
}
interface Appointment {
  id: string;
  slotLabel: string;
  patientEmail: string;
  emailSent: boolean;
  triageLevel: Level;
  locationName: string;
  locationAddress: string;
  needsAmbulance: boolean;
  ambulancePhone?: string;
  ambulanceAddress?: string;
}
interface AgentTurn {
  replies: string[];
  quickReplies?: string[];
  stage: string;
  triage?: TriageResult;
  slots?: Slot[];
  locations?: Location[];
  ambulanceStep?: boolean;
  appointment?: Appointment;
  emergency?: boolean;
}
interface Coords {
  lat: number;
  lng: number;
}
interface UIMessage {
  id: string;
  role: Role;
  type: MsgType;
  ts: number;
  text?: string;
  triage?: TriageResult;
  slots?: Slot[];
  locations?: Location[];
  appointment?: Appointment;
  emergencyNumber?: string;
  ambulanceNumber?: string;
}
interface ClinicConfig {
  name: string;
  address: string;
  phone: string;
  emergencyNumber: string;
}

/** Haversine distance in km between two coordinates. */
function distanceKm(a: Coords, b: Coords): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

const STAGE_STEPS: { key: string; label: string }[] = [
  { key: "intake", label: "Symptoms" },
  { key: "questions", label: "Questions" },
  { key: "triage", label: "Assessment" },
  { key: "booking", label: "Booking" },
  { key: "done", label: "Done" },
];

function stageToStep(stage: string): number {
  switch (stage) {
    case "greeting":
    case "collecting_symptoms":
      return 0;
    case "followup":
      return 1;
    case "triaged":
      return 2;
    case "ask_name":
    case "ask_email":
    case "choose_location":
    case "offer_slots":
    case "ask_ambulance":
    case "ask_ambulance_phone":
    case "ask_ambulance_address":
    case "confirming":
      return 3;
    case "booked":
    case "emergency":
      return 4;
    default:
      return 0;
  }
}

const LEVEL_META: Record<Level, { label: string; badge: string; ring: string; icon: string }> = {
  mild: { label: "Mild", badge: "bg-green-100 text-green-800 border-green-200", ring: "border-green-300", icon: "🟢" },
  urgent: { label: "Urgent", badge: "bg-orange-100 text-orange-800 border-orange-200", ring: "border-orange-300", icon: "🟠" },
  critical: { label: "Critical", badge: "bg-red-100 text-red-800 border-red-200", ring: "border-red-300", icon: "🔴" },
};

let idSeq = 0;
const uid = () => `m${Date.now().toString(36)}${idSeq++}`;
const newSessionId = () => "web-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
const timeOf = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export default function ChatWidget() {
  const [sessionId] = useState(newSessionId);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [stage, setStage] = useState("greeting");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [clinic, setClinic] = useState<ClinicConfig | null>(null);
  const [coords, setCoords] = useState<Coords | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const initialized = useRef(false);
  const geoAsked = useRef(false);

  const requestGeo = useCallback(() => {
    if (geoAsked.current || typeof navigator === "undefined" || !navigator.geolocation) return;
    geoAsked.current = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => {
        /* permission denied or unavailable - fall back to unsorted list */
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 },
    );
  }, []);

  const step = useMemo(() => stageToStep(stage), [stage]);
  const finished = stage === "booked" || stage === "emergency";

  const send = useCallback(
    async (text?: string, opts?: { init?: boolean; reset?: boolean }) => {
      const message = text?.trim();
      if (message) {
        setMessages((m) => [...m, { id: uid(), role: "user", type: "text", text: message, ts: Date.now() }]);
      }
      setQuickReplies([]);
      setLoading(true);

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, message, init: opts?.init, reset: opts?.reset }),
        });
        const turn: AgentTurn = await res.json();
        setStage(turn.stage);

        const additions: UIMessage[] = [];
        for (const reply of turn.replies || []) {
          additions.push({ id: uid(), role: "assistant", type: "text", text: reply, ts: Date.now() });
        }
        if (turn.emergency) {
          additions.push({
            id: uid(),
            role: "assistant",
            type: "emergency",
            ts: Date.now(),
            triage: turn.triage,
            emergencyNumber: clinic?.emergencyNumber ?? "1122",
          });
        } else if (turn.appointment) {
          additions.push({ id: uid(), role: "assistant", type: "appointment", ts: Date.now(), appointment: turn.appointment });
        } else if (turn.locations && turn.locations.length) {
          additions.push({ id: uid(), role: "assistant", type: "locations", ts: Date.now(), locations: turn.locations });
          requestGeo();
        } else if (turn.ambulanceStep) {
          additions.push({
            id: uid(),
            role: "assistant",
            type: "ambulance",
            ts: Date.now(),
            ambulanceNumber: clinic?.emergencyNumber ?? "1122",
          });
        } else if (turn.slots && turn.slots.length) {
          additions.push({ id: uid(), role: "assistant", type: "slots", ts: Date.now(), slots: turn.slots });
        } else if (turn.triage && turn.stage === "triaged") {
          additions.push({ id: uid(), role: "assistant", type: "triage", ts: Date.now(), triage: turn.triage });
        }

        setMessages((m) => [...m, ...additions]);
        // Rich cards (slots, locations, ambulance) replace quick-reply chips for that turn.
        const hasCard =
          (turn.slots && turn.slots.length) || (turn.locations && turn.locations.length) || turn.ambulanceStep;
        setQuickReplies(hasCard ? [] : turn.quickReplies || []);
      } catch {
        setMessages((m) => [
          ...m,
          { id: uid(), role: "assistant", type: "text", text: "Sorry, something went wrong. Please try again.", ts: Date.now() },
        ]);
      } finally {
        setLoading(false);
      }
    },
    [sessionId, clinic, requestGeo],
  );

  // Load clinic config once.
  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then(setClinic)
      .catch(() => setClinic({ name: "Care Clinic", address: "", phone: "", emergencyNumber: "1122" }));
  }, []);

  // Kick off greeting once.
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    void send(undefined, { init: true });
  }, [send]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    const t = input;
    setInput("");
    if (t.trim()) void send(t);
  }

  function restart() {
    setMessages([]);
    setStage("greeting");
    void send(undefined, { reset: true, init: true });
    inputRef.current?.focus();
  }

  function onQuick(q: string) {
    if (loading) return;
    if (q.toLowerCase() === "restart") return restart();
    void send(q);
  }

  return (
    <div className="flex h-[640px] max-h-[85vh] w-full flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
      {/* Header */}
      <div className="bg-gradient-to-r from-brand-700 to-brand-500 px-5 py-4 text-white">
        <div className="flex items-center gap-3">
          <div className="relative grid h-11 w-11 place-items-center rounded-full bg-white/20 text-xl">
            🩺
            <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-brand-600 bg-green-400" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold leading-tight">{clinic?.name ?? "Pre-Diagnosis Assistant"}</p>
            <p className="text-xs text-white/80">AI triage assistant · replies instantly</p>
          </div>
          {clinic?.emergencyNumber && (
            <a
              href={`tel:${clinic.emergencyNumber}`}
              className="flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold backdrop-blur transition hover:bg-white/25"
              title="Call emergency services"
            >
              <PhoneIcon /> Emergency
            </a>
          )}
        </div>

        {/* Progress steps */}
        <div className="mt-4 flex items-center gap-1.5">
          {STAGE_STEPS.map((s, i) => (
            <div key={s.key} className="flex flex-1 flex-col items-center gap-1">
              <div className={`h-1 w-full rounded-full transition-colors ${i <= step ? "bg-white" : "bg-white/25"}`} />
              <span className={`text-[10px] transition-opacity ${i <= step ? "opacity-100" : "opacity-50"}`}>{s.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Messages */}
      <div ref={scrollRef} className="chat-scroll flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4">
        {messages.map((m) => (
          <MessageRow
            key={m.id}
            m={m}
            clinic={clinic}
            coords={coords}
            onPick={(label) => onQuick(label)}
            disabled={loading}
          />
        ))}
        {loading && <TypingIndicator />}
      </div>

      {/* Quick replies */}
      {quickReplies.length > 0 && !loading && (
        <div className="flex flex-wrap gap-2 border-t border-slate-100 bg-white px-4 py-3">
          {quickReplies.map((q) => (
            <button
              key={q}
              onClick={() => onQuick(q)}
              className="rounded-full border border-brand-300 bg-brand-50 px-3.5 py-1.5 text-sm font-medium text-brand-700 transition hover:bg-brand-100 active:scale-95"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input */}
      <form onSubmit={onSubmit} className="flex items-center gap-2 border-t border-slate-200 bg-white p-3">
        {finished ? (
          <button
            type="button"
            onClick={restart}
            className="flex-1 rounded-full bg-brand-600 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-700"
          >
            Start a new assessment
          </button>
        ) : (
          <>
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Describe your symptoms..."
              disabled={loading}
              className="flex-1 rounded-full border border-slate-300 px-4 py-2.5 text-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-600 text-white transition hover:bg-brand-700 active:scale-95 disabled:opacity-40"
              aria-label="Send message"
            >
              <SendIcon />
            </button>
          </>
        )}
      </form>
    </div>
  );
}

/* ------------------------------- sub-parts ------------------------------- */

function MessageRow({
  m,
  clinic,
  coords,
  onPick,
  disabled,
}: {
  m: UIMessage;
  clinic: ClinicConfig | null;
  coords: Coords | null;
  onPick: (label: string) => void;
  disabled: boolean;
}) {
  if (m.type === "emergency") return <EmergencyCard triage={m.triage} number={m.emergencyNumber ?? clinic?.emergencyNumber ?? "1122"} />;
  if (m.type === "triage" && m.triage) return <TriageCard triage={m.triage} />;
  if (m.type === "slots" && m.slots) return <SlotPicker slots={m.slots} onSlot={onPick} disabled={disabled} />;
  if (m.type === "locations" && m.locations)
    return <LocationPicker locations={m.locations} coords={coords} onPick={onPick} disabled={disabled} />;
  if (m.type === "ambulance")
    return <AmbulancePrompt number={m.ambulanceNumber ?? clinic?.emergencyNumber ?? "1122"} onPick={onPick} disabled={disabled} />;
  if (m.type === "appointment" && m.appointment) return <AppointmentCard appt={m.appointment} clinic={clinic} />;

  const isUser = m.role === "user";
  return (
    <div className={`flex items-end gap-2 ${isUser ? "justify-end" : "justify-start"}`}>
      {!isUser && <Avatar />}
      <div className={`flex max-w-[80%] flex-col ${isUser ? "items-end" : "items-start"}`}>
        <div
          className={`whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm shadow-sm animate-fade-in-up ${
            isUser ? "rounded-br-md bg-brand-600 text-white" : "rounded-bl-md border border-slate-200 bg-white text-slate-800"
          }`}
        >
          {m.text}
        </div>
        <span className="mt-1 px-1 text-[10px] text-slate-400">{timeOf(m.ts)}</span>
      </div>
    </div>
  );
}

function TriageCard({ triage }: { triage: TriageResult }) {
  const meta = LEVEL_META[triage.level];
  return (
    <div className={`flex items-start gap-2 animate-fade-in-up`}>
      <Avatar />
      <div className={`w-[85%] rounded-2xl rounded-bl-md border bg-white p-4 shadow-sm ${meta.ring}`}>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-700">Assessment</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.badge}`}>
            {meta.icon} {meta.label.toUpperCase()}
          </span>
        </div>
        <ul className="mt-3 space-y-1.5">
          {triage.reasons.map((r, i) => (
            <li key={i} className="flex items-start gap-2 text-sm text-slate-600">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
              {r}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function EmergencyCard({ triage, number }: { triage?: TriageResult; number: string }) {
  return (
    <div className="animate-fade-in-up rounded-2xl border-2 border-red-300 bg-red-50 p-4 shadow-sm">
      <div className="flex items-center gap-2 text-red-700">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-red-600 text-lg text-white">!</span>
        <p className="font-bold">Possible medical emergency</p>
      </div>
      {triage?.reasons?.[0] && <p className="mt-2 text-sm text-red-700">{triage.reasons[0]}</p>}
      <p className="mt-2 text-sm text-red-700">
        Please seek immediate care. Do not wait for an appointment.
      </p>
      <a
        href={`tel:${number}`}
        className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-red-600 py-3 font-semibold text-white transition hover:bg-red-700"
      >
        <PhoneIcon /> Call {number} now
      </a>
    </div>
  );
}

function SlotPicker({ slots, onSlot, disabled }: { slots: Slot[]; onSlot: (label: string) => void; disabled: boolean }) {
  return (
    <div className="flex items-start gap-2 animate-fade-in-up">
      <Avatar />
      <div className="w-[85%] rounded-2xl rounded-bl-md border border-slate-200 bg-white p-3 shadow-sm">
        <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Available times</p>
        <div className="grid grid-cols-2 gap-2">
          {slots.map((s) => (
            <button
              key={s.id}
              onClick={() => onSlot(s.label)}
              disabled={disabled}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition hover:border-brand-400 hover:bg-brand-50 active:scale-95 disabled:opacity-50"
            >
              <CalendarIcon />
              <span className="mt-1 block leading-tight">{s.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function LocationPicker({
  locations,
  coords,
  onPick,
  disabled,
}: {
  locations: Location[];
  coords: Coords | null;
  onPick: (label: string) => void;
  disabled: boolean;
}) {
  const ranked = coords
    ? [...locations]
        .map((l) => ({ ...l, dist: distanceKm(coords, { lat: l.lat, lng: l.lng }) }))
        .sort((a, b) => a.dist - b.dist)
    : locations.map((l) => ({ ...l, dist: undefined as number | undefined }));

  return (
    <div className="flex items-start gap-2 animate-fade-in-up">
      <Avatar />
      <div className="w-[88%] rounded-2xl rounded-bl-md border border-slate-200 bg-white p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between px-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Choose a clinic</p>
          {coords && <span className="text-[10px] font-medium text-brand-600">Sorted by nearest to you</span>}
        </div>
        <div className="space-y-2">
          {ranked.map((l, i) => (
            <button
              key={l.id}
              onClick={() => onPick(l.area)}
              disabled={disabled}
              className="flex w-full items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left transition hover:border-brand-400 hover:bg-brand-50 active:scale-[0.98] disabled:opacity-50"
            >
              <span className="mt-0.5 text-brand-500">
                <PinIcon />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold text-slate-800">{l.area}</span>
                  {i === 0 && coords && (
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">Nearest</span>
                  )}
                </span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">{l.address}</span>
              </span>
              {typeof l.dist === "number" && (
                <span className="shrink-0 self-center text-xs font-semibold text-slate-500">
                  ~{l.dist < 10 ? l.dist.toFixed(1) : Math.round(l.dist)} km
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function AmbulancePrompt({
  number,
  onPick,
  disabled,
}: {
  number: string;
  onPick: (label: string) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-start gap-2 animate-fade-in-up">
      <Avatar />
      <div className="w-[85%] rounded-2xl rounded-bl-md border border-amber-200 bg-amber-50 p-4 shadow-sm">
        <div className="flex items-center gap-2 text-amber-800">
          <AmbulanceIcon />
          <span className="font-semibold">Need transport?</span>
        </div>
        <p className="mt-2 text-sm text-amber-800">
          Do you need us to arrange an ambulance or medical transport to the clinic?
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <button
            onClick={() => onPick("Yes, I need an ambulance")}
            disabled={disabled}
            className="flex-1 rounded-xl bg-amber-600 py-2.5 text-sm font-semibold text-white transition hover:bg-amber-700 active:scale-95 disabled:opacity-50"
          >
            Yes, I need an ambulance
          </button>
          <button
            onClick={() => onPick("No, I can travel")}
            disabled={disabled}
            className="flex-1 rounded-xl border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-95 disabled:opacity-50"
          >
            No, I can travel
          </button>
        </div>
        <a href={`tel:${number}`} className="mt-2 block text-center text-xs font-medium text-amber-700 underline">
          Or call {number} directly
        </a>
      </div>
    </div>
  );
}

function AppointmentCard({ appt, clinic }: { appt: Appointment; clinic: ClinicConfig | null }) {
  const meta = LEVEL_META[appt.triageLevel];
  return (
    <div className="flex items-start gap-2 animate-fade-in-up">
      <Avatar />
      <div className="w-[85%] overflow-hidden rounded-2xl rounded-bl-md border border-green-200 bg-white shadow-sm">
        <div className="flex items-center gap-2 bg-green-50 px-4 py-2.5 text-green-800">
          <CheckIcon /> <span className="font-semibold">Appointment confirmed</span>
        </div>
        <div className="space-y-2 p-4 text-sm">
          <Row label="Reference" value={<span className="font-mono">{appt.id}</span>} />
          <Row label="When" value={<strong>{appt.slotLabel}</strong>} />
          <Row label="Triage" value={<span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${meta.badge}`}>{meta.label.toUpperCase()}</span>} />
          <Row
            label="Location"
            value={
              <span className="text-right">
                <strong>{appt.locationName}</strong>
                <br />
                <span className="text-xs text-slate-400">{appt.locationAddress}</span>
              </span>
            }
          />
          {appt.needsAmbulance && (
            <Row
              label="Ambulance"
              value={
                <span className="text-right">
                  <span className="font-semibold text-amber-600">Requested</span>
                  {appt.ambulanceAddress && <span className="block text-xs text-slate-400">Pickup: {appt.ambulanceAddress}</span>}
                  {appt.ambulancePhone && <span className="block text-xs text-slate-400">Phone: {appt.ambulancePhone}</span>}
                </span>
              }
            />
          )}
          <Row
            label="Confirmation"
            value={appt.emailSent ? <span className="text-green-600">Emailed to {appt.patientEmail}</span> : <span className="text-slate-500">Sent to {appt.patientEmail} (demo mode)</span>}
          />
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-slate-400">{label}</span>
      <span className="text-right text-slate-700">{value}</span>
    </div>
  );
}

function Avatar() {
  return <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-100 text-sm">🩺</div>;
}

function TypingIndicator() {
  return (
    <div className="flex items-end gap-2">
      <Avatar />
      <div className="flex gap-1 rounded-2xl rounded-bl-md border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.3s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400 [animation-delay:-0.15s]" />
        <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" />
      </div>
    </div>
  );
}

/* --------------------------------- icons --------------------------------- */

function SendIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M22 2 11 13" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M22 2 15 22l-4-9-9-4 20-7Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function PhoneIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path
        d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92Z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-brand-500">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" strokeLinecap="round" />
    </svg>
  );
}
function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="m20 6-11 11-5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function PinIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}
function AmbulanceIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M8 3h8l2 5h2a1 1 0 0 1 1 1v6h-2M2 9v7h2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2 9h14v7H9M12 5v2M11 6h2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="6.5" cy="16.5" r="2" />
      <circle cx="17.5" cy="16.5" r="2" />
    </svg>
  );
}

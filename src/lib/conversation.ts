import type { AgentTurn, Appointment, Session } from "./types";
import { clinic } from "./config";
import {
  computeTriage,
  detectCategories,
  detectRedFlag,
  findFollowUp,
  getCategory,
  nextFollowUp,
} from "./triage";
import { generateSlots } from "./slots";
import { saveAppointment } from "./store";
import { sendConfirmationEmail } from "./email";
import { analyzeSymptoms, humanize } from "./llm";
import { getLocation, getLocations, matchLocation } from "./locations";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Greeting turn used when a fresh conversation starts. */
export async function greeting(session: Session): Promise<AgentTurn> {
  session.stage = "collecting_symptoms";
  const intro = await humanize(
    `Hi, I'm the ${clinic.name} pre-diagnosis assistant. I can help assess your symptoms and book the right appointment.`,
    "This is the opening greeting of a clinic intake chat.",
  );
  return {
    replies: [
      intro,
      "To start, what symptoms are you experiencing today? Please describe them in your own words.",
    ],
    quickReplies: ["Fever", "Cough & cold", "Headache", "Stomach pain"],
    stage: session.stage,
  };
}

/**
 * Core state machine. Processes one user message, mutates the session,
 * and returns the agent's turn. Side effects (booking + email) happen
 * here when the flow reaches confirmation.
 */
export async function processMessage(
  session: Session,
  userText: string,
  now: Date = new Date(),
): Promise<AgentTurn> {
  const text = userText.trim();

  // Global commands available at any stage.
  if (/^(restart|start over|reset)$/i.test(text)) {
    resetConversation(session);
    return greeting(session);
  }

  switch (session.stage) {
    case "greeting":
      // No symptoms captured yet: treat this message as the description.
      session.stage = "collecting_symptoms";
      return handleSymptoms(session, text, now);

    case "collecting_symptoms":
      return handleSymptoms(session, text, now);

    case "followup":
      return handleFollowUp(session, text, now);

    case "triaged":
      return handleBookingDecision(session, text, now);

    case "ask_name":
      return handleName(session, text);

    case "ask_email":
      return handleEmail(session, text, now);

    case "choose_location":
      return handleLocation(session, text, now);

    case "offer_slots":
      return handleSlotSelection(session, text);

    case "ask_ambulance":
      return handleAmbulance(session, text);

    case "ask_ambulance_phone":
      return handleAmbulancePhone(session, text);

    case "ask_ambulance_address":
      return handleAmbulanceAddress(session, text);

    case "booked":
    case "emergency":
      return {
        replies: [
          "Your session is complete. If you have new symptoms, type \"restart\" to begin a fresh assessment.",
        ],
        quickReplies: ["Restart"],
        stage: session.stage,
      };

    default:
      return greeting(session);
  }
}

// ---------------------------------------------------------------------------
// Stage handlers
// ---------------------------------------------------------------------------

async function handleSymptoms(session: Session, text: string, now: Date): Promise<AgentTurn> {
  session.symptomText = [session.symptomText, text].filter(Boolean).join(". ");
  maybeCaptureAge(session, text);

  // 1) Fast, deterministic rule check.
  const redFlag = detectRedFlag(session.symptomText);
  if (redFlag) return emergencyTurn(session, redFlag);

  // 2) LLM augmentation: catch emergencies the rules miss (burns, poisoning,
  //    atypical phrasing) straight from the free-text chat.
  const analysis = await analyzeSymptoms(session.symptomText);
  if (analysis && (analysis.emergency || analysis.level === "critical")) {
    return emergencyTurn(session, analysis.condition, analysis.rationale ? [analysis.rationale] : []);
  }
  if (analysis?.level === "urgent") session.llmLevel = "urgent";

  session.categories = mergeCategories(detectCategories(session.symptomText), analysis?.categories);

  const fu = nextFollowUp(session.categories, session.askedFollowUps);
  if (!fu) {
    return finishTriage(session, now);
  }

  session.stage = "followup";
  session.pendingFollowUpKey = fu.key;
  session.askedFollowUps.push(fu.key);

  const catLabels = session.categories.map((c) => getCategory(c)?.label).filter(Boolean).join(", ");
  const ack = await humanize(
    `Thanks for sharing. It sounds like this may relate to: ${catLabels}. Let me ask a few quick questions.`,
    "Acknowledge the patient's symptoms before asking follow-up questions.",
  );
  return {
    replies: [ack, fu.question],
    quickReplies: fu.options,
    stage: session.stage,
  };
}

async function handleFollowUp(session: Session, text: string, now: Date): Promise<AgentTurn> {
  const pendingKey = session.pendingFollowUpKey;
  const pendingFu = pendingKey ? findFollowUp(pendingKey) : undefined;
  if (pendingKey) {
    session.answers[pendingKey] = text;
    session.pendingFollowUpKey = undefined;
  }

  // Only scan free-text the patient types for red flags. Canned quick-reply
  // selections (e.g. "No trouble breathing") must never trigger a false
  // emergency; those are escalated via the structured scoring engine instead.
  const isCannedOption = pendingFu?.options?.some((o) => o.toLowerCase() === text.toLowerCase()) ?? false;
  if (!isCannedOption) {
    const redFlag = detectRedFlag(text);
    if (redFlag) return emergencyTurn(session, redFlag);

    // Free-text answers can also reveal an emergency the rules miss.
    const analysis = await analyzeSymptoms(text);
    if (analysis && (analysis.emergency || analysis.level === "critical")) {
      return emergencyTurn(session, analysis.condition, analysis.rationale ? [analysis.rationale] : []);
    }
    if (analysis?.level === "urgent") session.llmLevel = "urgent";
  }

  const fu = nextFollowUp(session.categories, session.askedFollowUps);
  if (!fu) {
    return finishTriage(session, now);
  }

  session.pendingFollowUpKey = fu.key;
  session.askedFollowUps.push(fu.key);
  return {
    replies: [fu.question],
    quickReplies: fu.options,
    stage: session.stage,
  };
}

async function finishTriage(session: Session, now: Date): Promise<AgentTurn> {
  const triage = computeTriage({
    symptomText: session.symptomText,
    categories: session.categories,
    answers: session.answers,
    age: session.patient.age,
  });

  // Use the LLM suggestion as a safety floor: never downgrade the rules,
  // but let the LLM bump a mild case to urgent when it saw more concern.
  if (triage.level === "mild" && session.llmLevel === "urgent") {
    triage.level = "urgent";
    triage.reasons.push("AI assessment flagged this as urgent");
    triage.advice = "Your symptoms should be seen soon. I recommend booking the earliest available appointment.";
  }

  session.triage = triage;

  if (triage.level === "critical") {
    return emergencyTurn(session, triage.redFlag ?? "urgent warning signs", triage.reasons);
  }

  session.stage = "triaged";
  const badge = triage.level === "urgent" ? "URGENT" : "MILD";
  const advice = await humanize(triage.advice, "Explain the triage outcome kindly to the patient.");

  return {
    replies: [
      `Based on what you've told me, this looks like a ${badge} case.`,
      advice,
      "Would you like me to book an appointment for you now?",
    ],
    quickReplies: ["Yes, book it", "No, thanks"],
    stage: session.stage,
    triage,
  };
}

async function handleBookingDecision(session: Session, text: string, now: Date): Promise<AgentTurn> {
  if (/\b(yes|yeah|yep|sure|ok|okay|book|please)\b/i.test(text)) {
    session.stage = "ask_name";
    return { replies: ["Great. What's your full name?"], stage: session.stage };
  }
  if (/\b(no|nope|not now|later)\b/i.test(text)) {
    session.stage = "booked";
    return {
      replies: [
        "No problem. Take care, and remember to monitor your symptoms.",
        `If anything worsens, call ${clinic.emergencyNumber} or visit us at ${clinic.address}. Type \"restart\" anytime for a new assessment.`,
      ],
      quickReplies: ["Restart"],
      stage: session.stage,
    };
  }
  return {
    replies: ["Would you like me to book an appointment? Please reply yes or no."],
    quickReplies: ["Yes, book it", "No, thanks"],
    stage: session.stage,
  };
}

function handleName(session: Session, text: string): AgentTurn {
  const name = text.replace(/^(my name is|i am|i'm|it's)\s+/i, "").trim();
  if (name.length < 2) {
    return { replies: ["Please share your full name so we can register the appointment."], stage: session.stage };
  }
  session.patient.name = name;
  session.stage = "ask_email";
  return {
    replies: [`Thanks, ${name.split(" ")[0]}. What email should I send the confirmation to?`],
    stage: session.stage,
  };
}

function handleEmail(session: Session, text: string, now: Date): AgentTurn {
  const email = text.trim();
  if (!EMAIL_RE.test(email)) {
    return {
      replies: ["That doesn't look like a valid email. Please enter a valid address (e.g. name@example.com)."],
      stage: session.stage,
    };
  }
  session.patient.email = email;

  const locations = getLocations();
  session.offeredLocations = locations;
  session.stage = "choose_location";

  return {
    replies: [
      "Which clinic location works best for you? The one nearest to you is a good choice.",
      "Pick a branch:",
    ],
    quickReplies: locations.map((l) => l.area),
    locations,
    stage: session.stage,
  };
}

function handleLocation(session: Session, text: string, now: Date): AgentTurn {
  const locations = session.offeredLocations.length ? session.offeredLocations : getLocations();
  const chosen = matchLocation(text, locations);

  if (!chosen) {
    return {
      replies: ["I didn't catch which branch you'd like. Please choose one of the locations below."],
      quickReplies: locations.map((l) => l.area),
      locations,
      stage: session.stage,
    };
  }

  session.selectedLocationId = chosen.id;

  const level = session.triage?.level === "critical" ? "urgent" : session.triage?.level ?? "mild";
  const slots = generateSlots(level, 4, now);
  session.offeredSlots = slots;
  session.stage = "offer_slots";

  return {
    replies: [
      `Great - ${chosen.name}, ${chosen.address}.`,
      level === "urgent"
        ? "Because this is urgent, here are the earliest available slots:"
        : "Here are the next available appointment slots:",
      "Please pick a time:",
    ],
    quickReplies: slots.map((s) => s.label),
    slots,
    stage: session.stage,
  };
}

async function handleSlotSelection(session: Session, text: string): Promise<AgentTurn> {
  const slots = session.offeredSlots;
  let chosen = slots.find((s) => s.label.toLowerCase() === text.toLowerCase());

  // Allow picking by number ("1", "option 2", "the first one").
  if (!chosen) {
    const numMatch = text.match(/\b([1-9])\b/);
    if (numMatch) {
      const idx = parseInt(numMatch[1], 10) - 1;
      if (idx >= 0 && idx < slots.length) chosen = slots[idx];
    }
  }
  // Loose contains match.
  if (!chosen) {
    chosen = slots.find((s) => s.label.toLowerCase().includes(text.toLowerCase()) && text.length > 2);
  }

  if (!chosen) {
    return {
      replies: ["I didn't catch which slot you'd like. Please pick one of the options below."],
      quickReplies: slots.map((s) => s.label),
      slots,
      stage: session.stage,
    };
  }

  // Hold the slot but don't book yet - we ask about ambulance transport first,
  // then finalise the booking and send the email.
  session.selectedSlotId = chosen.id;
  session.stage = "ask_ambulance";

  return {
    replies: [
      `Got it - ${chosen.label}.`,
      "One last thing before I confirm: do you need us to arrange an ambulance or medical transport to the clinic?",
    ],
    quickReplies: ["No, I can travel", "Yes, I need an ambulance"],
    ambulanceStep: true,
    stage: session.stage,
  };
}

async function handleAmbulance(session: Session, text: string): Promise<AgentTurn> {
  const yes = /\b(yes|yeah|yep|need|please|ambulance|transport)\b/i.test(text);
  const no = /\b(no|nope|not|i can|travel|myself|fine)\b/i.test(text);

  if (!yes && !no) {
    return {
      replies: ["Please let me know: do you need an ambulance? Reply yes or no."],
      quickReplies: ["No, I can travel", "Yes, I need an ambulance"],
      ambulanceStep: true,
      stage: session.stage,
    };
  }

  session.needsAmbulance = yes && !no;

  // Ambulance requested -> collect a callback number and pickup address
  // before confirming, so the details can go into the email.
  if (session.needsAmbulance) {
    session.stage = "ask_ambulance_phone";
    return {
      replies: [
        "Okay, I'll arrange transport. What's the best phone number for the ambulance team to reach you?",
      ],
      stage: session.stage,
    };
  }

  return finalizeBooking(session);
}

function handleAmbulancePhone(session: Session, text: string): AgentTurn {
  const phone = text.trim();
  if (!isValidPhone(phone)) {
    return {
      replies: ["That doesn't look like a valid phone number. Please enter one we can reach you on (e.g. +92 300 1234567)."],
      stage: session.stage,
    };
  }
  session.ambulancePhone = phone;
  session.stage = "ask_ambulance_address";
  return {
    replies: ["Thanks. What's the exact pickup address for the ambulance? Please include area and any landmark."],
    stage: session.stage,
  };
}

async function handleAmbulanceAddress(session: Session, text: string): Promise<AgentTurn> {
  const address = text.trim();
  if (address.length < 5) {
    return {
      replies: ["Please share a complete pickup address so the ambulance can reach you quickly."],
      stage: session.stage,
    };
  }
  session.ambulanceAddress = address;
  return finalizeBooking(session);
}

/** Books the held slot, sends the email, and returns the confirmation turn. */
async function finalizeBooking(session: Session): Promise<AgentTurn> {
  const appointment = await bookAppointment(session, session.selectedSlotId!);
  session.appointmentId = appointment.id;
  session.stage = "booked";

  const emailLine = appointment.emailSent
    ? `A confirmation email is on its way to ${appointment.patientEmail}.`
    : `A confirmation has been generated for ${appointment.patientEmail} (email delivery is in demo mode).`;

  const replies = [
    `You're booked! Appointment reference ${appointment.id}.`,
    `${appointment.slotLabel} at ${appointment.locationName}, ${appointment.locationAddress}.`,
  ];
  if (appointment.needsAmbulance) {
    replies.push(
      `Ambulance arranged. We'll dispatch to: ${appointment.ambulanceAddress} and call you on ${appointment.ambulancePhone}. For immediate dispatch you can also call ${clinic.ambulanceNumber} now.`,
    );
  }
  replies.push(emailLine);
  replies.push(
    `If your symptoms worsen before then, call ${clinic.emergencyNumber} immediately. Type "restart" for a new assessment.`,
  );

  return {
    replies,
    quickReplies: ["Restart"],
    stage: session.stage,
    appointment,
  };
}

function isValidPhone(s: string): boolean {
  const digits = s.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 && /^[+\d(]/.test(s.trim());
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function bookAppointment(session: Session, slotId: string): Promise<Appointment> {
  const slot = session.offeredSlots.find((s) => s.id === slotId)!;
  const triage = session.triage!;
  const location =
    (session.selectedLocationId ? getLocation(session.selectedLocationId) : undefined) ??
    getLocations()[0];
  const appt: Appointment = {
    id: makeRef(),
    createdAt: Date.now(),
    channel: session.channel,
    patientName: session.patient.name || "Unknown",
    patientEmail: session.patient.email || "",
    patientAge: session.patient.age,
    triageLevel: triage.level,
    triageReasons: triage.reasons,
    symptomSummary: summarize(session),
    slotId: slot.id,
    slotStart: slot.start,
    slotLabel: slot.label,
    locationId: location.id,
    locationName: location.name,
    locationAddress: location.address,
    locationPhone: location.phone,
    needsAmbulance: session.needsAmbulance ?? false,
    ambulancePhone: session.ambulancePhone,
    ambulanceAddress: session.ambulanceAddress,
    status: "confirmed",
    emailSent: false,
  };

  // Send the confirmation first so the persisted record reflects the real
  // email status (previously it was always saved as false).
  try {
    appt.emailSent = await sendConfirmationEmail(appt);
  } catch (err) {
    console.error("[email] failed to send confirmation:", (err as Error).message);
    appt.emailSent = false;
  }

  await saveAppointment(appt);
  return appt;
}

function emergencyTurn(session: Session, redFlag: string, extraReasons: string[] = []): AgentTurn {
  session.stage = "emergency";
  session.triage = {
    level: "critical",
    score: 100,
    reasons: [redFlag, ...extraReasons],
    redFlag,
    advice: "Seek emergency care immediately.",
  };
  return {
    replies: [
      `This may be a medical emergency (${redFlag}).`,
      `Please call ${clinic.emergencyNumber} now or go to the nearest emergency room. Do not wait for an appointment.`,
      "If you're with someone, ask them to help you right away.",
    ],
    stage: session.stage,
    triage: session.triage,
    emergency: true,
  };
}

function summarize(session: Session): string {
  const cats = session.categories.map((c) => getCategory(c)?.label).filter(Boolean).join(", ");
  const details = Object.entries(session.answers)
    .map(([k, v]) => `${k}: ${v}`)
    .join("; ");
  return [cats && `Categories: ${cats}`, session.symptomText && `Notes: ${session.symptomText}`, details]
    .filter(Boolean)
    .join(" | ");
}

/** Union rule + LLM categories; drop the "general" catch-all if we have specifics. */
function mergeCategories(ruleCats: string[], llmCats?: string[]): string[] {
  const merged = new Set<string>([...ruleCats, ...(llmCats ?? [])]);
  if (merged.size > 1) merged.delete("general");
  return Array.from(merged);
}

function maybeCaptureAge(session: Session, text: string): void {
  if (typeof session.patient.age === "number") return;
  const m =
    text.match(/\b(\d{1,3})\s*(?:years?\s*old|yo|y\/o|yr)\b/i) ||
    text.match(/\b(?:i am|i'm|aged|age)\s+(\d{1,3})\b/i);
  if (m) {
    const age = parseInt(m[1], 10);
    if (age > 0 && age < 120) session.patient.age = age;
  }
}

function resetConversation(session: Session): void {
  session.stage = "greeting";
  session.symptomText = "";
  session.categories = [];
  session.askedFollowUps = [];
  session.answers = {};
  session.patient = {};
  session.triage = undefined;
  session.pendingFollowUpKey = undefined;
  session.offeredLocations = [];
  session.selectedLocationId = undefined;
  session.offeredSlots = [];
  session.selectedSlotId = undefined;
  session.needsAmbulance = undefined;
  session.ambulancePhone = undefined;
  session.ambulanceAddress = undefined;
  session.appointmentId = undefined;
}

function makeRef(): string {
  const t = Date.now().toString(36).toUpperCase().slice(-5);
  const r = Math.random().toString(36).toUpperCase().slice(2, 5);
  return `APT-${t}${r}`;
}

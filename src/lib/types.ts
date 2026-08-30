// Shared domain types for the AI Pre-Diagnosis Agent.

export type TriageLevel = "mild" | "urgent" | "critical";

export type Channel = "web" | "whatsapp" | "facebook";

export type ChatRole = "assistant" | "user";

export interface ChatMessage {
  role: ChatRole;
  text: string;
  ts: number;
}

/**
 * A single follow-up question the agent can ask, tied to a symptom
 * category. `key` is where the answer is stored on the session.
 */
export interface FollowUp {
  key: string;
  question: string;
  /** Optional canned answers surfaced as quick-reply buttons. */
  options?: string[];
}

export interface TriageResult {
  level: TriageLevel;
  score: number;
  /** Human-readable reasons that drove the decision. */
  reasons: string[];
  /** Matched red-flag phrase, when the case is critical. */
  redFlag?: string;
  advice: string;
}

/** Conversation stages driven by the state machine. */
export type Stage =
  | "greeting"
  | "collecting_symptoms"
  | "followup"
  | "triaged"
  | "ask_name"
  | "ask_email"
  | "choose_location"
  | "offer_slots"
  | "ask_ambulance"
  | "ask_ambulance_phone"
  | "ask_ambulance_address"
  | "confirming"
  | "booked"
  | "emergency";

/** A clinic branch the patient can pick from. */
export interface ClinicLocation {
  id: string;
  name: string;
  address: string;
  area: string;
  phone: string;
  /** Coordinates used to sort branches by proximity to the patient. */
  lat: number;
  lng: number;
}

export interface PatientInfo {
  name?: string;
  email?: string;
  age?: number;
}

export interface Session {
  id: string;
  channel: Channel;
  stage: Stage;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];

  /** Free-text description the patient gave of their symptoms. */
  symptomText: string;
  /** Symptom categories detected from the text. */
  categories: string[];
  /** Follow-up keys already asked (avoids repeats). */
  askedFollowUps: string[];
  /** Answers to follow-up questions, keyed by FollowUp.key. */
  answers: Record<string, string>;

  patient: PatientInfo;
  triage?: TriageResult;

  /** Triage level suggested by the optional LLM layer, used as a floor. */
  llmLevel?: TriageLevel;

  /** Follow-up key we are currently waiting on an answer for. */
  pendingFollowUpKey?: string;
  /** Clinic branches presented to the patient in the current step. */
  offeredLocations: ClinicLocation[];
  /** Branch the patient selected. */
  selectedLocationId?: string;
  /** Slots presented to the patient in the current booking step. */
  offeredSlots: AppointmentSlot[];
  /** Slot the patient selected during booking. */
  selectedSlotId?: string;
  /** Whether the patient asked us to arrange an ambulance. */
  needsAmbulance?: boolean;
  /** Callback phone + pickup address collected when an ambulance is requested. */
  ambulancePhone?: string;
  ambulanceAddress?: string;
  appointmentId?: string;
}

export interface AppointmentSlot {
  id: string;
  /** ISO datetime string. */
  start: string;
  label: string;
}

export interface Appointment {
  id: string;
  createdAt: number;
  channel: Channel;
  patientName: string;
  patientEmail: string;
  patientAge?: number;
  triageLevel: TriageLevel;
  triageReasons: string[];
  symptomSummary: string;
  slotId: string;
  slotStart: string;
  slotLabel: string;
  locationId: string;
  locationName: string;
  locationAddress: string;
  locationPhone: string;
  needsAmbulance: boolean;
  ambulancePhone?: string;
  ambulanceAddress?: string;
  status: "confirmed" | "cancelled";
  emailSent: boolean;
}

/** What the engine returns after processing one user message. */
export interface AgentTurn {
  replies: string[];
  quickReplies?: string[];
  stage: Stage;
  triage?: TriageResult;
  /** Set when a booking was just completed this turn. */
  appointment?: Appointment;
  /** Slots offered this turn, for rich UI rendering. */
  slots?: AppointmentSlot[];
  /** Clinic branches offered this turn (for the location picker). */
  locations?: ClinicLocation[];
  /** True on the ambulance question step so the UI can render it richly. */
  ambulanceStep?: boolean;
  emergency?: boolean;
}

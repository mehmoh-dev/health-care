import type { TriageLevel } from "./types";

/**
 * Optional LLM layer (Gemini or OpenAI).
 *
 * Two capabilities:
 *  1. humanize()        - softens the wording of a message (cosmetic only).
 *  2. analyzeSymptoms() - reads free-text chat and flags emergencies /
 *                         suggests a triage level + symptom categories.
 *
 * SAFETY MODEL: the rule engine is the fast, deterministic first line and
 * still catches known red flags on its own. The LLM AUGMENTS it - if either
 * the rules OR the LLM flag an emergency, we redirect. This raises
 * sensitivity (fewer missed emergencies like burns, poisoning, atypical
 * heart-attack wording) without ever downgrading a rule-detected emergency.
 *
 * With no API key configured, analyzeSymptoms() returns null and the app
 * runs on the rule engine alone.
 */

export type LlmProvider = "gemini" | "openai";

export interface LlmAnalysis {
  emergency: boolean;
  level: TriageLevel;
  /** Short label of the likely concern, e.g. "Possible heart attack". */
  condition: string;
  /** Best-effort symptom category ids (see triage.ts). */
  categories: string[];
  rationale: string;
}

const ALLOWED_CATEGORIES = [
  "fever",
  "respiratory",
  "headache",
  "abdominal",
  "injury",
  "burn",
  "skin",
  "mental",
  "general",
];

const HUMANIZE_PROMPT =
  "You are a warm, concise medical intake assistant for a clinic. " +
  "Rephrase the given assistant message to be empathetic and clear for a patient. " +
  "Keep it under 2 short sentences. Do NOT add medical advice, do NOT diagnose, " +
  "do NOT change the meaning or any question being asked, and keep any safety instructions intact.";

const ANALYSIS_PROMPT =
  "You are a medical triage classifier for a clinic intake chatbot. " +
  "Given a patient's free-text message, decide whether it describes a medical EMERGENCY " +
  "that needs immediate care. Emergencies include (non-exhaustive): heart attack or chest pain, " +
  "stroke signs, severe or uncontrolled bleeding, serious difficulty breathing, anaphylaxis/severe " +
  "allergic reaction, severe/large/chemical/electrical burns, poisoning or overdose, seizure, " +
  "loss of consciousness, major trauma or head injury, suicidal intent or self-harm, and pregnancy emergencies. " +
  "Be conservative: set emergency=true and level='critical' ONLY for genuine emergencies needing immediate attention. " +
  "Use level='urgent' for things that should be seen soon but are not emergencies, and 'mild' for routine issues. " +
  `The 'categories' array must only use ids from this list: ${ALLOWED_CATEGORIES.join(", ")}. ` +
  "This is triage guidance, not a diagnosis. Respond with JSON only.";

/** Resolve which provider to use. Prefers explicit LLM_PROVIDER, else infers from whichever key exists. */
export function resolveProvider(): LlmProvider | null {
  const explicit = (process.env.LLM_PROVIDER || "").toLowerCase();
  if (explicit === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (explicit === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (!explicit) {
    if (process.env.GEMINI_API_KEY) return "gemini";
    if (process.env.OPENAI_API_KEY) return "openai";
  }
  return null;
}

export function llmEnabled(): boolean {
  return resolveProvider() !== null;
}

// ---------------------------------------------------------------------------
// Wording (cosmetic)
// ---------------------------------------------------------------------------

export async function humanize(text: string, context?: string): Promise<string> {
  const provider = resolveProvider();
  if (!provider) return text;
  try {
    const prompt = context ? `${context}\n\nMessage to rephrase: "${text}"` : `Message to rephrase: "${text}"`;
    const out =
      provider === "gemini"
        ? await geminiText(HUMANIZE_PROMPT, prompt, 0.4)
        : await openaiText(HUMANIZE_PROMPT, prompt, 0.4);
    return out?.trim() || text;
  } catch (err) {
    console.warn("[llm] humanize fell back to rule text:", (err as Error).message);
    return text;
  }
}

// ---------------------------------------------------------------------------
// Symptom analysis (emergency detection + triage suggestion)
// ---------------------------------------------------------------------------

export async function analyzeSymptoms(text: string): Promise<LlmAnalysis | null> {
  const provider = resolveProvider();
  if (!provider) return null;
  const trimmed = text.trim();
  if (trimmed.length < 2) return null;

  try {
    const raw =
      provider === "gemini" ? await geminiJson(trimmed) : await openaiJson(trimmed);
    if (!raw) return null;
    return normalize(JSON.parse(raw));
  } catch (err) {
    console.warn("[llm] analyzeSymptoms failed, using rules only:", (err as Error).message);
    return null;
  }
}

function normalize(obj: any): LlmAnalysis {
  const level: TriageLevel =
    obj?.level === "critical" || obj?.level === "urgent" || obj?.level === "mild" ? obj.level : "mild";
  const emergency = Boolean(obj?.emergency) || level === "critical";
  const categories: string[] = Array.isArray(obj?.categories)
    ? obj.categories.filter((c: unknown) => typeof c === "string" && ALLOWED_CATEGORIES.includes(c))
    : [];
  return {
    emergency,
    level: emergency ? "critical" : level,
    condition: typeof obj?.condition === "string" && obj.condition.trim() ? obj.condition.trim() : "Possible medical concern",
    categories,
    rationale: typeof obj?.rationale === "string" ? obj.rationale.trim() : "",
  };
}

// ---------------------------------------------------------------------------
// Provider calls
// ---------------------------------------------------------------------------

async function geminiText(system: string, userPrompt: string, temperature: number): Promise<string | null> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { temperature },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await safeText(res)}`);
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
}

async function geminiJson(userText: string): Promise<string | null> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: ANALYSIS_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: `Patient message: "${userText}"` }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseSchema: {
          type: "object",
          properties: {
            emergency: { type: "boolean" },
            level: { type: "string" }, // expected: mild | urgent | critical (normalized in code)
            condition: { type: "string" },
            categories: { type: "array", items: { type: "string" } },
            rationale: { type: "string" },
          },
          required: ["emergency", "level", "condition"],
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${await safeText(res)}`);
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
}

async function openaiText(system: string, userPrompt: string, temperature: number): Promise<string | null> {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const res = await fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model,
      temperature,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userPrompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await safeText(res)}`);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? null;
}

async function openaiJson(userText: string): Promise<string | null> {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  const res = await fetchWithTimeout("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: ANALYSIS_PROMPT + " Keys: emergency, level, condition, categories, rationale." },
        { role: "user", content: `Patient message: "${userText}"` },
      ],
    }),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await safeText(res)}`);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? null;
}

/** LLM calls are bounded so a slow/hanging provider never stalls a chat turn. */
const LLM_TIMEOUT_MS = 12000;

async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return "<no body>";
  }
}

// Quick check for the Gemini emergency-detection layer.
// Loads .env.local, sends a message to Gemini, and prints the triage JSON.
//
//   node scripts/verify-gemini.mjs "burned my whole arm with boiling oil"
//   node scripts/verify-gemini.mjs "mild sore throat for a day"
//
// Delete this file when you're done; it's a debug helper.

import { readFileSync } from "node:fs";

function loadEnv(path) {
  try {
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (!(m[1] in process.env)) process.env[m[1]] = v;
    }
  } catch {
    console.error(`Could not read ${path}`);
  }
}

loadEnv(".env.local");

const key = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || "gemini-1.5-flash";
const message = process.argv.slice(2).join(" ") || "I have severe chest pain and shortness of breath";

if (!key) {
  console.error("GEMINI_API_KEY is not set in .env.local");
  process.exit(1);
}

const ANALYSIS_PROMPT =
  "You are a medical triage classifier for a clinic intake chatbot. " +
  "Given a patient's free-text message, decide whether it describes a medical EMERGENCY that needs immediate care " +
  "(heart attack/chest pain, stroke, severe bleeding, difficulty breathing, anaphylaxis, severe/chemical/electrical burns, " +
  "poisoning, seizure, loss of consciousness, major trauma, suicidal intent, pregnancy emergencies). " +
  "Be conservative: emergency=true and level='critical' only for genuine emergencies. Respond with JSON only. " +
  "Keys: emergency (bool), level ('mild'|'urgent'|'critical'), condition (short label), categories (array), rationale (one sentence).";

const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

console.log(`Model: ${model}`);
console.log(`Message: "${message}"\n`);

try {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: ANALYSIS_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: `Patient message: "${message}"` }] }],
      generationConfig: { temperature: 0, responseMimeType: "application/json" },
    }),
  });

  if (!res.ok) {
    console.error(`Gemini error ${res.status}:`);
    console.error((await res.text()).slice(0, 500));
    process.exit(1);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  console.log("Gemini triage result:");
  try {
    console.log(JSON.stringify(JSON.parse(text), null, 2));
  } catch {
    console.log(text);
  }
  console.log("\nSUCCESS: Gemini key works and returns structured triage.");
} catch (err) {
  console.error("Request failed:", err.message);
  process.exit(1);
}

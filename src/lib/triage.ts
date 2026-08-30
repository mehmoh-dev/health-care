import type { FollowUp, TriageLevel, TriageResult } from "./types";

/**
 * Rule-based clinical triage engine.
 *
 * This is intentionally deterministic and dependency-free so the demo
 * works with zero API keys. An optional LLM layer (see llm.ts) can be
 * layered on top to soften wording, but the safety-critical decisions
 * (red flags, escalation) always come from these rules.
 *
 * NOTE: This is a triage aid, not a diagnosis. Any red flag routes the
 * patient to emergency services immediately.
 */

// ---------------------------------------------------------------------------
// Red flags -> always CRITICAL, immediate emergency redirect.
// ---------------------------------------------------------------------------

interface RedFlag {
  label: string;
  patterns: RegExp[];
}

const RED_FLAGS: RedFlag[] = [
  {
    label: "Possible heart attack",
    patterns: [
      /\bheart attack\b/i,
      /\bcardiac arrest\b/i,
      /\bmy heart (stopped|is stopping)\b/i,
      /\bchest (pain|pressure|tightness|discomfort)\b/i,
      /\bpain (radiat\w*|spreading) (to|into) (my )?(left )?arm\b/i,
      /\bcrushing chest\b/i,
    ],
  },
  {
    label: "Severe breathing difficulty",
    patterns: [
      /\b(can'?t|cannot|unable to) breath\w*\b/i,
      /\b(severe|difficulty|trouble|struggling) (to )?breath\w*\b/i,
      /\bgasping for (air|breath)\b/i,
      /\bshortness of breath\b/i,
      /\bchoking\b/i,
    ],
  },
  {
    label: "Possible stroke",
    patterns: [
      /\bface (droop\w*|drooping)\b/i,
      /\bslurred speech\b/i,
      /\b(sudden )?(numbness|weakness) (on )?one side\b/i,
      /\bcan'?t (move|feel) (my )?(arm|leg|face)\b/i,
      /\bstroke\b/i,
    ],
  },
  {
    label: "Severe / uncontrolled bleeding",
    patterns: [
      /\b(severe|heavy|uncontroll\w+|won'?t stop) bleed\w*\b/i,
      /\bbleeding (a lot|heavily|non[- ]?stop|out)\b/i,
    ],
  },
  {
    label: "Coughing or vomiting blood",
    patterns: [/\b(cough\w*|vomit\w*|throwing up) (up )?blood\b/i, /\bblood in (my )?(vomit|stool)\b/i],
  },
  {
    label: "Loss of consciousness / unresponsive",
    patterns: [
      /\b(unconscious|unresponsive|passed out|passing out|fainted|fainting|blacked out|collapsed)\b/i,
      /\bnot (waking|responding)\b/i,
    ],
  },
  {
    label: "Seizure",
    patterns: [/\bseizure\b/i, /\bconvuls\w*\b/i, /\bfit\b(?! and (fine|well))/i],
  },
  {
    label: "Severe allergic reaction (anaphylaxis)",
    patterns: [
      /\banaphyla\w*\b/i,
      /\b(throat|tongue) (swelling|closing|swollen)\b/i,
      /\bcan'?t swallow\b/i,
    ],
  },
  {
    label: "Serious head injury",
    patterns: [/\bhead injury\b/i, /\bhit (my )?head\b.*(vomit|unconscious|confus)/i, /\bskull\b/i],
  },
  {
    label: "Poisoning or overdose",
    patterns: [/\b(overdose|poison\w*)\b/i, /\bswallowed (chemical|bleach|pills)\b/i],
  },
  {
    label: "Mental health emergency",
    patterns: [
      /\b(suicid\w*|kill myself|end my life|self[- ]?harm|hurt myself)\b/i,
      /\bwant to die\b/i,
    ],
  },
  {
    label: "Pregnancy emergency",
    patterns: [/\bpregnan\w*\b.*(bleed|severe pain|cramp)/i, /\bwater broke\b/i],
  },
  {
    label: "Severe burn (large, deep, chemical, or electrical)",
    patterns: [
      /\b(severe|serious|major|large|deep|third[- ]?degree|3rd[- ]?degree) burn/i,
      /\b(chemical|electrical|electric) burn/i,
      /\bburn\w* (all over|on (my )?face|to (my )?face)\b/i,
      /\bburn(ed|t) my (whole|entire|face|hand off)\b/i,
    ],
  },
];

// ---------------------------------------------------------------------------
// Symptom categories -> drive dynamic follow-up questions + base severity.
// ---------------------------------------------------------------------------

export interface SymptomCategory {
  id: string;
  label: string;
  patterns: RegExp[];
  base: number; // baseline contribution to the urgency score
  followUps: FollowUp[];
}

const DURATION_FU: FollowUp = {
  key: "duration",
  question: "How long have you had these symptoms?",
  options: ["Less than a day", "1-3 days", "4-7 days", "More than a week"],
};

const SEVERITY_FU: FollowUp = {
  key: "severity",
  question: "On a scale of 1 to 10, how severe is it right now?",
  options: ["1-3 (mild)", "4-6 (moderate)", "7-8 (severe)", "9-10 (worst ever)"],
};

export const SYMPTOM_CATEGORIES: SymptomCategory[] = [
  {
    id: "fever",
    label: "Fever / flu",
    patterns: [/\bfever\b/i, /\btemperature\b/i, /\bchills\b/i, /\bflu\b/i, /\bhigh temp\b/i],
    base: 2,
    followUps: [
      DURATION_FU,
      {
        key: "fever_temp",
        question: "Do you know your temperature? Roughly how high is the fever?",
        options: ["Under 38C / 100F", "38-39C / 100-102F", "Over 39C / 102F", "Not sure"],
      },
      {
        key: "fever_assoc",
        question: "Any of these along with the fever?",
        options: ["Rash", "Stiff neck", "Confusion", "Just fever/aches", "Breathing trouble"],
      },
    ],
  },
  {
    id: "respiratory",
    label: "Cough / cold / respiratory",
    patterns: [/\bcough\b/i, /\bcold\b/i, /\bsore throat\b/i, /\bsneez\w*\b/i, /\brunny nose\b/i, /\bcongest\w*\b/i],
    base: 1,
    followUps: [
      DURATION_FU,
      {
        key: "resp_breathing",
        question: "Are you having any trouble breathing or chest tightness?",
        options: ["No trouble breathing", "A little", "Yes, noticeable", "Yes, severe"],
      },
    ],
  },
  {
    id: "headache",
    label: "Headache",
    patterns: [/\bheadache\b/i, /\bmigraine\b/i, /\bhead hurts\b/i],
    base: 2,
    followUps: [
      DURATION_FU,
      SEVERITY_FU,
      {
        key: "headache_assoc",
        question: "Any of these with the headache?",
        options: ["Vision changes", "Vomiting", "Stiff neck", "Sensitivity to light", "None of these"],
      },
    ],
  },
  {
    id: "abdominal",
    label: "Abdominal / stomach pain",
    patterns: [/\bstomach\b/i, /\babdominal\b/i, /\bbelly\b/i, /\btummy\b/i, /\bnausea\b/i, /\bvomit\w*\b/i, /\bdiarr\w*\b/i],
    base: 2,
    followUps: [
      DURATION_FU,
      SEVERITY_FU,
      {
        key: "abdo_assoc",
        question: "Do you also have any of these?",
        options: ["Blood in stool", "Cannot keep fluids down", "High fever", "Just pain/nausea"],
      },
    ],
  },
  {
    id: "injury",
    label: "Injury / pain",
    patterns: [/\binjur\w*\b/i, /\bsprain\w*\b/i, /\bcut\b/i, /\bwound\b/i, /\bbroken\b/i, /\bfracture\b/i, /\bfell\b/i, /\btwisted\b/i],
    base: 2,
    followUps: [
      SEVERITY_FU,
      {
        key: "injury_type",
        question: "Can you describe the injury?",
        options: ["Minor cut/bruise", "Deep cut", "Can't move/bear weight", "Possible broken bone"],
      },
    ],
  },
  {
    id: "burn",
    label: "Burn / scald",
    patterns: [/\bburn\b/i, /\bburnt\b/i, /\bburned\b/i, /\bscald\w*\b/i],
    base: 3,
    followUps: [
      {
        key: "burn_size",
        question: "How large is the burn, and where on the body?",
        options: ["Small (coin-size)", "Palm-size", "Large area", "Face / hands / genitals"],
      },
      {
        key: "burn_look",
        question: "What does the burn look like?",
        options: ["Red, no blisters", "Blisters", "White or charred skin", "Chemical / electrical cause"],
      },
    ],
  },
  {
    id: "skin",
    label: "Skin / rash",
    patterns: [/\brash\b/i, /\bitch\w*\b/i, /\bhives\b/i, /\bskin\b/i, /\bswelling\b/i],
    base: 1,
    followUps: [
      DURATION_FU,
      {
        key: "skin_spread",
        question: "Is it spreading quickly, or accompanied by any breathing/swelling issues?",
        options: ["Localized, stable", "Slowly spreading", "Spreading fast", "With swelling/breathing issue"],
      },
    ],
  },
  {
    id: "mental",
    label: "Mental health / stress",
    patterns: [/\banxi\w*\b/i, /\bdepress\w*\b/i, /\bstress\w*\b/i, /\bpanic\b/i, /\bcan'?t sleep\b/i, /\binsomnia\b/i],
    base: 2,
    followUps: [
      DURATION_FU,
      {
        key: "mental_impact",
        question: "How much is this affecting your daily life?",
        options: ["A little", "Moderately", "A lot", "I feel unsafe"],
      },
    ],
  },
  {
    id: "general",
    label: "General / other",
    patterns: [/\btired\b/i, /\bfatigue\b/i, /\bweak\w*\b/i, /\bdizz\w*\b/i, /\bache\w*\b/i],
    base: 1,
    followUps: [DURATION_FU, SEVERITY_FU],
  },
];

// ---------------------------------------------------------------------------
// Detection helpers
// ---------------------------------------------------------------------------

export function detectRedFlag(text: string): string | undefined {
  for (const flag of RED_FLAGS) {
    if (flag.patterns.some((p) => p.test(text))) {
      return flag.label;
    }
  }
  return undefined;
}

export function detectCategories(text: string): string[] {
  const hits = SYMPTOM_CATEGORIES.filter((c) => c.patterns.some((p) => p.test(text))).map((c) => c.id);
  if (hits.length === 0) return ["general"];
  return Array.from(new Set(hits));
}

export function getCategory(id: string): SymptomCategory | undefined {
  return SYMPTOM_CATEGORIES.find((c) => c.id === id);
}

/** Find a follow-up definition by its key across all categories. */
export function findFollowUp(key: string): FollowUp | undefined {
  for (const c of SYMPTOM_CATEGORIES) {
    const f = c.followUps.find((fu) => fu.key === key);
    if (f) return f;
  }
  return undefined;
}

/**
 * Pick the next unanswered follow-up across all detected categories.
 * Returns undefined once we have gathered enough (capped) info.
 */
export function nextFollowUp(categories: string[], asked: string[]): FollowUp | undefined {
  const MAX_QUESTIONS = 3;
  if (asked.length >= MAX_QUESTIONS) return undefined;

  for (const catId of categories) {
    const cat = getCategory(catId);
    if (!cat) continue;
    for (const fu of cat.followUps) {
      if (!asked.includes(fu.key)) return fu;
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

const URGENT_THRESHOLD = 5;
const CRITICAL_THRESHOLD = 9;

function severityFromAnswer(ans?: string): number {
  if (!ans) return 0;
  const m = ans.match(/(\d+)/);
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 9) return 4;
    if (n >= 7) return 3;
    if (n >= 4) return 1;
    return 0;
  }
  if (/worst|severe/i.test(ans)) return 3;
  if (/moderate/i.test(ans)) return 1;
  return 0;
}

/**
 * Compute a triage result from the gathered signals. A red flag short
 * circuits everything to CRITICAL.
 */
export function computeTriage(input: {
  symptomText: string;
  categories: string[];
  answers: Record<string, string>;
  redFlag?: string;
  age?: number;
}): TriageResult {
  const { symptomText, categories, answers, age } = input;
  const redFlag = input.redFlag ?? detectRedFlag(symptomText);

  if (redFlag) {
    return {
      level: "critical",
      score: 100,
      reasons: [`Emergency warning sign detected: ${redFlag}`],
      redFlag,
      advice:
        "This may be a medical emergency. Please call emergency services or go to the nearest emergency room right now. Do not wait for an appointment.",
    };
  }

  // Hard escalations driven by structured follow-up answers. These are
  // warning signs that warrant emergency care even without a typed red flag.
  const criticalChecks: { test: boolean; label: string }[] = [
    { test: /severe/i.test(answers.resp_breathing ?? ""), label: "Severe breathing difficulty reported" },
    {
      test: /(breathing issue|swelling)/i.test(answers.skin_spread ?? ""),
      label: "Skin reaction with swelling or breathing difficulty (possible severe allergic reaction)",
    },
    {
      test: /(stiff neck|confusion)/i.test(answers.fever_assoc ?? ""),
      label: "Fever with stiff neck or confusion (possible serious infection)",
    },
    { test: /unsafe/i.test(answers.mental_impact ?? ""), label: "Patient reports feeling unsafe" },
    {
      test:
        /(white|charred|chemical|electric)/i.test(answers.burn_look ?? "") ||
        /(large area|face|hands|genitals)/i.test(answers.burn_size ?? ""),
      label: "Severe burn (deep, large, or chemical/electrical)",
    },
  ];
  const crit = criticalChecks.find((c) => c.test);
  if (crit) {
    return {
      level: "critical",
      score: 100,
      reasons: [crit.label],
      redFlag: crit.label,
      advice: "Your symptoms may need emergency care. Please seek urgent medical attention now.",
    };
  }

  let score = 0;
  const reasons: string[] = [];

  for (const catId of categories) {
    const cat = getCategory(catId);
    if (cat) {
      score += cat.base;
      reasons.push(`Reported: ${cat.label}`);
    }
  }

  // Severity scale answer
  const sev = severityFromAnswer(answers.severity);
  if (sev > 0) {
    score += sev;
    reasons.push(`Pain/severity rated high (${answers.severity})`);
  }

  // Duration
  if (/week|more than a week/i.test(answers.duration ?? "")) {
    score += 1;
    reasons.push("Symptoms persisting over a week");
  }

  // Fever specifics. Note: match "over 39" specifically so the moderate
  // option ("38-39C / 100-102F", which also contains "102") is not
  // mis-scored as a high fever.
  if (/over 39|over 102/i.test(answers.fever_temp ?? "")) {
    score += 3;
    reasons.push("High fever reported");
  } else if (/38-39|100-102/i.test(answers.fever_temp ?? "")) {
    score += 1;
    reasons.push("Moderate fever reported");
  }
  if (/stiff neck|confusion|breathing/i.test(answers.fever_assoc ?? "")) {
    score += 4;
    reasons.push("Fever with warning signs (stiff neck / confusion / breathing)");
  }

  // Respiratory breathing trouble
  if (/severe/i.test(answers.resp_breathing ?? "")) {
    score += 5;
    reasons.push("Severe breathing difficulty");
  } else if (/noticeable/i.test(answers.resp_breathing ?? "")) {
    score += 3;
    reasons.push("Noticeable breathing difficulty");
  }

  // Headache warning signs
  if (/vision|vomit|stiff neck/i.test(answers.headache_assoc ?? "")) {
    score += 4;
    reasons.push("Headache with warning signs");
  }

  // Abdominal warning signs
  if (/blood|cannot keep|high fever/i.test(answers.abdo_assoc ?? "")) {
    score += 4;
    reasons.push("Abdominal symptoms with warning signs");
  }

  // Injury severity
  if (/broken bone|can'?t move/i.test(answers.injury_type ?? "")) {
    score += 4;
    reasons.push("Possible fracture / immobility");
  } else if (/deep cut/i.test(answers.injury_type ?? "")) {
    score += 3;
    reasons.push("Deep cut may need stitches");
  }

  // Burn severity (non-critical range). Guard against the "Red, no blisters"
  // option, which contains the word "blisters".
  const burnLook = answers.burn_look ?? "";
  if (/\bblisters\b/i.test(burnLook) && !/no blisters/i.test(burnLook)) {
    score += 2;
    reasons.push("Burn with blisters");
  }
  if (/palm-size/i.test(answers.burn_size ?? "")) {
    score += 1;
  }

  // Skin spreading / swelling
  if (/breathing issue|swelling/i.test(answers.skin_spread ?? "")) {
    score += 5;
    reasons.push("Skin reaction with swelling/breathing issue");
  } else if (/fast/i.test(answers.skin_spread ?? "")) {
    score += 2;
  }

  // Mental health
  if (/unsafe/i.test(answers.mental_impact ?? "")) {
    score += 6;
    reasons.push("Patient reports feeling unsafe");
  } else if (/a lot/i.test(answers.mental_impact ?? "")) {
    score += 2;
  }

  // Age-based caution
  if (typeof age === "number" && (age >= 65 || age <= 2)) {
    score += 1;
    reasons.push("Higher-risk age group");
  }

  let level: TriageLevel = "mild";
  if (score >= CRITICAL_THRESHOLD) level = "critical";
  else if (score >= URGENT_THRESHOLD) level = "urgent";

  const advice =
    level === "critical"
      ? "Your symptoms may need emergency care. Please seek urgent medical attention now."
      : level === "urgent"
        ? "Your symptoms should be seen soon. I recommend booking the earliest available appointment."
        : "This looks like it can be managed with a routine visit. Let's find a convenient appointment time.";

  if (reasons.length === 0) reasons.push("General symptoms reported");

  return { level, score, reasons, advice };
}

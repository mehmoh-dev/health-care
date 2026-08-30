import type { ClinicLocation } from "./types";

/**
 * Clinic branches the patient can choose from. Override with the
 * CLINIC_LOCATIONS env var (a JSON array of ClinicLocation objects) to
 * point at your real branches. Defaults to a set of Karachi locations.
 *
 * Coordinates are used purely to sort branches by proximity to the
 * patient (computed client-side from browser geolocation). They are
 * approximate and only need to be good enough for ordering.
 */

const DEFAULT_LOCATIONS: ClinicLocation[] = [
  {
    id: "gulshan",
    name: "Saylani Care - Gulshan",
    area: "Gulshan-e-Iqbal",
    address: "Block 10-A, Gulshan-e-Iqbal, Karachi",
    phone: "+92 21 111 000 001",
    lat: 24.92,
    lng: 67.09,
  },
  {
    id: "johar",
    name: "Saylani Care - Johar",
    area: "Gulistan-e-Johar",
    address: "Rashid Minhas Rd, Gulistan-e-Johar, Karachi",
    phone: "+92 21 111 000 002",
    lat: 24.916,
    lng: 67.13,
  },
  {
    id: "north",
    name: "Saylani Care - North Nazimabad",
    area: "North Nazimabad",
    address: "Block H, North Nazimabad, Karachi",
    phone: "+92 21 111 000 003",
    lat: 24.933,
    lng: 67.04,
  },
  {
    id: "clifton",
    name: "Saylani Care - Clifton",
    area: "Clifton",
    address: "Schon Circle, Clifton, Karachi",
    phone: "+92 21 111 000 004",
    lat: 24.8138,
    lng: 67.03,
  },
  {
    id: "korangi",
    name: "Saylani Care - Korangi",
    area: "Korangi",
    address: "Korangi Industrial Area, Karachi",
    phone: "+92 21 111 000 005",
    lat: 24.84,
    lng: 67.13,
  },
];

let cache: ClinicLocation[] | null = null;

export function getLocations(): ClinicLocation[] {
  if (cache) return cache;
  const raw = process.env.CLINIC_LOCATIONS;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as ClinicLocation[];
      if (Array.isArray(parsed) && parsed.length) {
        cache = parsed;
        return cache;
      }
    } catch {
      console.warn("[locations] CLINIC_LOCATIONS is not valid JSON; using defaults.");
    }
  }
  cache = DEFAULT_LOCATIONS;
  return cache;
}

export function getLocation(id: string): ClinicLocation | undefined {
  return getLocations().find((l) => l.id === id);
}

/**
 * Match free text (a branch name, area, id, or list number) to a branch.
 * `ordered` is the list as it was presented to the patient, so a numeric
 * pick ("1", "option 2") maps to the same order they saw.
 */
export function matchLocation(text: string, ordered: ClinicLocation[]): ClinicLocation | undefined {
  const t = text.trim().toLowerCase();
  if (!t) return undefined;

  // Exact name / area / id.
  let hit = ordered.find(
    (l) => l.name.toLowerCase() === t || l.area.toLowerCase() === t || l.id.toLowerCase() === t,
  );
  if (hit) return hit;

  // Numeric selection.
  const num = t.match(/\b([1-9])\b/);
  if (num) {
    const idx = parseInt(num[1], 10) - 1;
    if (idx >= 0 && idx < ordered.length) return ordered[idx];
  }

  // Loose contains (only for reasonably specific input).
  if (t.length >= 3) {
    hit = ordered.find(
      (l) =>
        l.name.toLowerCase().includes(t) ||
        l.area.toLowerCase().includes(t) ||
        t.includes(l.area.toLowerCase()),
    );
  }
  return hit;
}

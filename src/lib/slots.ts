import type { AppointmentSlot, TriageLevel } from "./types";

/**
 * Generates appointment slots. Urgent cases are offered the soonest
 * same-day slots; mild cases get the next available business slots.
 *
 * This is a lightweight generator (no external calendar) so the booking
 * flow is fully functional in a demo. Swap this out for a real calendar
 * integration (Google Calendar, Cronofy, etc.) in production.
 */

const OPEN_HOUR = 9; // 9 AM
const CLOSE_HOUR = 17; // 5 PM
const SLOT_MINUTES = 30;

function fmt(d: Date): string {
  return d.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function isWeekend(d: Date): boolean {
  const day = d.getDay();
  return day === 0 || day === 6;
}

export function generateSlots(level: TriageLevel, count = 4, now = new Date()): AppointmentSlot[] {
  const slots: AppointmentSlot[] = [];
  const cursor = new Date(now);

  // Urgent -> start ASAP (next slot, even today). Mild -> start next day.
  if (level === "urgent") {
    cursor.setMinutes(cursor.getMinutes() + 30);
    cursor.setMinutes(cursor.getMinutes() >= 30 ? 30 : 0, 0, 0);
  } else {
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(OPEN_HOUR, 0, 0, 0);
  }

  let guard = 0;
  while (slots.length < count && guard < 500) {
    guard++;

    if (isWeekend(cursor) || cursor.getHours() < OPEN_HOUR || cursor.getHours() >= CLOSE_HOUR) {
      // jump to next opening
      if (cursor.getHours() >= CLOSE_HOUR || isWeekend(cursor)) {
        cursor.setDate(cursor.getDate() + 1);
      }
      cursor.setHours(OPEN_HOUR, 0, 0, 0);
      if (isWeekend(cursor)) continue;
    }

    if (cursor > now) {
      slots.push({
        id: `slot-${cursor.getTime()}`,
        start: cursor.toISOString(),
        label: fmt(cursor),
      });
    }

    cursor.setMinutes(cursor.getMinutes() + SLOT_MINUTES);
  }

  return slots;
}

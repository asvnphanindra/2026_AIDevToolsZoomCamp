import {
  isCalendarSpan,
  type CalendarSpan,
} from "@/lib/calendar-range";

export type { CalendarSpan };

export const DEFAULT_CALENDAR_SPAN: CalendarSpan = "month";

const STORAGE_KEY = "work-planner.calendar-span";

export function readCalendarSpan(): CalendarSpan | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return isCalendarSpan(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCalendarSpan(span: CalendarSpan): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(span));
}

export function loadCalendarSpan(): CalendarSpan {
  if (typeof localStorage === "undefined") return DEFAULT_CALENDAR_SPAN;
  return readCalendarSpan() ?? DEFAULT_CALENDAR_SPAN;
}

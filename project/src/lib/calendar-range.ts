import { dateKeyInTz, DEFAULT_TZ } from "@/lib/time";
import type { MonthGrid } from "@/lib/calendar-events";

export type CalendarSpan = "day" | "week" | "month" | "quarter" | "year";

export type DateRangeBounds = {
  startKey: string;
  endKey: string;
  /** Inclusive day count. */
  dayCount: number;
  label: string;
};

const SPAN_SET = new Set<CalendarSpan>([
  "day",
  "week",
  "month",
  "quarter",
  "year",
]);

export function isCalendarSpan(value: unknown): value is CalendarSpan {
  return typeof value === "string" && SPAN_SET.has(value as CalendarSpan);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function keyFromYmd(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0, 12, 0, 0)).getUTCDate();
}

function shiftMonth(
  year: number,
  monthIndex: number,
  delta: number,
): { year: number; monthIndex: number } {
  const d = new Date(Date.UTC(year, monthIndex + delta, 1, 12, 0, 0));
  return { year: d.getUTCFullYear(), monthIndex: d.getUTCMonth() };
}

/** Parts of a calendar date key in the planner timezone. */
export function calendarParts(
  from = new Date(),
  timeZone = DEFAULT_TZ,
): { year: number; monthIndex: number; day: number; todayKey: string } {
  const todayKey = dateKeyInTz(from, timeZone);
  const [y, m, d] = todayKey.split("-").map(Number);
  return { year: y!, monthIndex: m! - 1, day: d!, todayKey };
}

/** Inclusive YYYY-MM-DD bounds for one calendar month. */
export function monthBounds(
  year: number,
  monthIndex: number,
): DateRangeBounds {
  const last = daysInMonth(year, monthIndex);
  const startKey = keyFromYmd(year, monthIndex, 1);
  const endKey = keyFromYmd(year, monthIndex, last);
  const label = new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0)));
  return { startKey, endKey, dayCount: last, label };
}

/** Inclusive bounds for quarter `quarter0` (0=Jan–Mar … 3=Oct–Dec). */
export function quarterBounds(
  year: number,
  quarter0: number,
): DateRangeBounds {
  const q = ((quarter0 % 4) + 4) % 4;
  const startMonth = q * 3;
  const endMonth = startMonth + 2;
  const start = monthBounds(year, startMonth);
  const end = monthBounds(year, endMonth);
  return {
    startKey: start.startKey,
    endKey: end.endKey,
    dayCount:
      daysInMonth(year, startMonth) +
      daysInMonth(year, startMonth + 1) +
      daysInMonth(year, endMonth),
    label: `Q${q + 1} ${year}`,
  };
}

/** Inclusive bounds for a calendar year. */
export function yearBounds(year: number): DateRangeBounds {
  const startKey = keyFromYmd(year, 0, 1);
  const endKey = keyFromYmd(year, 11, 31);
  const leap =
    year % 400 === 0 || (year % 4 === 0 && year % 100 !== 0) ? 366 : 365;
  return { startKey, endKey, dayCount: leap, label: String(year) };
}

/** Build Mon-first week rows for one calendar month. */
export function buildMonthWeeks(
  year: number,
  monthIndex: number,
): (string | null)[][] {
  const dim = daysInMonth(year, monthIndex);
  const firstUtc = new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0));
  const sun0 = firstUtc.getUTCDay();
  const monFirstPad = (sun0 + 6) % 7;
  const cells: (string | null)[] = [];
  for (let i = 0; i < monFirstPad; i++) cells.push(null);
  for (let day = 1; day <= dim; day++) {
    cells.push(keyFromYmd(year, monthIndex, day));
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

export function buildMonthGrid(year: number, monthIndex: number): MonthGrid {
  const key = `${year}-${pad2(monthIndex + 1)}`;
  const label = new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIndex, 1, 12, 0, 0)));
  return {
    key,
    label,
    year,
    monthIndex,
    weeks: buildMonthWeeks(year, monthIndex),
  };
}

/** Single classic month grid for Month span. */
export function monthSpanGrid(
  from = new Date(),
  timeZone = DEFAULT_TZ,
): MonthGrid {
  const { year, monthIndex } = calendarParts(from, timeZone);
  return buildMonthGrid(year, monthIndex);
}

/** Three months for the quarter containing `from`. */
export function quarterSpanGrids(
  from = new Date(),
  timeZone = DEFAULT_TZ,
): MonthGrid[] {
  const { year, monthIndex } = calendarParts(from, timeZone);
  const q = Math.floor(monthIndex / 3);
  const start = q * 3;
  return [0, 1, 2].map((i) => buildMonthGrid(year, start + i));
}

/** Twelve mini-months for the year containing `from`. */
export function yearSpanGrids(
  from = new Date(),
  timeZone = DEFAULT_TZ,
): MonthGrid[] {
  const { year } = calendarParts(from, timeZone);
  return Array.from({ length: 12 }, (_, i) => buildMonthGrid(year, i));
}

/** Shift anchor by ±1 unit for the active span. */
export function shiftSpanAnchor(
  from: Date,
  span: CalendarSpan,
  delta: number,
  timeZone = DEFAULT_TZ,
): Date {
  const { year, monthIndex, day, todayKey } = calendarParts(from, timeZone);
  if (span === "day") {
    const [y, m, d] = todayKey.split("-").map(Number);
    const utc = new Date(Date.UTC(y!, m! - 1, d!, 12, 0, 0));
    utc.setUTCDate(utc.getUTCDate() + delta);
    return utc;
  }
  if (span === "week") {
    const [y, m, d] = todayKey.split("-").map(Number);
    const utc = new Date(Date.UTC(y!, m! - 1, d!, 12, 0, 0));
    utc.setUTCDate(utc.getUTCDate() + delta * 7);
    return utc;
  }
  if (span === "month") {
    const next = shiftMonth(year, monthIndex, delta);
    const dim = daysInMonth(next.year, next.monthIndex);
    return new Date(
      Date.UTC(next.year, next.monthIndex, Math.min(day, dim), 12, 0, 0),
    );
  }
  if (span === "quarter") {
    const next = shiftMonth(year, monthIndex, delta * 3);
    const dim = daysInMonth(next.year, next.monthIndex);
    return new Date(
      Date.UTC(next.year, next.monthIndex, Math.min(day, dim), 12, 0, 0),
    );
  }
  return new Date(Date.UTC(year + delta, monthIndex, Math.min(day, 28), 12, 0, 0));
}

export function spanNavLabel(
  from: Date,
  span: CalendarSpan,
  timeZone = DEFAULT_TZ,
): string {
  const { year, monthIndex } = calendarParts(from, timeZone);
  if (span === "day") {
    return new Intl.DateTimeFormat("en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone,
    }).format(from);
  }
  if (span === "week") {
    return new Intl.DateTimeFormat("en-IN", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone,
    }).format(from);
  }
  if (span === "month") return monthBounds(year, monthIndex).label;
  if (span === "quarter") {
    return quarterBounds(year, Math.floor(monthIndex / 3)).label;
  }
  return yearBounds(year).label;
}

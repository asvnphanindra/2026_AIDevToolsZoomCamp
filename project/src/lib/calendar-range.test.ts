import { describe, expect, it } from "vitest";
import {
  monthBounds,
  quarterBounds,
  yearBounds,
  quarterSpanGrids,
  yearSpanGrids,
  monthSpanGrid,
  shiftSpanAnchor,
  calendarParts,
} from "@/lib/calendar-range";

describe("calendar-range bounds", () => {
  it("monthBounds covers first through last day", () => {
    const feb = monthBounds(2026, 1);
    expect(feb.startKey).toBe("2026-02-01");
    expect(feb.endKey).toBe("2026-02-28");
    expect(feb.dayCount).toBe(28);
    expect(feb.label).toMatch(/February/i);

    const leap = monthBounds(2024, 1);
    expect(leap.endKey).toBe("2024-02-29");
    expect(leap.dayCount).toBe(29);
  });

  it("quarterBounds covers three months", () => {
    const q1 = quarterBounds(2026, 0);
    expect(q1.startKey).toBe("2026-01-01");
    expect(q1.endKey).toBe("2026-03-31");
    expect(q1.dayCount).toBe(31 + 28 + 31);
    expect(q1.label).toBe("Q1 2026");

    const q4 = quarterBounds(2026, 3);
    expect(q4.startKey).toBe("2026-10-01");
    expect(q4.endKey).toBe("2026-12-31");
    expect(q4.label).toBe("Q4 2026");
  });

  it("yearBounds covers Jan 1 through Dec 31", () => {
    const y = yearBounds(2026);
    expect(y.startKey).toBe("2026-01-01");
    expect(y.endKey).toBe("2026-12-31");
    expect(y.dayCount).toBe(365);
    expect(y.label).toBe("2026");

    expect(yearBounds(2024).dayCount).toBe(366);
  });
});

describe("calendar-range grids", () => {
  it("monthSpanGrid builds one month", () => {
    const from = new Date("2026-04-15T12:00:00+05:30");
    const grid = monthSpanGrid(from, "Asia/Kolkata");
    expect(grid.key).toBe("2026-04");
    expect(grid.weeks.length).toBeGreaterThanOrEqual(4);
    expect(grid.weeks.flat().filter(Boolean)).toContain("2026-04-15");
  });

  it("quarterSpanGrids returns three months of the quarter", () => {
    const from = new Date("2026-05-10T12:00:00+05:30");
    const grids = quarterSpanGrids(from, "Asia/Kolkata");
    expect(grids.map((g) => g.key)).toEqual([
      "2026-04",
      "2026-05",
      "2026-06",
    ]);
  });

  it("yearSpanGrids returns twelve months", () => {
    const from = new Date("2026-11-01T12:00:00+05:30");
    const grids = yearSpanGrids(from, "Asia/Kolkata");
    expect(grids).toHaveLength(12);
    expect(grids[0]!.key).toBe("2026-01");
    expect(grids[11]!.key).toBe("2026-12");
  });
});

describe("calendar-range navigation", () => {
  it("shiftSpanAnchor moves by month / quarter / year", () => {
    const from = new Date("2026-04-15T12:00:00+05:30");
    const nextMonth = shiftSpanAnchor(from, "month", 1, "Asia/Kolkata");
    expect(calendarParts(nextMonth, "Asia/Kolkata").monthIndex).toBe(4);

    const nextQ = shiftSpanAnchor(from, "quarter", 1, "Asia/Kolkata");
    expect(calendarParts(nextQ, "Asia/Kolkata").monthIndex).toBe(6);

    const nextY = shiftSpanAnchor(from, "year", 1, "Asia/Kolkata");
    expect(calendarParts(nextY, "Asia/Kolkata").year).toBe(2027);
  });
});

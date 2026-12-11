import { describe, expect, it } from "vitest";
import { addDays, addMonths, monthGrid, mondayOf, plannedOn, weekdayOf } from "./calendar";

describe("Kalender", () => {
  it("rechnet Tage und Wochen", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekdayOf("2026-12-11")).toBe(5);
    expect(mondayOf("2026-12-13")).toBe("2026-12-07");
    expect(addMonths("2026-12-11", 1)).toBe("2027-01-01");
    const g = monthGrid("2026-12-11");
    expect(g[0]).toBe("2026-11-30");
    expect(g.length % 7).toBe(0);
    expect(g.at(-1)).toBe("2027-01-03");
  });

  it("findet geplante Kampagnen und Überschneidungen", () => {
    const w = { start: "08:00", end: "14:00" };
    const camps = [
      { id: 1, name: "A", active: true, weekdays: [5], window: w },
      { id: 2, name: "B", active: true, weekdays: [5, 6], window: { start: "13:00", end: "18:00" } },
      { id: 3, name: "C", active: false, weekdays: [5], window: w },
    ];
    const fri = plannedOn("2026-12-11", camps);
    expect(fri.map((c) => c.conflict)).toEqual([true, true, false]);
    expect(plannedOn("2026-12-12", camps).map((c) => [c.id, c.conflict])).toEqual([[2, false]]);
  });
});

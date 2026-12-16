import { describe, expect, it } from "vitest";
import { isoFromYear, parseDateSafe, safeIsoDate, safeYear } from "./date.js";

describe("safe date helpers", () => {
  it("never throws on bad input", () => {
    for (const bad of [undefined, null, "", "   ", "not a date", "0000-00-00", NaN, {}]) {
      expect(() => safeIsoDate(bad)).not.toThrow();
      expect(() => safeYear(bad)).not.toThrow();
      expect(parseDateSafe(bad)).toBeNull();
    }
  });

  it("parses valid dates and years", () => {
    expect(safeIsoDate("2025-03-04T00:00:00Z")).toBe("2025-03-04T00:00:00.000Z");
    expect(safeYear("2019-06-01")).toBe(2019);
    expect(safeYear("2021")).toBe(2021);
    expect(safeYear(2018)).toBe(2018);
    expect(isoFromYear(2024)).toBe("2024-01-01T00:00:00.000Z");
  });

  it("uses fallbacks", () => {
    const fb = new Date("2000-01-01T00:00:00Z");
    expect(safeIsoDate("garbage", fb)).toBe(fb.toISOString());
    expect(safeYear(undefined, 1999)).toBe(1999);
    expect(isoFromYear(undefined, fb)).toBe(fb.toISOString());
  });
});

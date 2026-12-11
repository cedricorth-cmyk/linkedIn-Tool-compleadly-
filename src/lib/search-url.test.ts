import { describe, expect, it } from "vitest";
import { expandSearchUrl } from "./search-url";

describe("expandSearchUrl", () => {
  it("teilt OR im Titel in einzelne Links", () => {
    const url = "https://www.linkedin.com/search/results/people/?network=%5B%22S%22%5D&titleFreeText=%22Gesch%C3%A4ftsf%C3%BChrer%20OR%20Inhaber%20OR%20CEO%22&origin=FACETED_SEARCH";
    const out = expandSearchUrl(url);
    expect(out).toHaveLength(3);
    expect(new URL(out[0]).searchParams.get("titleFreeText")).toBe('"Geschäftsführer"');
    expect(new URL(out[2]).searchParams.get("titleFreeText")).toBe('"CEO"');
    expect(new URL(out[1]).searchParams.get("network")).toBe('["S"]');
  });
  it("lässt Links ohne OR unverändert", () => {
    const url = "https://www.linkedin.com/search/results/people/?titleFreeText=CEO";
    expect(expandSearchUrl(url)).toEqual([url]);
  });
});

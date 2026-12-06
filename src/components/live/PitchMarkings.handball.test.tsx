// SPORT-01: the handball court is drawn on the same pitch palette, with its
// own lines (6 m area, dashed 9 m line, 7 m line, goal) and no football marks.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PitchMarkings } from "@/components/live/PitchMarkings";

afterEach(cleanup);

describe("PitchMarkings surface (SPORT-01)", () => {
  it("draws handball lines for the handball court", () => {
    const { container } = render(<PitchMarkings width={360} height={520} surface="handball-court" />);
    const svg = container.querySelector("svg[data-pitch-markings]");

    expect(svg?.getAttribute("data-surface")).toBe("handball-court");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    expect(svg?.querySelector('[class*="courtArea"]')).not.toBeNull();
    expect(svg?.querySelector('[class*="courtFreeThrow"]')).not.toBeNull();
    expect(svg?.querySelector('[class*="courtGoal"]')).not.toBeNull();
    // No mown stripes or penalty boxes (football): the only rect is the goal.
    const rects = [...(svg?.querySelectorAll("rect") ?? [])];
    expect(rects).toHaveLength(1);
    expect(rects[0].getAttribute("class")).toMatch(/courtGoal/);
    expect(svg?.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("keeps the football pitch as the default, unchanged", () => {
    const { container } = render(<PitchMarkings width={360} height={520} />);
    const svg = container.querySelector("svg[data-pitch-markings]");

    expect(svg?.getAttribute("data-surface")).toBeNull();
    expect(svg?.querySelectorAll("rect").length).toBeGreaterThan(0);
  });

  it("draws nothing before the element has a size", () => {
    const { container } = render(<PitchMarkings width={0} height={0} surface="handball-court" />);
    expect(container.querySelector("svg")).toBeNull();
  });
});

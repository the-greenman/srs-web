import { frameOn } from "$lib/argument/pan-zoom.js";
import { describe, expect, it } from "vitest";

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height }) as DOMRect;

describe("pan-zoom", () => {
  it("frames a target: centred, filling the share asked, never above the cap", () => {
    // Content at scale 0.5 offset (100, 50); a 200×100 target (unscaled 400×200) at content (400, 200).
    const v = { x: 100, y: 50, k: 0.5 };
    const frame = rect(0, 0, 1000, 800);
    const target = rect(100 + 400 * 0.5, 50 + 200 * 0.5, 200, 100);
    const out = frameOn(v, frame, target, 0.8, 1);
    expect(out.k).toBe(1); // 400 wide fills 80% of 1000 at 2, capped at 1
    // The target's centre (content 600, 300) lands at the frame's centre.
    expect(out.x + 600 * out.k).toBe(500);
    expect(out.y + 300 * out.k).toBe(400);
  });
});

import { describe, expect, it, vi } from "vitest";
import { attendTo, blockIdOf, leave } from "../src/lib/attention.js";

const inBlock = (id: string) => ({ closest: () => ({ dataset: { blockId: id } }) });
const outside = { closest: () => null };

function repo() {
  return { set_attention: vi.fn(() => "{}"), clear_attention: vi.fn(() => true) };
}

describe("writer attention (srs-web#514)", () => {
  it("names the paragraph a focus landed in", () => {
    expect(blockIdOf(inBlock("p1"))).toBe("p1");
    expect(blockIdOf(outside)).toBeUndefined();
    expect(blockIdOf(null)).toBeUndefined();
  });

  it("focus in a paragraph sets attention to the essay container and that record", () => {
    const r = repo();
    attendTo(r, "c1", inBlock("p1"));
    expect(r.set_attention).toHaveBeenCalledWith(JSON.stringify({ containerId: "c1", recordId: "p1" }));
  });

  it("focus outside any paragraph sets nothing", () => {
    const r = repo();
    attendTo(r, "c1", outside);
    expect(r.set_attention).not.toHaveBeenCalled();
  });

  it("blur to another paragraph leaves attention to the next focusin; blur out of paragraphs clears it", () => {
    const r = repo();
    leave(r, inBlock("p2"));
    expect(r.clear_attention).not.toHaveBeenCalled();
    leave(r, null);
    expect(r.clear_attention).toHaveBeenCalledOnce();
  });

  it("a refusal (no session actor) never reaches the editor", () => {
    const r = repo();
    r.set_attention.mockImplementation(() => {
      throw new Error("no actor");
    });
    r.clear_attention.mockImplementation(() => {
      throw new Error("no actor");
    });
    expect(() => attendTo(r, "c", inBlock("p"))).not.toThrow();
    expect(() => leave(r, null)).not.toThrow();
  });
});

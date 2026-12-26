// @vitest-environment happy-dom
import { render } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/srs-client.js", async (orig) => ({
  ...(await orig<object>()),
  renderMarkdown: (s: string) => `<p>${s}</p>`,
}));
import type { NoteInstance } from "../src/lib/srs-client.js";
import NoteProse from "../src/rendering/NoteProse.svelte";

const note = (sections?: NoteInstance["sections"]): NoteInstance => ({
  instanceId: "n-1",
  title: "A note",
  sections,
});

describe("NoteProse", () => {
  it("renders the title even with no sections", () => {
    const { container } = render(NoteProse, { note: note(undefined), title: "A note" });
    expect(container.querySelector('[data-part="title"]')?.textContent).toBe("A note");
    expect(container.querySelector('[data-part="label"]')).toBeNull();
  });

  it("renders the title with an empty sections array", () => {
    const { container } = render(NoteProse, { note: note([]), title: "A note" });
    expect(container.querySelector('[data-part="title"]')?.textContent).toBe("A note");
    expect(container.textContent?.trim()).toBe("A note");
  });

  it("a blank section is skipped entirely", () => {
    const { container } = render(NoteProse, {
      note: note([{ name: "narrative", content: "   " }]),
      title: "A note",
    });
    expect(container.querySelector('[data-part="label"]')).toBeNull();
    expect(container.textContent?.trim()).toBe("A note");
  });

  it("one non-blank section renders its content with no label", () => {
    const { container } = render(NoteProse, {
      note: note([{ name: "narrative", label: "Narrative", content: "The text." }]),
      title: "A note",
    });
    expect(container.querySelector('[data-part="label"]')).toBeNull();
    expect(container.textContent).toContain("The text.");
  });

  it("more than one section labels each, falling back to humanise(name) with no label", () => {
    const { container } = render(NoteProse, {
      note: note([
        { name: "narrative", label: "Narrative", content: "First." },
        { name: "source_notes", content: "Second." },
      ]),
      title: "A note",
    });
    const labels = [...container.querySelectorAll('[data-part="label"]')].map((e) => e.textContent);
    expect(labels).toEqual(["Narrative", "Source notes"]);
    expect(container.textContent).toContain("First.");
    expect(container.textContent).toContain("Second.");
  });

  it("heading defaults to h2 and can be overridden to h3", () => {
    const { container: c1 } = render(NoteProse, { note: note(undefined), title: "A note" });
    expect(c1.querySelector('[data-part="title"]')?.tagName).toBe("H2");
    const { container: c2 } = render(NoteProse, { note: note(undefined), title: "A note", heading: "h3" });
    expect(c2.querySelector('[data-part="title"]')?.tagName).toBe("H3");
  });
});

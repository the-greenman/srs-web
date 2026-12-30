// @vitest-environment happy-dom
import { fireEvent, render } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import ReferencesTray from "../src/lib/components/ReferencesTray.svelte";

vi.mock("$lib/srs-client.js", () => ({ renderMarkdown: (s: string) => `<p>${s}</p>` }));
const read = (id: string) => ({ text: `All of ${id}` });

const items = [
  {
    id: "r1",
    label: "Source A",
    type: "source",
    paragraphs: [{ id: "p1", label: "Opening" }],
  },
  { id: "r2", label: "Loose claim", type: "claim", paragraphs: [] },
];

it("lists each reference with its type, a chip per linked paragraph, and none when unlinked", () => {
  const { getAllByTestId, getByText } = render(ReferencesTray, {
    items,
    read,
    onpin: vi.fn(),
    onfocus: vi.fn(),
    onremove: vi.fn(),
  });
  expect(getAllByTestId("reference-row")).toHaveLength(2);
  expect(getByText("Source A")).toBeTruthy();
  expect(getAllByTestId("reference-chip").map((c) => c.textContent)).toEqual(["¶ Opening"]);
});

it("a chip focuses its paragraph; Bin and Pin call back with the reference id; an empty tray explains itself", async () => {
  const onfocus = vi.fn();
  const onremove = vi.fn();
  const onpin = vi.fn();
  const { getByTestId, getByLabelText, rerender, getByText } = render(ReferencesTray, {
    items,
    read,
    onpin,
    onfocus,
    onremove,
  });
  await fireEvent.click(getByTestId("reference-chip"));
  expect(onfocus).toHaveBeenCalledWith("p1");
  await fireEvent.click(getByLabelText("Bin Loose claim"));
  expect(onremove).toHaveBeenCalledWith("r2");
  await fireEvent.click(getByLabelText("Pin Source A"));
  expect(onpin).toHaveBeenCalledWith("r1");
  expect(getByLabelText("Pin Loose claim")).toBeTruthy(); // an unlinked reference pins too (#499)
  await rerender({ items: [], read, onpin, onfocus, onremove });
  expect(getByText(/agents and attach flows collect/)).toBeTruthy();
});

it("shows a source's kind and a link when it has a URL", () => {
  const { getByText, getByTestId } = render(ReferencesTray, {
    items: [
      {
        id: "w",
        label: "A page",
        type: "source",
        kind: "web",
        url: "https://example.org/p",
        paragraphs: [],
      },
    ],
    read,
    onpin: vi.fn(),
    onfocus: vi.fn(),
    onremove: vi.fn(),
  });
  expect(getByText("source · web")).toBeTruthy();
  const a = getByTestId("reference-url");
  expect(a.getAttribute("href")).toBe("https://example.org/p");
  expect(a.getAttribute("target")).toBe("_blank");
});

it("with a drop zone: shows the repository size against the budget; Link to paragraph offers the unlinked paragraphs", async () => {
  const onlink = vi.fn();
  const { getByTestId, getAllByTestId, getByText, queryByTestId } = render(ReferencesTray, {
    items,
    paragraphs: [
      { id: "p1", label: "Opening" },
      { id: "p2", label: "Closing" },
    ],
    usedBytes: 1048576,
    onfiles: vi.fn(),
    onurls: vi.fn(),
    onlink,
    read,
    onpin: vi.fn(),
    onfocus: vi.fn(),
    onremove: vi.fn(),
  });
  expect(getByTestId("references-drop")).toBeTruthy();
  expect(getByText("1 MB of 5 MB")).toBeTruthy();
  await fireEvent.click(getAllByTestId("reference-link")[0]);
  expect(queryByTestId("reference-link-p1")).toBeNull(); // r1 is linked to p1 already
  await fireEvent.click(getByTestId("reference-link-p2"));
  expect(onlink).toHaveBeenCalledWith("r1", "p2");
});

it("lists context documents apart from references and adds pasted text and a URL as context", async () => {
  const oncontext = vi.fn();
  const { getByTestId, getAllByTestId, queryByTestId } = render(ReferencesTray, {
    items: [
      {
        id: "c1",
        label: "Funding call",
        type: "source",
        kind: "context",
        context: true,
        paragraphs: [],
      },
      ...items,
    ],
    read,
    onpin: vi.fn(),
    onfocus: vi.fn(),
    onremove: vi.fn(),
    oncontext,
  });
  const ctx = getByTestId("context-documents");
  expect(ctx.textContent).toContain("Funding call");
  expect(getAllByTestId("reference-row")).toHaveLength(3);
  expect(queryByTestId("context-file-note")).toBeNull();

  await fireEvent.input(getByTestId("context-title"), { target: { value: "Call" } });
  await fireEvent.input(getByTestId("context-text"), { target: { value: "Scope text" } });
  await fireEvent.submit(getByTestId("context-text").closest("form")!);
  expect(oncontext).toHaveBeenCalledWith({ texts: [{ title: "Call", body: "Scope text" }] });

  await fireEvent.input(getByTestId("context-url"), {
    target: { value: "https://example.org/call" },
  });
  await fireEvent.submit(getByTestId("context-url").closest("form")!);
  expect(oncontext).toHaveBeenCalledWith({ urls: ["https://example.org/call"] });
});

it("an agent's find shows who found it and is thumbed up in place, a second press clears it; no deny (#626, vignette eb76738f)", async () => {
  const onanswer = vi.fn();
  const found = [
    { id: "c1", label: "Candidate", type: "source", paragraphs: [], foundBy: "agent:research" },
    { id: "c2", label: "Kept one", type: "source", paragraphs: [], foundBy: "agent:research", verdict: "agree" as const },
    { id: "own", label: "Mine", type: "source", paragraphs: [] },
  ];
  const { getAllByTestId, getByLabelText, queryByTestId } = render(ReferencesTray, {
    items: found,
    read,
    onpin: vi.fn(),
    onfocus: vi.fn(),
    onremove: vi.fn(),
    onanswer,
  });
  expect(getAllByTestId("reference-found").map((n) => n.textContent)).toEqual(["Suggested by agent:research"]);
  expect(getAllByTestId("reference-up")).toHaveLength(2); // the writer's own reference has no thumb
  expect(getByLabelText("Thumbs up Kept one").getAttribute("aria-pressed")).toBe("true");
  await fireEvent.click(getByLabelText("Thumbs up Candidate"));
  await fireEvent.click(getByLabelText("Thumbs up Kept one"));
  expect(onanswer.mock.calls).toEqual([["c1", "agree"], ["c2", "withdrawn"]]);
  expect(queryByTestId("reference-deny")).toBeNull();
});

it("a search lists the repository's matches and Add hands back the id; no search without the callbacks (#754)", async () => {
  const onadd = vi.fn();
  const onsearch = (q: string) =>
    q === "small" ? [{ id: "c1", label: "Small groups decide", type: "claim" }] : [];
  const base = { items: [], read, onpin: vi.fn(), onfocus: vi.fn(), onremove: vi.fn() };
  const { getByTestId, getByLabelText, queryByTestId, rerender } = render(ReferencesTray, { ...base, onsearch, onadd });
  const input = getByTestId("references-find");
  await fireEvent.input(input, { target: { value: "small" } });
  expect(getByTestId("references-found").textContent).toContain("Small groups decide (claim)");
  await fireEvent.click(getByLabelText("Add Small groups decide to references"));
  expect(onadd).toHaveBeenCalledWith("c1");
  expect(queryByTestId("references-found")).toBeNull();
  await fireEvent.input(input, { target: { value: "nothing" } });
  expect(getByTestId("references-found-none")).toBeTruthy();
  await rerender({ ...base, onsearch: undefined, onadd: undefined });
  expect(queryByTestId("references-find")).toBeNull();
});

it("lists a quotation under its source, and as its own row when the source is not in the tray (srs-web#525)", () => {
  const quote = { id: "q1", label: "the words", type: "quotation", sourceId: "r1", paragraphs: [{ id: "p1", label: "Opening" }] };
  const props = { read, onpin: vi.fn(), onfocus: vi.fn(), onremove: vi.fn() };
  const nested = render(ReferencesTray, { ...props, items: [...items, quote] });
  expect(nested.getAllByTestId("reference-row")).toHaveLength(2);
  const under = nested.getByTestId("reference-quotes");
  expect(under.querySelectorAll('[data-testid="reference-quote"]')).toHaveLength(1);
  expect(under.textContent).toContain("the words");
  nested.unmount();
  const orphan = render(ReferencesTray, { ...props, items: [items[1], quote] });
  expect(orphan.getAllByTestId("reference-row")).toHaveLength(2);
  expect(orphan.queryByTestId("reference-quotes")).toBeNull();
});

it("shows the opening words, opens the whole text in place, and names the relation on each chip (#787)", async () => {
  const onpin = vi.fn();
  const source = { title: "Paper", text: "Before the key words, after.", passage: "key words" };
  const readQuote = vi.fn(() => ({ text: "key words", source }));
  const { getByTestId, getByRole, queryByTestId } = render(ReferencesTray, {
    items: [
      { id: "q", label: "A long title", type: "quotation", preview: "key words", paragraphs: [{ id: "p1", label: "Opening", relation: "evidences" }] },
    ],
    read: readQuote,
    onpin,
    onfocus: vi.fn(),
    onremove: vi.fn(),
  });
  expect(getByTestId("entry-preview").textContent).toBe("key words");
  expect(getByTestId("reference-chip").textContent).toBe("evidences · ¶ Opening");
  expect(readQuote).not.toHaveBeenCalled();
  const title = getByRole("button", { name: "A long title" });
  await fireEvent.click(title);
  expect(title.getAttribute("aria-expanded")).toBe("true");
  expect(getByTestId("entry-full").textContent).toContain("key words");
  expect(getByTestId("entry-source").querySelector("mark")?.textContent).toBe("key words");
  expect(onpin).not.toHaveBeenCalled();
  await fireEvent.click(title);
  expect(queryByTestId("entry-full")).toBeNull();
});

it("a long pool opens in groups: paragraphs in order, draft points, then what is not placed; a short one stays flat (#626)", async () => {
  const at = (id: string) => [{ id, label: id }];
  const many = [
    { id: "s1", label: "Second A", type: "source", paragraphs: at("p2") },
    { id: "s2", label: "Quoted", type: "source", paragraphs: [] },
    { id: "q", label: "words", type: "quotation", sourceId: "s2", paragraphs: at("p1") }, // places its source
    { id: "s3", label: "Both", type: "source", paragraphs: [...at("p1"), ...at("p2")], foundBy: "Research loop" },
    { id: "s4", label: "New point", type: "source", paragraphs: at("d1") },
    { id: "s5", label: "Binned", type: "source", paragraphs: at("gone") },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `u${i}`, label: `Loose ${i}`, type: "source", paragraphs: [] })),
  ];
  const paragraphs = [
    { id: "p1", label: "Opening" },
    { id: "p2", label: "Closing" },
    { id: "p3", label: "Bare" },
    { id: "d1", label: "A point to make", draft: true },
  ];
  const props = { paragraphs, read, onpin: vi.fn(), onfocus: vi.fn(), onremove: vi.fn() };
  const { getAllByTestId, queryAllByTestId, getByText, rerender } = render(ReferencesTray, { ...props, items: many });
  expect(getAllByTestId("reference-group").map((g) => g.textContent?.trim())).toEqual([
    "Opening (2, 1 to check)",
    "Closing (2, 1 to check)",
    "A point to make (1)",
    "No paragraph (7)",
  ]);
  expect(getByText("Not in the essay yet")).toBeTruthy();
  expect(queryAllByTestId("reference-row")).toHaveLength(0); // closed until opened
  await fireEvent.click(getAllByTestId("reference-group")[0]);
  expect(getAllByTestId("reference-row")).toHaveLength(2);
  await rerender({ ...props, items: many.slice(0, 5) });
  expect(queryAllByTestId("reference-group")).toHaveLength(0);
  expect(getAllByTestId("reference-row")).toHaveLength(4);
});

const pool = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `u${i}`, label: `Loose ${i}`, type: "source", paragraphs: [] as { id: string; label: string }[] }));
const two = [{ id: "p1", label: "Opening" }, { id: "p2", label: "Closing" }];
const calls = () => ({ paragraphs: two, read, onpin: vi.fn(), onfocus: vi.fn(), onremove: vi.fn() });

it("a list that grows past the limit stays in sight, and only what the writer adds opens its group (#626)", async () => {
  const props = calls();
  const { getAllByTestId, queryAllByTestId, rerender, unmount } = render(ReferencesTray, { ...props, items: pool(10) });
  await rerender({ ...props, items: pool(11) });
  expect(getAllByTestId("reference-row")).toHaveLength(11);
  unmount();

  const long = render(ReferencesTray, { ...props, items: pool(12) });
  const find = { id: "a", label: "Found", type: "source", foundBy: "Research loop", paragraphs: [two[0]] };
  await long.rerender({ ...props, items: [...pool(12), find] });
  expect(queryAllByTestId("reference-row")).toHaveLength(0);
  await long.rerender({ ...props, items: [...pool(12), find, { id: "w", label: "Mine", type: "source", paragraphs: [two[1]] }] });
  expect(getAllByTestId("reference-row").map((r) => r.textContent)).toEqual([expect.stringContaining("Mine")]);
});

it("a reference placed from 'No paragraph' keeps its row there until the group closes (#626)", async () => {
  const props = { ...calls(), onlink: vi.fn() };
  const { getAllByTestId, getByTestId, queryAllByTestId, rerender } = render(ReferencesTray, { ...props, items: pool(12) });
  await fireEvent.click(getByTestId("reference-group"));
  const row = getAllByTestId("reference-row")[3];
  await fireEvent.click(getAllByTestId("reference-link")[3]);
  await fireEvent.click(getByTestId("reference-link-p1"));
  expect(props.onlink).toHaveBeenCalledWith("u3", "p1");
  const placed = pool(12).map((r) => (r.id === "u3" ? { ...r, paragraphs: [two[0]] } : r));
  await rerender({ ...props, items: placed });
  const names = () => getAllByTestId("reference-group").map((g) => g.textContent?.trim());
  expect(names()).toEqual(["Opening (1)", "No paragraph (11)"]);
  expect(getAllByTestId("reference-row")[3]).toBe(row);
  await fireEvent.click(getAllByTestId("reference-group")[1]);
  await fireEvent.click(getAllByTestId("reference-group")[1]);
  expect(queryAllByTestId("reference-row")).toHaveLength(11);
});

it("a closed group counts an agent's quotations waiting under the writer's own source (#626)", () => {
  const quote = { id: "q", label: "words", type: "quotation", sourceId: "u0", foundBy: "Research loop", paragraphs: [] };
  const { getByTestId } = render(ReferencesTray, { ...calls(), items: [...pool(12), quote] });
  expect(getByTestId("reference-group").textContent?.trim()).toBe("No paragraph (12, 1 to check)");
});

it("opens the group of an agent's record the writer picked from the search; another essay starts closed and keeps unsent text (#626)", async () => {
  const claim = { id: "c", label: "Small groups decide", type: "claim" };
  const props = { ...calls(), onsearch: (q: string) => (q === "small" ? [claim] : []), onadd: vi.fn(), oncontext: vi.fn() };
  const { getAllByTestId, getByTestId, getByLabelText, queryAllByTestId, rerender } = render(ReferencesTray, { ...props, essayId: "e1", items: pool(12) });
  await fireEvent.input(getByTestId("references-find"), { target: { value: "small" } });
  await fireEvent.click(getByLabelText("Add Small groups decide to references"));
  await rerender({ ...props, essayId: "e1", items: [...pool(12), { ...claim, foundBy: "Research loop", paragraphs: [] }] });
  expect(getAllByTestId("reference-row")).toHaveLength(13);
  await fireEvent.input(getByTestId("context-text"), { target: { value: "Half a call" } });
  await rerender({ ...props, essayId: "e2", items: pool(14) });
  expect(queryAllByTestId("reference-row")).toHaveLength(0);
  expect((getByTestId("context-text") as HTMLTextAreaElement).value).toBe("Half a call");
});

it("a row being read stays when someone else places it (#626)", async () => {
  const props = calls();
  const { getAllByTestId, getByTestId, rerender } = render(ReferencesTray, { ...props, items: pool(12) });
  await fireEvent.click(getByTestId("reference-group"));
  const row = getAllByTestId("reference-row")[0];
  await fireEvent.click(getAllByTestId("entry-title")[0]);
  await rerender({ ...props, items: pool(12).map((r) => (r.id === "u0" ? { ...r, paragraphs: [two[0]] } : r)) });
  expect(getAllByTestId("reference-row")[0]).toBe(row);
  expect(row.querySelector('[data-testid="entry-full"]')).toBeTruthy();
});

it("a row in an open group that loses its last place is shown under 'No paragraph' (#626)", async () => {
  const props = calls();
  const quote = { id: "q", label: "words", type: "quotation", sourceId: "u0", paragraphs: [two[0]] };
  const { getAllByTestId, rerender } = render(ReferencesTray, { ...props, items: [...pool(12), quote] });
  await fireEvent.click(getAllByTestId("reference-group")[0]); // Opening
  await rerender({ ...props, items: pool(12) });
  expect(getAllByTestId("reference-row")).toHaveLength(12);
});

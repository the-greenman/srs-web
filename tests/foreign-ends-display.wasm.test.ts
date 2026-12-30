// @vitest-environment happy-dom
/**
 * What a link to a record in another repository looks like (srs-web#876): plain text that says so, with
 * nothing to click, even when a record here has the same instance id. Real engine, and links it stores
 * itself (foreign-links.ts).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AnnotationMargin from "../src/lib/components/AnnotationMargin.svelte";
import SiteMenu from "../src/lib/components/SiteMenu.svelte";
import { openAgentSession } from "../src/lib/agent-host.js";
import { COMMENTS_ON, SO_COMMENTS_ON, SO_COMMENT_TYPE_ID } from "../src/lib/comments.js";
import { groupChanges } from "../src/lib/document-changes.js";
import { listEssays, loadEssay } from "../src/lib/essay/essay-document.js";
import RelationMap from "../src/lib/generic/RelationMap.svelte";
import GovernanceShell from "../src/lib/governance/GovernanceShell.svelte";
import { loadInstanceNotes } from "../src/lib/instance-notes.js";
import ContextGroup from "../src/lib/lens/ContextGroup.svelte";
import { contextGroups, loadEdges, oneHop } from "../src/lib/lens/lens-data.js";
import { loadMethod } from "../src/lib/method/method-document.js";
import { PROPOSES_LINK_TO, loadProposals } from "../src/lib/link-proposals.js";
import {
  createRecord,
  createRelation,
  deleteRelation,
  listContainers,
  listRecords,
  listRelations,
  listTypes,
  resolveContainerView,
} from "../src/lib/srs-client.js";
import { ELSEWHERE, type Held, withForeignLinks } from "./foreign-links";

const bindings = path.resolve(__dirname, "../src/lib/srs_bindings");
const haveBindings = existsSync(path.join(bindings, "srs_bindings_bg.wasm"));
if (process.env.CI && !haveBindings) {
  it("real WASM bindings are present in CI", () => {
    throw new Error("src/lib/srs_bindings missing: run npm run fetch-bindings before vitest in CI");
  });
}

async function load(fixture: string) {
  const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "foreign-display.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "foreign-display.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  const text = readFileSync(path.join(__dirname, "../e2e/fixtures", fixture), "utf8");
  return mod.SrsRepository.load(text) as SrsRepository;
}
const TYPE = "depends-on";
const inbound = (source: string, target: string, relationType = TYPE): Held => ({
  relationType,
  sourceInstanceId: source,
  sourceRepositoryId: ELSEWHERE,
  targetInstanceId: target,
});
const outbound = (source: string, target: string, relationType = TYPE): Held => ({
  relationType,
  sourceInstanceId: source,
  targetInstanceId: target,
  targetRepositoryId: ELSEWHERE,
});
const text = (id: string) => `In another repository (${id.slice(0, 8)})`;

beforeEach(() => {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: Number(/max-width:\s*(\d+)px/.exec(q)?.[1]) >= 1440,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

describe.skipIf(!haveBindings)("a link to a record in another repository", () => {
  it("Lenses: a text row outside every set, and 'Add everything' passes it by", async () => {
    const repo = await load("gallery.srsj");
    const [a, b] = listRecords(repo).map((r) => r.instanceId);
    withForeignLinks(repo, [outbound(a, b)]);
    const edges = loadEdges(repo, a);
    const far = edges.filter((e) => e.foreign);
    expect(far.map((e) => e.label)).toEqual([text(b)]);
    const [inside, leaving] = contextGroups(edges, "boundary", new Set([a, b]), []);
    expect(inside.items).not.toContainEqual(far[0]);
    expect(leaving.items).toContainEqual(far[0]);
    expect(oneHop([a], new Set([a]), () => far)).toEqual([]);

    render(ContextGroup, { label: "Links", total: 1, items: far, onPick: vi.fn(), onAdd: vi.fn() });
    expect(screen.getByTestId("lens-context-foreign").textContent).toContain(text(b));
    expect(within(screen.getByTestId("lens-context-group")).queryAllByRole("button")).toEqual([]);
  });

  it("relation map: a named node with nothing to open, and no line between two records here", async () => {
    const repo = await load("gallery.srsj");
    const container = listContainers(repo)
      .map((c) => c.containerId)
      .find((c) => resolveContainerView(repo, c).members.length > 1) as string;
    const [a, b] = resolveContainerView(repo, container).members.map((m) => m.instanceId);
    const onOpen = vi.fn();
    const lines = () => document.querySelectorAll("g.edge").length;
    const plain = render(RelationMap, { repo, selected: null, containerId: container, onOpen });
    const before = lines();
    plain.unmount();
    withForeignLinks(repo, [outbound(a, b)]);
    const ring = render(RelationMap, { repo, selected: null, containerId: container, onOpen });
    expect(lines()).toBe(before);
    ring.unmount();

    render(RelationMap, { repo, selected: { id: a, label: "A" }, containerId: null, onOpen });
    const node = await waitFor(() => {
      const el = document.querySelector<SVGGElement>("g.neighbour[data-foreign]");
      if (!el) throw new Error("no foreign node");
      return el;
    });
    expect(node.getAttribute("role")).toBe("img");
    expect(node.getAttribute("aria-label")).toContain(text(b));
    await fireEvent.click(node);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("notes margin: named, not a button; a comment kept elsewhere is named there, not in the thread", async () => {
    const repo = await load("essay-pool.srsj");
    const [p, q] = Object.keys(loadEssay(repo, listEssays(repo)[0].id).paragraphs);
    withForeignLinks(repo, [outbound(p, q), inbound(q, p, COMMENTS_ON)]);
    const { annotations, comments } = loadInstanceNotes(repo, p);
    expect(comments).toEqual([]);
    const far = annotations.filter((a) => a.label === text(q));
    expect(far.map((a) => [a.direction, a.targetId]).sort()).toEqual([
      ["in", undefined],
      ["out", undefined],
    ]);
    render(AnnotationMargin, { annotations: far, onopen: vi.fn() });
    expect(screen.getAllByTestId("relation-indicator").map((e) => e.tagName)).toEqual(["SPAN", "SPAN"]);
  });

  it("essay margin: named among the paragraph's relations", async () => {
    const repo = await load("essay-pool.srsj");
    const essay = listEssays(repo)[0].id;
    const [p, q] = Object.keys(loadEssay(repo, essay).paragraphs);
    withForeignLinks(repo, [outbound(p, q)]);
    const far = loadEssay(repo, essay).related[p].filter((r) => r.label === text(q));
    expect(far).toHaveLength(1);
    expect(far[0].otherId).toBeUndefined();
  });

  it("a proposal to link to a record elsewhere stays a proposal, and names it", async () => {
    const repo = await load("method.srsj");
    const { problems } = loadMethod(repo);
    const [p, q] = problems.filter((x) => !loadProposals(repo, listTypes(repo), x.id).length).map((x) => x.id);
    const version = listTypes(repo).find((t) => t.id === SO_COMMENT_TYPE_ID)?.version as number;
    const { instanceId } = createRecord(repo, SO_COMMENT_TYPE_ID, version, {
      fieldValues: { comment_text: "Because", kind: "suggestion", proposed_relation: TYPE },
    });
    createRelation(repo, {
      relationType: SO_COMMENTS_ON,
      sourceInstanceId: instanceId,
      targetInstanceId: p,
    });
    withForeignLinks(repo, [outbound(instanceId, q, PROPOSES_LINK_TO)]);
    expect(loadProposals(repo, listTypes(repo), p).map((x) => x.id)).toEqual([instanceId]);
    expect(loadInstanceNotes(repo, p).proposals.map((x) => x.targetLabel)).toEqual([text(q)]);
    // Neither end of a comment elsewhere counts: not one on that record, nor an answer from it.
    withForeignLinks(repo, [outbound(instanceId, q, SO_COMMENTS_ON)]);
    expect(loadProposals(repo, listTypes(repo), q)).toEqual([]);
    for (const r of listRelations(repo).filter((r) => r.targetRepositoryId))
      deleteRelation(repo, r.relationId);
    // A proposal kept elsewhere under this comment's id says nothing about the comment here.
    withForeignLinks(repo, [inbound(instanceId, q, PROPOSES_LINK_TO)]);
    expect(loadProposals(repo, listTypes(repo), p)).toEqual([]);
  });

  it("decision links: named, with no link to follow and no delete, pointing the right way", async () => {
    const repo = await load("gallery.srsj");
    const props = { repo, repoName: "g", documentProvider: "local", onExport: vi.fn(), onOpenAnother: vi.fn() };
    const { container } = render(GovernanceShell, { props: props as never });
    const nav = await waitFor(() => {
      const el = [...container.querySelectorAll<HTMLElement>(".nav__item")].find((e) =>
        /Decision Log/.test(e.textContent ?? "")
      );
      if (!el) throw new Error("no Decision Log");
      return el;
    });
    // Every decision is linked from a record elsewhere that has the decision's own id.
    for (const r of listRecords(repo)) withForeignLinks(repo, [inbound(r.instanceId, r.instanceId)]);
    await fireEvent.click(nav);
    await fireEvent.click((await screen.findAllByTestId("decision-summary-card"))[0]);
    const far = await waitFor(() => {
      const el = screen
        .getAllByTestId("relation-item")
        .find((e) => e.textContent?.includes("In another repository"));
      if (!el) throw new Error("no foreign link");
      return el;
    });
    expect(far.textContent).toContain("←");
    expect(within(far).queryAllByRole("button")).toEqual([]);
  });

  it("site menu: the item shows the text in place of an address to edit", () => {
    const nop = vi.fn();
    render(SiteMenu, {
      items: [{ id: "i", label: "Away", depth: 0, elsewhere: text(ELSEWHERE) }],
      pages: [],
      onrename: nop,
      onhref: nop,
      onshift: nop,
      onaddpage: nop,
      onaddlink: nop,
    });
    expect(screen.getByText(text(ELSEWHERE))).toBeTruthy();
    expect(screen.queryByLabelText("Address of Away")).toBeNull();
  });

  it("unsaved changes: the far end is not given the title of the record here with its id", () => {
    const far = { ...outbound("aaaaaaaa1", "bbbbbbbb1"), change: "created" as const };
    const { groups } = groupChanges({ relations: [far] }, (id) => `Local ${id}`);
    expect(groups[0].items[0].title).toBe(`Local aaaaaaaa1 ${TYPE} ${text("bbbbbbbb1")}`);
  });

  it("agent activity: a link an agent makes to a record elsewhere is put down to the record here", async () => {
    const repo = await load("gallery.srsj");
    const [here, there] = listRecords(repo).map((r) => r.instanceId);
    withForeignLinks(repo, [outbound(here, there)]);
    const id = listRelations(repo).find((r) => r.targetRepositoryId)?.relationId;
    const session = {
      set_actor: vi.fn(),
      clear_write_guard: vi.fn(),
      handle: () => "{}",
      is_initialized: () => true,
      take_write_summary: () =>
        JSON.stringify({
          tool: "relation_create",
          changed: [{ target: "relation", id, kind: "created" }],
        }),
    };
    const over = new Proxy(repo, {
      get: (t, k) => (k === "open_mcp_session" ? () => session : Reflect.get(t, k)),
    });
    const onWrite = vi.fn();
    let frame: { handle(text: string): unknown } | undefined;
    const attach = async (h: typeof frame) => {
      frame = h;
    };
    const entry = { host: { detach: vi.fn(), attach }, session: null } as never;
    openAgentSession(entry, { id: "agent:a", label: "A" } as never, over, { guard: () => null, onWrite, onGuardError: vi.fn() } as never);
    frame?.handle(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call" }));
    expect(onWrite).toHaveBeenCalledWith(expect.objectContaining({ instanceId: here }));
  });
});

// @vitest-environment node
/**
 * A relation may have one end in another repository, and the record there may have the SAME instance id
 * as one here (srs-web#876, RFC-062 [R9]). Every path that writes or deletes, on the REAL engine and
 * links it stores itself (foreign-links.ts): none may take the foreign record for the local one, and
 * none may lose, move or strip the link.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ELSEWHERE, type Held, foreignLinks, withForeignLinks } from "./foreign-links";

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
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "foreign-ends.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "foreign-ends.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  const text = readFileSync(path.join(__dirname, "../e2e/fixtures", fixture), "utf8");
  return mod.SrsRepository.load(text) as SrsRepository;
}

/** `source` is a record of the other repository, `target` one of this. */
const inbound = (relationType: string, source: string, target: string): Held => ({
  relationType,
  sourceInstanceId: source,
  sourceRepositoryId: ELSEWHERE,
  targetInstanceId: target,
});
/** `source` is a record of this repository, `target` one of the other. */
const outbound = (relationType: string, source: string, target: string): Held => ({
  relationType,
  sourceInstanceId: source,
  targetInstanceId: target,
  targetRepositoryId: ELSEWHERE,
});
const UNKNOWN = "cccccccc-0000-4000-8000-00000000000c"; // an id nothing here has

describe.skipIf(!haveBindings)("essay: delete forever", () => {
  async function binned() {
    const doc = await import("../src/lib/essay/essay-document.js");
    const client = await import("../src/lib/srs-client.js");
    const { COMMENTS_ON } = await import("../src/lib/comments.js");
    const repo = await load("essay-pool.srsj");
    const model = () => doc.loadEssay(repo, doc.listEssays(repo)[0].id, { repair: true });
    const [gone, other] = Object.keys(model().paragraphs);
    doc.binParagraph(repo, model(), gone);
    return { doc, client, repo, model, gone, other, type: COMMENTS_ON };
  }

  it("keeps the local record that has the id of a comment in another repository", async () => {
    const { doc, client, repo, model, gone, other, type } = await binned();
    withForeignLinks(repo, [inbound(type, other, gone)]);
    doc.deleteForever(repo, model(), gone);
    expect(client.getRecord(repo, gone)).toBeNull();
    expect(client.getRecord(repo, other)).not.toBeNull();
  });

  it("completes when the comment's id is unknown here", async () => {
    const { doc, client, repo, model, gone, type } = await binned();
    withForeignLinks(repo, [inbound(type, UNKNOWN, gone)]);
    doc.deleteForever(repo, model(), gone);
    expect(client.getRecord(repo, gone)).toBeNull();
  });
});

describe.skipIf(!haveBindings)("essay: comments and domain", () => {
  it("a comment here on a paragraph elsewhere is not shown, or filed, as one on the local paragraph", async () => {
    const doc = await import("../src/lib/essay/essay-document.js");
    const c = await import("../src/lib/comments.js");
    const client = await import("../src/lib/srs-client.js");
    const repo = await load("essay-pool.srsj");
    const m = doc.loadEssay(repo, doc.listEssays(repo)[0].id, { repair: true });
    const [p, q] = Object.keys(m.paragraphs);
    const load_ = () => c.loadComments(repo, client.listTypes(repo));
    const before = load_()[p]?.length ?? 0;
    c.addComment(repo, q, "About q");
    const comment = load_()[q].at(-1)?.id as string;
    withForeignLinks(repo, [outbound(c.COMMENTS_ON, comment, p)]);
    expect(load_()[p]?.length ?? 0).toBe(before);
    expect(load_()[q].at(-1)?.id).toBe(comment);
  });

  it("choosing or clearing the domain keeps a link to a domain in another repository", async () => {
    const doc = await import("../src/lib/essay/essay-document.js");
    const dom = await import("../src/lib/essay/essay-domain.js");
    const repo = await load("essay-domain.srsj");
    const essay = doc.listEssays(repo)[0].id;
    const [a] = dom.listBoundaries(repo);
    const far = outbound(dom.WITHIN_BOUNDARY, essay, a.id); // the same id as the local domain
    withForeignLinks(repo, [far]);
    expect(dom.boundaryOf(repo, essay)).toBeNull();
    dom.setBoundary(repo, essay, a.id); // not "already set": that one is elsewhere
    expect(dom.boundaryOf(repo, essay)).toBe(a.id);
    dom.setBoundary(repo, essay, null);
    expect(dom.boundaryOf(repo, essay)).toBeNull();
    expect(foreignLinks(repo)).toEqual([far]);
  });
});

describe.skipIf(!haveBindings)("site editor", () => {
  async function open() {
    const repo = await load("site.srsj");
    const { findSite } = await import("../src/lib/site/site-views.js");
    const model = await import("../src/lib/site/site-model.js");
    const edit = await import("../src/lib/site/site-edit.js");
    const menu = await import("../src/lib/site/site-menu.js");
    const client = await import("../src/lib/srs-client.js");
    const document = await import("../src/lib/document.js");
    const site = findSite(repo);
    if (!site) throw new Error("no site");
    const pageOf = (key: string) => {
      const p = model.listPages(repo, site).find((x) => x.key === key);
      if (!p) throw new Error(`no page ${key}`);
      return p;
    };
    const home = pageOf("home");
    const blocks = () => model.pageBlocks(repo, home);
    const blockOf = (type: string) => {
      const b = blocks().find((x) => x.record.typeName === type);
      if (!b) throw new Error(`no ${type}`);
      return b;
    };
    const group = blockOf("faq-group");
    return { repo, site, home, pageOf, blocks, blockOf, group, model, edit, menu, client, document };
  }

  it("swap-in keeps a draft's link to a group elsewhere, and still leaves its local group", async () => {
    const { repo, home, blockOf, group, edit } = await open();
    const [q1, q2] = group.items;
    const alt = edit.alternativesFor(repo, home, q1.id)[0];
    const far = inbound("contains", group.id, alt); // a group elsewhere with the local group's id
    withForeignLinks(repo, [far]);
    edit.swapIn(repo, home, alt, q1.id);
    expect(foreignLinks(repo)).toEqual([far]);
    expect(blockOf("faq-group").items.map((i) => i.id)).toEqual([alt, q2.id]);
  });

  it("swap-in keeps the replaced block's link to a group elsewhere", async () => {
    const { repo, home, blocks, group, edit } = await open();
    const q1 = group.items[0];
    const alt = edit.alternativesFor(repo, home, q1.id)[0];
    const far = inbound("contains", UNKNOWN, q1.id);
    withForeignLinks(repo, [far]);
    edit.swapIn(repo, home, alt, q1.id);
    expect(foreignLinks(repo)).toEqual([far]);
    expect(blocks().find((b) => b.id === group.id)?.items[0].id).toBe(alt);
  });

  it("a group elsewhere neither nests a block nor holds it in place", async () => {
    const { repo, home, blocks, blockOf, group, edit } = await open();
    const hero = blockOf("hero");
    withForeignLinks(repo, [inbound("contains", group.id, hero.id)]);
    expect(edit.nestItems(repo, home.containerId)).toBe(false);
    edit.moveBlock(repo, home, hero.id, { id: null, zone: "after" });
    expect(blocks().at(-1)?.id).toBe(hero.id);
  });

  it("a group here that holds a record elsewhere does not take the local block with its id", async () => {
    const { repo, blocks, blockOf, group } = await open();
    const hero = blockOf("hero");
    withForeignLinks(repo, [outbound("contains", group.id, hero.id)]);
    expect(blocks().some((b) => b.id === hero.id)).toBe(true);
  });

  it("delete forever keeps a record that a record elsewhere derives from", async () => {
    const { repo, home, group, edit, client } = await open();
    const q2 = group.items[1].id;
    const far = inbound("derived-from", UNKNOWN, q2);
    withForeignLinks(repo, [far]);
    edit.toBin(repo, home, group.id);
    edit.deleteForever(repo, home, group.id);
    expect(client.getRecord(repo, group.id)).toBeNull();
    expect(client.getRecord(repo, q2)).not.toBeNull();
    expect(foreignLinks(repo)).toEqual([far]);
  });

  it("a draft derived from a record elsewhere is no alternative for the local block with its id", async () => {
    const { repo, home, group, blockOf, edit } = await open();
    const alt = edit.alternativesFor(repo, home, group.items[0].id)[0];
    const hero = blockOf("hero");
    withForeignLinks(repo, [outbound("derived-from", alt, hero.id)]);
    expect(edit.alternativesFor(repo, home, hero.id)).toEqual([]);
  });

  it("undo gives a menu item its page elsewhere back, with the repository and the id unchanged", async () => {
    const { repo, site, pageOf, menu, client, document } = await open();
    const menuId = menu.findMenu(repo) as string;
    const id = menu.addMenuPage(repo, site, pageOf("about"));
    // The record elsewhere has the menu item's own id: undo gives the ITEM a new id, never the link's far end.
    withForeignLinks(repo, [outbound("uses", id, id)]);
    const snap = () => document.snapshotDocument(repo, [menuId], [], menu.MENU_RELATIONS);
    const history = new document.DocumentHistory();
    const before = snap();
    client.removeContainerMember(repo, menuId, id);
    client.deleteRecord(repo, id, true);
    history.push(before, snap());
    expect(foreignLinks(repo)).toEqual([]);
    history.undo(repo);
    const back = menu.menuItems(repo, menuId).at(-1)?.id;
    expect(back).not.toBe(id);
    expect(foreignLinks(repo)).toEqual([
      expect.objectContaining({
        relationType: "uses",
        sourceInstanceId: back,
        targetInstanceId: id,
        targetRepositoryId: ELSEWHERE,
      }),
    ]);
    history.redo(repo);
    expect(foreignLinks(repo)).toEqual([]);
    history.undo(repo);
    expect(foreignLinks(repo)).toEqual([
      expect.objectContaining({ targetInstanceId: id, targetRepositoryId: ELSEWHERE }),
    ]);
  });

  it("a menu item whose page is elsewhere says so, takes no address, and stops the export", async () => {
    const { repo, site, pageOf, menu } = await open();
    const menuId = menu.findMenu(repo) as string;
    const id = menu.addMenuLink(repo, site, "Away", "/away");
    withForeignLinks(repo, [outbound("uses", id, pageOf("about").anchorId)]);
    const item = menu.menuItems(repo, menuId).at(-1);
    expect(item?.pageKey).toBeUndefined();
    expect(item?.elsewhere).toMatch(/^In another repository \(/);
    expect(() => menu.setMenuHref(repo, id, "/x")).toThrow("goes to a page");
    expect(() => menu.exportMenu(repo, site)).toThrow("another repository");
  });
});

describe.skipIf(!haveBindings)("other writers", () => {
  it("a duplicate's copied link keeps the repository of its far end, even at the original's own id", async () => {
    const { duplicateRecord } = await import("../src/lib/record-duplication.js");
    const client = await import("../src/lib/srs-client.js");
    const repo = await load("essay-domain.srsj");
    const { sourceInstanceId: id, relationType } = client.listRelations(repo)[0];
    const source = client.getRecord(repo, id);
    if (!source) throw new Error("no record");
    const { record } = duplicateRecord(repo, source, {
      relations: [
        { relationType, sourceId: id, targetId: id, targetRepositoryId: ELSEWHERE },
      ],
    });
    expect(foreignLinks(repo)).toEqual([
      expect.objectContaining({
        sourceInstanceId: record.instanceId,
        targetInstanceId: id,
        targetRepositoryId: ELSEWHERE,
      }),
    ]);
  });

  it("a duplicate gets a copied link whose source is elsewhere, even at the original's own id", async () => {
    const { duplicateRecord } = await import("../src/lib/record-duplication.js");
    const client = await import("../src/lib/srs-client.js");
    const repo = await load("essay-domain.srsj");
    const { sourceInstanceId: id, relationType } = client.listRelations(repo)[0];
    const source = client.getRecord(repo, id);
    if (!source) throw new Error("no record");
    const { record } = duplicateRecord(repo, source, {
      relations: [
        { relationType, sourceId: id, sourceRepositoryId: ELSEWHERE, targetId: id },
      ],
    });
    expect(foreignLinks(repo)).toEqual([inbound(relationType, id, record.instanceId)]);
  });

  it("a record affirmed elsewhere does not hide the local suggestion with the same id", async () => {
    const m = await import("../src/lib/method/method-document.js");
    const client = await import("../src/lib/srs-client.js");
    const repo = await load("method.srsj");
    const { suggestions, affirmed } = m.loadMethod(repo).containers;
    const make = (container: string | undefined, title: string) => {
      const { instanceId } = client.createRecord(repo, m.CLUSTER_TYPE_ID, 1, { fieldValues: { title } });
      client.addContainerMember(repo, container as string, instanceId);
      return instanceId;
    };
    const suggestion = make(suggestions, "Suggested here");
    const fork = make(affirmed, "Affirmed here");
    withForeignLinks(repo, [outbound("derived-from", fork, suggestion), inbound("derived-from", fork, suggestion)]);
    expect(m.loadMethod(repo).byId.has(suggestion)).toBe(true);
  });
});

describe.skipIf(!haveBindings)("a stored link, read back", () => {
  it("survives a save, is read with its repository everywhere, and can be deleted", async () => {
    const client = await import("../src/lib/srs-client.js");
    const first = await load("gallery.srsj");
    const [a, b] = client.listRecords(first).map((r) => r.instanceId);
    const links = [outbound("derived-from", a, b), inbound("derived-from", a, b)];
    withForeignLinks(first, links);
    const repo = (first.constructor as unknown as { load(t: string): typeof first }).load(
      client.exportSrsj(first)
    );
    expect(foreignLinks(repo)).toHaveLength(2);
    expect(foreignLinks(repo)).toEqual(expect.arrayContaining(links));
    const elsewhere = (id: string) =>
      client.neighbours(repo, id).neighbours.filter((n) => n.neighbour.repositoryId === ELSEWHERE);
    expect(elsewhere(a).map((n) => [n.direction, n.neighbour.instanceId])).toEqual([["out", b]]);
    expect(elsewhere(b).map((n) => [n.direction, n.neighbour.instanceId])).toEqual([["in", a]]);
    // The one coming in holds the record; without it the record goes.
    const into = client.listRelations(repo, { target: b });
    expect(into.some((r) => r.sourceRepositoryId === ELSEWHERE)).toBe(true);
    expect(() => client.deleteRecord(repo, b)).toThrow(
      expect.objectContaining({ code: "record-has-inbound-relations" })
    );
    for (const r of into) client.deleteRelation(repo, r.relationId);
    client.deleteRecord(repo, b);
    // The link going out names the record elsewhere, so it outlives the one here with that id.
    expect(foreignLinks(repo)).toEqual([links[0]]);
  });

  it("a link written by hand that names its own repository is not called one to another", async () => {
    const { markSaved, readChanges } = await import("../src/lib/document-changes.js");
    const client = await import("../src/lib/srs-client.js");
    const first = await load("gallery.srsj");
    const srsj = JSON.parse(client.exportSrsj(first));
    const [file, link] = Object.entries<Held & { relationId: string }>(srsj.data).find(([f]) =>
      f.startsWith("relations/")
    ) as [string, Held & { relationId: string }];
    srsj.data[file] = { ...link, targetRepositoryId: srsj.manifest.repositoryId.toUpperCase() };
    const repo = (first.constructor as unknown as { load(t: string): typeof first }).load(
      JSON.stringify(srsj)
    );
    markSaved(repo);
    client.deleteRelation(repo, link.relationId);
    const { groups } = readChanges(repo, (id) => `Local ${id}`);
    expect(groups.flatMap((g) => g.items.map((i) => i.title))).toEqual([
      `Local ${link.sourceInstanceId} ${link.relationType} Local ${link.targetInstanceId}`,
    ]);
  });
});

describe("the client", () => {
  const raw = { relationId: "r", relationType: "t", sourceInstanceId: "a", targetInstanceId: "b" };
  it("keeps the repository of a foreign end on every relation it reads or writes", async () => {
    const client = await import("../src/lib/srs-client.js");
    const far = { ...raw, targetRepositoryId: ELSEWHERE };
    const near = { ...raw, sourceRepositoryId: ELSEWHERE };
    const sent: string[] = [];
    const repo = {
      list_relations: () => [far, near, raw],
      create_relation: (json: string) => {
        sent.push(json);
        return far;
      },
      remove_from_precedes_chain: () => ({ created: [], removed: [near] }),
    } as never;
    expect(client.listRelations(repo)).toMatchObject([far, near, raw]);
    expect(client.listRelations(repo)[2].targetRepositoryId).toBeUndefined();
    const { relationId: _, ...input } = far;
    expect(client.createRelation(repo, input)).toMatchObject(far);
    expect(JSON.parse(sent[0])).toEqual(input);
    expect(client.removeFromPrecedesChain(repo, { instanceId: "a" }).removed).toMatchObject([near]);
  });
});

/**
 * These answer with links to other repositories too, so whoever reads ends from them must look at the
 * repository. Everyone else calls `localRelations`. A new name here needs a reason.
 */
const READS_FOREIGN_ENDS: Record<string, Record<string, string>> = {
  listRelations: {
    "agent-host.ts": "names the record a written link touches: the local end",
    "document.ts": "undo recreates a link whole",
    "governance/GovernanceShell.svelte": "lists a decision's links, foreign ones as text",
    "link-proposals.ts": "a proposal may point at a record elsewhere",
    "relation-ends.ts": "the local-only view itself",
    "site/site-edit.ts": "delete forever keeps what a record elsewhere derives from",
    "site/site-menu.ts": "an item whose page is elsewhere is not an item with no page",
    "srs-client.ts": "defines it",
  },
  neighbours: {
    "editor/document-ops.ts": "a link from elsewhere also holds a block (srs-web#887)",
    "generic/RelationMap.svelte": "draws one elsewhere as a text node, and no line to it",
    "lens/lens-data.ts": "lists one elsewhere as a text row",
    "srs-client.ts": "defines it",
  },
  contextRecord: {
    "essay/essay-document.ts": "the essay margin names one elsewhere",
    "instance-notes.ts": "the notes margin names one elsewhere",
    "srs-client.ts": "defines it",
  },
};
it.each(Object.entries(READS_FOREIGN_ENDS))("only the listed files call %s", (name, files) => {
  const lib = path.resolve(__dirname, "../src/lib");
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = path.join(d, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  const users = walk(lib)
    .filter((p) => /\.(ts|svelte)$/.test(p) && !p.includes("srs_bindings"))
    // A call, or the name in an import or export list, where it may be renamed.
    .filter((p) =>
      new RegExp(`\\b${name}\\(|\\b(im|ex)port\\s*\\{[^}]*\\b${name}\\b`).test(readFileSync(p, "utf8"))
    )
    .map((p) => path.relative(lib, p));
  expect(users.filter((p) => !(p in files))).toEqual([]);
});

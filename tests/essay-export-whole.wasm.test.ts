// @vitest-environment node
/**
 * An essay is exported whole (srs-web#634): the essay container declares its draft, Bin, comments and
 * references containers as children and holds the editor state, so one slice export of the essay
 * container carries everything the essay needs. Run against the REAL engine.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

const bindings = path.resolve(__dirname, "../src/lib/srs_bindings");
const haveBindings = existsSync(path.join(bindings, "srs_bindings_bg.wasm"));
if (process.env.CI && !haveBindings) {
  it("real WASM bindings are present in CI", () => {
    throw new Error("src/lib/srs_bindings missing: run npm run fetch-bindings before vitest in CI");
  });
}
const ESSAY_PACKAGE_ID = "5b14a4d4-ec08-4e5b-be75-c183aec90c40";

/** The entries of a ZIP (stored or deflated): path -> text. Enough to read a slice archive. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const b = Buffer.from(bytes);
  let eocd = b.length - 22;
  while (eocd >= 0 && b.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  const count = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const extraLen = b.readUInt16LE(p + 30);
    const commentLen = b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.toString("utf8", p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const raw = b.subarray(dataStart, dataStart + size);
    out.set(name, (method === 8 ? inflateRawSync(raw) : raw).toString("utf8"));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

describe.skipIf(!haveBindings)("an essay is exported whole on the real engine", () => {
  it("one slice of the essay container carries the paragraphs, editor state, Bin, comments and references", async () => {
    const doc = await import("../src/lib/essay/essay-document.js");
    const { addComment } = await import("../src/lib/comments.js");
    const { bundledPackage } = await import("../src/lib/packages/bundles.js");
    const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
    mkdirSync(dir, { recursive: true });
    copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "essay-whole.mjs"));
    const mod = await import(/* @vite-ignore */ path.join(dir, "essay-whole.mjs"));
    mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
    const repo = mod.SrsRepository.load(
      readFileSync(path.join(bindings, "governance-seed.srsj"), "utf8")
    );
    repo.install_package_bundle(bundledPackage(ESSAY_PACKAGE_ID) as string, "{}");

    const essayId = doc.newEssay(repo, "Whole");
    let m = doc.loadEssay(repo, essayId);
    const kept = doc.addParagraph(repo, m);
    doc.setBody(repo, kept, "Kept text.");
    m = doc.loadEssay(repo, essayId);
    const binned = doc.addParagraph(repo, m);
    doc.setBody(repo, binned, "Binned text.");
    m = doc.loadEssay(repo, essayId);
    doc.binParagraph(repo, m, binned);
    m = doc.loadEssay(repo, essayId);
    addComment(repo, kept, "A comment.", m.commentsContainerId);
    const [source] = doc.addReferences(repo, m, { urls: ["https://example.com/a"] }, kept);
    m = doc.loadEssay(repo, essayId);

    // the container declares every area, and holds the editor state
    const container = repo.get_container(m.containerId);
    const kids = container.childContainerIds ?? [];
    for (const area of [
      m.draftContainerId,
      m.binContainerId,
      m.commentsContainerId,
      m.referencesContainerId,
    ])
      expect(kids, `area ${area}`).toContain(area);
    expect(
      (container.memberInstanceIds ?? []).map((e: { instanceId: string }) => e.instanceId)
    ).toContain(m.stateId);

    const { bytes } = doc.essaySnapshot(repo, m);
    const entries = unzip(bytes);
    const everything = [...entries.entries()].map(([k, v]) => `${k}\n${v}`).join("\n");
    // every record the essay needs travels in the slice: paragraphs (kept and binned), the editor
    // state, the comment and the reference (with its link to the paragraph)
    for (const [what, id] of [
      ["kept paragraph", kept],
      ["binned paragraph", binned],
      ["editor state", m.stateId],
      ["reference", source],
      ["draft container", m.draftContainerId],
      ["bin container", m.binContainerId],
      ["comments container", m.commentsContainerId],
      ["references container", m.referencesContainerId],
    ] as const)
      expect(everything, what).toContain(id as string);
    expect(everything).toContain("A comment.");
    expect(everything).toContain("https://example.com/a");

    // the references export renders what the essay refers to, filed in its references container
    expect(doc.essayReferences(repo, m)).toContain("https://example.com/a");

    // a copy gets its own areas and editor state, never the original's
    const copyId = doc.copyEssay(repo, m);
    const copied = doc.loadEssay(repo, copyId);
    const copyContainer = repo.get_container(copied.containerId);
    expect(copyContainer.childContainerIds ?? []).not.toContain(m.commentsContainerId);
    expect(copyContainer.childContainerIds ?? []).toContain(copied.commentsContainerId);
    expect(copied.stateId).not.toBe(m.stateId);
    expect(
      (copyContainer.memberInstanceIds ?? []).map((e: { instanceId: string }) => e.instanceId)
    ).not.toContain(m.stateId);

    // an essay made before #634 (no declared areas, state outside the container) is repaired on load
    const { updateContainer, removeContainerMember } = await import("../src/lib/srs-client.js");
    updateContainer(repo, m.containerId, { childContainerIds: [] });
    removeContainerMember(repo, m.containerId, m.stateId as string);
    expect(repo.get_container(m.containerId).childContainerIds ?? []).toEqual([]);
    const repaired = doc.loadEssay(repo, essayId, { repair: true });
    expect(repaired.repairError ?? null).toBeNull();
    const after = repo.get_container(m.containerId);
    expect([...(after.childContainerIds ?? [])].sort()).toEqual(
      [m.draftContainerId, m.binContainerId, m.commentsContainerId, m.referencesContainerId]
        .filter(Boolean)
        .sort()
    );
    expect(
      (after.memberInstanceIds ?? []).map((e: { instanceId: string }) => e.instanceId)
    ).toContain(m.stateId);
    expect(repaired.entries.map((e) => e.instanceId)).not.toContain(m.stateId as string);
  });
});

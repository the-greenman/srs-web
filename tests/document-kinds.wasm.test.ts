// @vitest-environment node
/**
 * Document kinds against the REAL engine (srs-web#847, ADR-033): the essay bundle with its `essay`
 * Composition tagged as a kind is found as one, its guard is the essay guard (decision 82fbca88), and
 * the same document tagged `agents-write` lets an agent write a paragraph body.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const bindings = path.resolve(__dirname, "../src/lib/srs_bindings");
const haveBindings = existsSync(path.join(bindings, "srs_bindings_bg.wasm"));
if (process.env.CI && !haveBindings) {
  it("real WASM bindings are present in CI", () => {
    throw new Error("src/lib/srs_bindings missing: run npm run fetch-bindings before vitest in CI");
  });
}
const ESSAY_PACKAGE_ID = "5b14a4d4-ec08-4e5b-be75-c183aec90c40";

async function essayRepo(tags: string[]) {
  const { bundledPackage } = await import("../src/lib/packages/bundles.js");
  const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "document-kinds.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "document-kinds.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  const repo = mod.SrsRepository.load(
    readFileSync(path.join(bindings, "governance-seed.srsj"), "utf8")
  );
  const bundle = JSON.parse(bundledPackage(ESSAY_PACKAGE_ID) as string);
  for (const c of bundle.compositions)
    if (c.name === "essay") c.tags = [...(c.tags ?? []), ...tags];
  repo.install_package_bundle(JSON.stringify(bundle), "{}");
  return repo;
}

// biome-ignore lint/suspicious/noExplicitAny: the WASM session is untyped here, as in essay-guard.wasm.test.ts
function agent(repo: { open_mcp_session(): any }, guard: unknown) {
  const session = repo.open_mcp_session();
  session.set_write_guard(JSON.stringify(guard));
  let n = 0;
  const rpc = (method: string, params?: unknown) =>
    JSON.parse(
      session.handle(JSON.stringify({ jsonrpc: "2.0", id: ++n, method, params })) ?? "null"
    );
  rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "t", version: "0" },
  });
  session.handle(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  return (name: string, args: unknown) => rpc("tools/call", { name, arguments: args });
}

describe.skipIf(!haveBindings)("document kinds on the real engine", () => {
  it("finds the essay as a kind and builds exactly the essay guard from it", async () => {
    const kinds = await import("../src/lib/document-kinds.js");
    const doc = await import("../src/lib/essay/essay-document.js");
    const { ESSAY_TYPE_ID } = await import("../src/lib/essay/type-registry.js");
    const repo = await essayRepo(["document", "fill-only:paragraph_title"]);

    const found = kinds.findDocumentKinds(repo);
    expect(found).toHaveLength(1);
    const kind = found[0];
    expect(kind.anchorTypeId).toBe(ESSAY_TYPE_ID);
    expect([...kind.dispatch.keys()].sort()).toEqual([
      "com.mudemocracy.essay/image_paragraph",
      "com.mudemocracy.essay/paragraph",
    ]);
    expect(kind.policy).toEqual(doc.ESSAY_POLICY);

    const essayId = doc.newEssay(repo, "Kind");
    const p = doc.addParagraph(repo, doc.loadEssay(repo, essayId));
    const m = doc.loadEssay(repo, essayId);
    const ids = {
      anchorId: m.essayId,
      containerId: m.containerId,
      stateId: m.stateId,
      draftContainerId: m.draftContainerId,
      binContainerId: m.binContainerId,
      commentsContainerId: m.commentsContainerId,
      referencesContainerId: m.referencesContainerId,
    };
    expect(kinds.documentWriteGuard(ids, kind.policy)).toEqual(doc.essayWriteGuard(m));

    const tool = agent(repo, kinds.documentWriteGuard(ids, kind.policy));
    const edit = tool("record_update", { instanceId: p, fieldValues: { body: "Agent text." } });
    expect(edit.result.isError, JSON.stringify(edit)).toBe(true);
  });

  it("lets an agent write a member body when the kind is tagged agents-write", async () => {
    const kinds = await import("../src/lib/document-kinds.js");
    const doc = await import("../src/lib/essay/essay-document.js");
    const repo = await essayRepo(["document", "agents-write"]);
    const [kind] = kinds.findDocumentKinds(repo);
    expect(kind.policy).toEqual({ agentsWrite: true, fillOnlyFields: [] });

    const essayId = doc.newEssay(repo, "Open");
    const p = doc.addParagraph(repo, doc.loadEssay(repo, essayId));
    const m = doc.loadEssay(repo, essayId);
    const tool = agent(
      repo,
      kinds.documentWriteGuard(
        { anchorId: m.essayId, containerId: m.containerId, stateId: m.stateId },
        kind.policy
      )
    );
    const edit = tool("record_update", { instanceId: p, fieldValues: { body: "Agent text." } });
    expect(edit.result, JSON.stringify(edit)).toBeDefined();
    expect(edit.result.isError, JSON.stringify(edit)).toBeFalsy();
    expect(doc.loadEssay(repo, essayId).paragraphs[p].body).toBe("Agent text.");

    const added = tool("record_create", {
      type: "com.mudemocracy.essay/paragraph",
      containerId: m.containerId,
      fieldValues: { body: "An agent's new paragraph." },
    });
    expect(added.result, JSON.stringify(added)).toBeDefined();
    expect(added.result.isError, JSON.stringify(added)).toBeFalsy();

    for (const [name, args] of [
      ["record_update", { instanceId: m.essayId, fieldValues: { title: "Agent title" } }],
      ["container_member_remove", { containerId: m.containerId, instanceId: m.essayId }],
      ["container_member_remove", { containerId: m.containerId, instanceId: p }],
    ] as const) {
      const r = tool(name, args);
      expect(r.result?.isError ?? !!r.error, `${name} ${JSON.stringify(r)}`).toBe(true);
    }
  });

  it("finds no kind when no Composition is tagged document", async () => {
    const kinds = await import("../src/lib/document-kinds.js");
    expect(kinds.findDocumentKinds(await essayRepo([]))).toEqual([]);
  });
});

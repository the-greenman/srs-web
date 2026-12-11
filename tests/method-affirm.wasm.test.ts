// @vitest-environment node
/**
 * Affirming structure re-points links on the REAL engine (srs-web#546, srs-rust#1377/#1395): a problem
 * held in a cluster and by a persona is affirmed, then the cluster and the persona are affirmed. The
 * affirmed problem must end up linked to the affirmed cluster and persona (not to the suggestions), in
 * either order, and the editor must show the affirmed cluster as the problem's cluster.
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

async function engine() {
  const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "affirm.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "affirm.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  return mod;
}
const fixture = () => readFileSync(path.join(__dirname, "../e2e/fixtures/method.srsj"), "utf8");

describe.skipIf(!haveBindings)("affirming structure re-points links on the real engine", () => {
  for (const order of [
    ["problem", "cluster", "persona"],
    ["cluster", "persona", "problem"],
  ] as const) {
    it(`affirmed problem links to the affirmed cluster and persona (${order.join(", ")})`, async () => {
      const m = await import("../src/lib/method/method-document.js");
      const c = await import("../src/lib/srs-client.js");
      const repo = (await engine()).SrsRepository.load(fixture());
      repo.set_actor(JSON.stringify({ kind: "human", id: "local:owner" }));
      const sug = loadSuggestions(m, repo);

      const make = (typeId: string, title: string, extra: Record<string, unknown> = {}) => {
        const id = c.createRecord(repo, typeId, 1, { fieldValues: { title, ...extra } }).instanceId;
        c.addContainerMember(repo, sug, id);
        return id;
      };
      const cluster = make(m.CLUSTER_TYPE_ID, "A cluster");
      const persona = make(m.PERSONA_TYPE_ID, "A persona");
      const problem = make(m.PROBLEM_TYPE_ID, "A problem", { problem_id: "SP-900", statement: "A statement" });
      c.createRelation(repo, { relationType: "contains", sourceInstanceId: cluster, targetInstanceId: problem });
      c.createRelation(repo, { relationType: m.HELD_BY, sourceInstanceId: problem, targetInstanceId: persona });

      const ids: Record<string, string> = { problem, cluster, persona };
      const forks: Record<string, string> = {};
      for (const kind of order) forks[kind] = m.affirmRecord(repo, m.loadMethod(repo), ids[kind], kind);

      const edges = c.listRelations(repo, {}).map((r) => `${r.relationType}:${r.sourceInstanceId}>${r.targetInstanceId}`);
      expect(edges).toContain(`contains:${forks.cluster}>${forks.problem}`);
      expect(edges).toContain(`${m.HELD_BY}:${forks.problem}>${forks.persona}`);

      const model = m.loadMethod(repo);
      const shown = model.byId.get(forks.problem) as { cluster?: { id: string }; personas: { id: string }[] };
      expect(shown.cluster?.id).toBe(forks.cluster);
      expect(shown.personas.map((p) => p.id)).toEqual([forks.persona]);
      expect(repo.validate().summary.errors).toBe(0);
    });
  }
});

function loadSuggestions(m: typeof import("../src/lib/method/method-document.js"), repo: never): string {
  const id = m.loadMethod(repo).containers.suggestions;
  if (!id) throw new Error("fixture has no Suggestions container");
  return id;
}

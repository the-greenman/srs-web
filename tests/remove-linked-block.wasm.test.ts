// @vitest-environment node
/**
 * Removing a block that another record links to (srs-web#885), on the REAL engine: the engine refuses to
 * delete it, so nothing may change and the person must be told which record holds it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { removeComponent } from "../src/lib/editor/document-ops.js";
import {
  type SrsRepository,
  addContainerMember,
  addContainerMemberRelative,
  createContainer,
  createRelation,
  getContainerOutline,
  listContainers,
  listRecords,
  listRelations,
  updateContainer,
} from "../src/lib/srs-client.js";
import { ELSEWHERE, withForeignLinks } from "./foreign-links";

const bindings = path.resolve(__dirname, "../src/lib/srs_bindings");
const haveBindings = existsSync(path.join(bindings, "srs_bindings_bg.wasm"));
if (process.env.CI && !haveBindings) {
  it("real WASM bindings are present in CI", () => {
    throw new Error("src/lib/srs_bindings missing: run npm run fetch-bindings before vitest in CI");
  });
}

/** A document with a chain of blocks, one of them in the middle with a block nested under it. */
async function load() {
  const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "remove-linked-block.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "remove-linked-block.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  const text = readFileSync(path.join(__dirname, "../e2e/fixtures/muSrs.srsj"), "utf8");
  const repo: SrsRepository = mod.SrsRepository.load(text);
  const chain = listRelations(repo, { relationType: "precedes" });
  const into = chain.find((r) => chain.some((n) => n.sourceInstanceId === r.targetInstanceId));
  if (!into) throw new Error("the fixture has no chain of three");
  const [first, block] = [into.sourceInstanceId, into.targetInstanceId];
  const next = chain.find((r) => r.sourceInstanceId === block)?.targetInstanceId as string;
  const container = listContainers(repo).find((c) =>
    getContainerOutline(repo, c.containerId).entries.some((e) => e.instanceId === block)
  )?.containerId as string;
  return { repo, container, first, block, next };
}
/** Everything the repository holds, relation ids included. */
const everything = (repo: SrsRepository) => JSON.parse(repo.export_srsj()).data;

describe.skipIf(!haveBindings)("remove a block another record links to", () => {
  it("changes nothing and names the record that links to it", async () => {
    const { repo, container, first, block, next } = await load();
    // A block nested under it: taking the block out of the outline and putting it back would flatten this.
    repo.remove_container_member(container, next);
    addContainerMemberRelative(repo, container, next, block, "into");
    createRelation(repo, {
      relationType: "derived-from",
      sourceInstanceId: first,
      targetInstanceId: block,
    });
    const before = everything(repo);
    const onMutation = vi.fn();

    let refusal = "";
    try {
      removeComponent(repo, { instanceId: block, containerId: container }, onMutation);
    } catch (e) {
      refusal = (e as Error).message;
    }

    expect(everything(repo)).toEqual(before);
    const label = listRecords(repo).find((r) => r.instanceId === first)?.displayLabel;
    expect(label).toBeTruthy();
    expect(refusal).toContain(label);
    expect(refusal).toContain("derived-from");
    expect(onMutation).not.toHaveBeenCalled();
  });

  it("changes nothing when the link comes from another repository, a precedes link included", async () => {
    for (const relationType of ["derived-from", "precedes"]) {
      const { repo: real, container, first, block } = await load();
      const repo = withForeignLinks(real, [
        {
          relationId: "in",
          relationType,
          sourceInstanceId: first, // the same id as the block before it, but elsewhere
          sourceRepositoryId: ELSEWHERE,
          targetInstanceId: block,
        },
      ]);
      const before = everything(repo);
      expect(() => removeComponent(repo, { instanceId: block, containerId: container })).toThrow(
        "In another repository"
      );
      expect(everything(repo)).toEqual(before);
    }
  });

  /** Remove the block: nothing stored may change. Answers what the person is told. */
  function refuse(repo: SrsRepository, block: string, container: string, cascade = false): string {
    const before = everything(repo);
    let refusal = "";
    try {
      removeComponent(repo, { instanceId: block, containerId: container, cascade });
    } catch (e) {
      refusal = (e as Error).message;
    }
    expect(everything(repo)).toEqual(before);
    return refusal;
  }

  it("changes nothing when the block is the anchor of another container, nested or not", async () => {
    const { repo, container, block } = await load();
    const { containerId } = createContainer(repo, { title: "Its own page" });
    addContainerMember(repo, containerId, block);
    updateContainer(repo, containerId, { anchorInstanceId: block });
    for (const cascade of [false, true])
      expect(refuse(repo, block, container, cascade)).toContain("main record of “Its own page”");
  });

  it("changes nothing when the block is the identity of its document's container", async () => {
    const { repo, container, block } = await load();
    updateContainer(repo, container, { identityInstanceId: block });
    expect(refuse(repo, block, container)).toContain("it is the main record of");
  });

  it("changes nothing when two blocks come before it: only one is taken out of the chain", async () => {
    const { repo, container, block, next } = await load();
    const after = listRelations(repo, { relationType: "precedes", source: next })[0];
    const other = listRecords(repo).find(
      (r) =>
        ![block, next, after?.targetInstanceId].includes(r.instanceId) &&
        !listRelations(repo, { source: r.instanceId }).length
    )?.instanceId as string;
    createRelation(repo, {
      relationType: "precedes",
      sourceInstanceId: other,
      targetInstanceId: block,
    });
    expect(refuse(repo, block, container).match(/\(precedes\)/g)).toHaveLength(2);
  });

  it("names the first three links and counts the rest", async () => {
    const { repo, container, block } = await load();
    const others = listRecords(repo)
      .filter((r) => r.instanceId !== block)
      .slice(0, 5);
    for (const r of others)
      createRelation(repo, {
        relationType: "derived-from",
        sourceInstanceId: r.instanceId,
        targetInstanceId: block,
      });
    const refusal = refuse(repo, block, container);
    expect(refusal.match(/\(derived-from\)/g)).toHaveLength(3);
    expect(refusal).toMatch(/ and 2 more$/);
  });

  it("still removes a block that only its own chain points at", async () => {
    const { repo, container, first, block, next } = await load();
    removeComponent(repo, { instanceId: block, containerId: container });
    expect(listRecords(repo).map((r) => r.instanceId)).not.toContain(block);
    expect(getContainerOutline(repo, container).entries.map((e) => e.instanceId)).not.toContain(
      block
    );
    expect(
      listRelations(repo, { relationType: "precedes", source: first }).map(
        (r) => r.targetInstanceId
      )
    ).toEqual([next]);
  });
});

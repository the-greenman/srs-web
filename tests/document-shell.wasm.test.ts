// @vitest-environment node
/**
 * A document kind other than the essay, on the REAL engine (srs-web#847, ADR-033): a test package
 * declares an outline anchor and a member type (spoken text, a note, seconds) and tags its Composition
 * `document` + `agents-write`. The essay model opens it: members get their own title and body fields,
 * the other fields come through, the editor state names it in `document` (essay 1.14.0), and its
 * guard is the kind's, not the essay's.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const bindings = path.resolve(__dirname, "../src/lib/srs_bindings");
const haveBindings = existsSync(path.join(bindings, "srs_bindings_bg.wasm"));
const ESSAY_PACKAGE_ID = "5b14a4d4-ec08-4e5b-be75-c183aec90c40";
const COMMENTS_PACKAGE_ID = "9092f84e-fb94-4f81-a523-0f7ef5b02194";
const AT = "2026-12-03T00:00:00Z";
const NS = "test.kinds";
const ID = {
  pkg: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a01",
  title: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a02",
  heading: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a03",
  spoken: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a04",
  note: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a05",
  seconds: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a06",
  outline: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a07",
  step: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a08",
  view: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a09",
  comp: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a0a",
  aside: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a0b",
  asideView: "6a1d3c2e-0d0b-4d8e-9a51-1f0e7c2b9a0c",
};

const field = (id: string, name: string, datatype: string) => ({
  $schema: "https://srs.semanticops.com/schema/2.0/field.json",
  id,
  namespace: NS,
  name,
  version: 1,
  description: name,
  aiGuidance: { purpose: name },
  fieldType: { datatype },
  createdAt: AT,
});
const assign = (fieldId: string, order: number) => ({ fieldId, order, required: false });

/** A minimal package bundle declaring one document kind. */
function kindBundle() {
  return {
    $schema: "https://srs.semanticops.com/schema/2.0/package-bundle.json",
    schemaVersion: "2.0",
    dataModelRevision: 12,
    mode: "bundled",
    packageId: ID.pkg,
    packageNamespace: NS,
    packageName: "kinds",
    packageVersion: "0.1.0",
    description: "A test document kind.",
    publishedAt: AT,
    packageDependencies: [
      {
        packageId: ESSAY_PACKAGE_ID,
        namespace: "com.mudemocracy.essay",
        name: "essay",
        version: "1.14.0",
      },
    ],
    dependencyRefs: [],
    fields: [
      field(ID.title, "title", "string"),
      field(ID.heading, "heading", "string"),
      field(ID.spoken, "spoken", "string"),
      field(ID.note, "note", "string"),
      field(ID.seconds, "seconds", "integer"),
    ],
    types: [
      {
        $schema: "https://srs.semanticops.com/schema/2.0/type.json",
        id: ID.outline,
        namespace: NS,
        name: "outline",
        version: 1,
        description: "An outline.",
        identityFieldId: ID.title,
        fields: [{ ...assign(ID.title, 0), required: true }],
        createdAt: AT,
      },
      {
        $schema: "https://srs.semanticops.com/schema/2.0/type.json",
        id: ID.step,
        namespace: NS,
        name: "step",
        version: 1,
        description: "A step.",
        identityFieldId: ID.heading,
        fields: [
          assign(ID.heading, 0),
          assign(ID.spoken, 1),
          assign(ID.note, 2),
          assign(ID.seconds, 3),
        ],
        createdAt: AT,
      },
      {
        $schema: "https://srs.semanticops.com/schema/2.0/type.json",
        id: ID.aside,
        namespace: NS,
        name: "aside",
        version: 1,
        description: "An aside: a note only.",
        fields: [assign(ID.note, 0)],
        createdAt: AT,
      },
    ],
    views: [
      {
        $schema: "https://srs.semanticops.com/schema/2.0/view.json",
        id: ID.view,
        namespace: NS,
        name: "step-view",
        version: 1,
        description: "A step.",
        compatibleTypes: [`${NS}/step`],
        exportConfig: { format: "markdown" },
        fieldViews: [
          { fieldId: ID.heading, order: 0, required: false, visible: false, labelMode: "none" },
          { fieldId: ID.spoken, order: 1, required: false, visible: true, labelMode: "none" },
          {
            fieldId: ID.note,
            order: 2,
            required: false,
            visible: false,
            labelMode: "inline",
            displayHint: "brief",
            displayLabel: "Note",
          },
          {
            fieldId: ID.seconds,
            order: 3,
            required: false,
            visible: false,
            labelMode: "inline",
            displayHint: "seconds",
            displayLabel: "Seconds",
          },
        ],
        createdAt: AT,
      },
      {
        $schema: "https://srs.semanticops.com/schema/2.0/view.json",
        id: ID.asideView,
        namespace: NS,
        name: "aside-view",
        version: 1,
        description: "An aside.",
        compatibleTypes: [`${NS}/aside`],
        exportConfig: { format: "markdown" },
        fieldViews: [
          { fieldId: ID.note, order: 0, required: false, visible: true, labelMode: "none" },
        ],
        createdAt: AT,
      },
    ],
    compositions: [
      {
        $schema: "https://srs.semanticops.com/schema/2.0/composition.json",
        id: ID.comp,
        namespace: NS,
        name: "outline",
        version: 1,
        description: "An outline, step by step.",
        rootTypeRefs: [{ typeId: ID.outline, typeVersion: 1 }],
        sections: [
          {
            sectionId: "steps",
            order: 0,
            source: { type: "container-subset", typeFilter: [`${NS}/step`, `${NS}/aside`] },
            renderViewId: ID.view,
            ordering: { source: "arranged" },
            emptyBehavior: "hide",
            typeDispatch: { [`${NS}/step`]: ID.view, [`${NS}/aside`]: ID.asideView },
          },
        ],
        exportConfig: { format: "markdown" },
        tags: ["document", "agents-write"],
        createdAt: AT,
      },
    ],
    lifecycles: [],
    relationTypes: [],
    vocabularies: [],
  };
}

async function kindRepo() {
  const { bundledPackage } = await import("../src/lib/packages/bundles.js");
  const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "document-shell.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "document-shell.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  const repo = mod.SrsRepository.load(
    readFileSync(path.join(bindings, "governance-seed.srsj"), "utf8")
  );
  for (const id of [COMMENTS_PACKAGE_ID, ESSAY_PACKAGE_ID])
    repo.install_package_bundle(bundledPackage(id) as string, "{}");
  repo.install_package_bundle(JSON.stringify(kindBundle()), "{}");
  return repo;
}

// Three bundle installs: well under 2 s alone, slower under the full suite's load.
describe.skipIf(!haveBindings)("a document kind other than the essay", { timeout: 30_000 }, () => {
  it("opens, adds and writes members through the essay model", async () => {
    const kinds = await import("../src/lib/document-kinds.js");
    const doc = await import("../src/lib/essay/essay-document.js");
    const repo = await kindRepo();
    const [kind] = kinds.findDocumentKinds(repo);
    expect(kind.anchorTypeId).toBe(ID.outline);

    const id = doc.newEssay(repo, "Plan", kind.anchorTypeId);
    expect(doc.listEssays(repo, kind.anchorTypeId).map((e) => e.id)).toEqual([id]);
    expect(doc.listEssays(repo)).toEqual([]); // not an essay
    let m = doc.loadEssay(repo, id, { kind, repair: true });
    expect(m.stateId).toBeTruthy();
    expect(m.newMember).toEqual({ typeId: ID.step, name: "step", bodyField: "spoken" });
    expect(m.policy).toEqual({ agentsWrite: true, fillOnlyFields: [] });

    const step = doc.addParagraph(repo, m, undefined, "Say this.");
    doc.setTitle(repo, step, "Opening", "heading");
    m = doc.loadEssay(repo, id, { kind });
    const p = m.paragraphs[step];
    expect(p.title).toBe("Opening");
    expect(p.body).toBe("Say this.");
    expect(p.member?.extra.map((f) => [f.name, f.label, f.hint])).toEqual([
      ["note", "Note", "brief"],
      ["seconds", "Seconds", "seconds"],
    ]);
    const seconds = p.member!.extra[1];
    doc.setMemberField(repo, step, seconds, "45");
    doc.setBody(repo, step, "Say this instead.", p.member!.bodyField);
    m = doc.loadEssay(repo, id, { kind });
    expect(m.paragraphs[step].member?.extra[1].value).toBe(45);
    expect(m.paragraphs[step].body).toBe("Say this instead.");
    expect(() => doc.setMemberField(repo, step, seconds, "soon")).toThrow(/number/);
    doc.setMemberField(repo, step, seconds, "");
    expect(
      doc.loadEssay(repo, id, { kind }).paragraphs[step].member?.extra[1].value
    ).toBeUndefined();

    // A new block after another is of its type; an empty title clears the field.
    doc.setTitle(repo, step, "", "heading");
    expect(doc.loadEssay(repo, id, { kind }).paragraphs[step].title).toBe("");
    m = doc.loadEssay(repo, id, { kind });
    const after = doc.addParagraph(repo, m, { id: step, zone: "after" }, "Next.");
    m = doc.loadEssay(repo, id, { kind });
    expect(m.paragraphs[after].member?.typeId).toBe(ID.step);
    const { addContainerMember, createRecord } = await import("../src/lib/srs-client.js");
    const aside = createRecord(repo, ID.aside, 1, {
      fieldValues: { note: "By the way." },
    }).instanceId;
    addContainerMember(repo, m.containerId, aside);
    m = doc.loadEssay(repo, id, { kind });
    expect(m.paragraphs[aside].body).toBe("By the way.");
    const next = doc.addParagraph(repo, m, { id: aside, zone: "after" }, "Also.");
    m = doc.loadEssay(repo, id, { kind });
    expect(m.paragraphs[next].member?.typeId).toBe(ID.aside);
    expect(doc.essayMarkdown(repo, m)).toContain("Say this instead.");
    expect(
      doc.agentHandoff({
        repositoryId: "r",
        essay: { id, title: "Plan" },
        containerId: m.containerId,
        policy: m.policy,
      })
    ).toContain("You may add paragraphs");

    expect(doc.essayWriteGuard(m)).toMatchObject({
      containerIds: [],
      instanceIds: [id, m.stateId],
    });
    const { availableEditors } = await import("../src/lib/editors/registry.js");
    const { listTypes } = await import("../src/lib/srs-client.js");
    const offered = availableEditors(repo, listTypes(repo)).find((o) => o.editor.id === "document");
    expect(offered?.unmet).toBeNull();
    // The kind's types, default first, named in words; add one explicitly; refuse one it does not hold.
    expect(m.memberTypes.map((t) => t.name)).toEqual(["step", "aside"]);
    expect(m.newMember.name).toBe("step");
    const picked = doc.addParagraph(repo, m, { id: step, zone: "after" }, "", ID.aside);
    m = doc.loadEssay(repo, id, { kind });
    expect(m.paragraphs[picked].member?.typeId).toBe(ID.aside);
    expect(() => doc.addParagraph(repo, m, undefined, "", ID.outline)).toThrow(/does not hold/);
    // A record of a type the kind does not list is read-only, named by its type.
    const { PARAGRAPH_TYPE_ID } = await import("../src/lib/essay/type-registry.js");
    const stray = createRecord(repo, PARAGRAPH_TYPE_ID, 1, {
      fieldValues: { body: "Lost." },
    }).instanceId;
    addContainerMember(repo, m.containerId, stray);
    m = doc.loadEssay(repo, id, { kind });
    expect(m.paragraphs[stray]).toMatchObject({ unknown: "paragraph", body: "" });
    expect(m.paragraphs[stray].member).toBeUndefined();

    const report = repo.validate();
    expect(report.summary.errors, JSON.stringify(report.diagnostics)).toBe(0);
  });

  it("offers no Document editor where no package declares a kind", async () => {
    const { availableEditors } = await import("../src/lib/editors/registry.js");
    const { listTypes } = await import("../src/lib/srs-client.js");
    const { bundledPackage } = await import("../src/lib/packages/bundles.js");
    const mod = await import(
      /* @vite-ignore */ path.resolve(
        __dirname,
        "../node_modules/.cache/srs-real-bindings/document-shell.mjs"
      )
    );
    const repo = mod.SrsRepository.load(
      readFileSync(path.join(bindings, "governance-seed.srsj"), "utf8")
    );
    for (const id of [COMMENTS_PACKAGE_ID, ESSAY_PACKAGE_ID])
      repo.install_package_bundle(bundledPackage(id) as string, "{}");
    const ids = availableEditors(repo, listTypes(repo)).map((o) => o.editor.id);
    expect(ids).toContain("essay");
    expect(ids).not.toContain("document");
  });
});

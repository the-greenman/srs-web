# ADR-033: Document kinds: a package's Composition declares an outline document and its agent policy

- **Status:** accepted
- **Date:** 2026-12-03
- **Issue:** [srs-web#847](https://github.com/the-greenman/srs-web/issues/847), part of [srs-web#601](https://github.com/the-greenman/srs-web/issues/601)
- **Answers:** SP-205 (suggested, srs-programme): structured writing that isn't an essay has no editor
- **Builds on:** [ADR-022](022-built-in-views-and-editor-registry.md), [ADR-027](027-editor-layers.md), [ADR-029](029-site-editor-shell.md)
- **Ruling:** the owner, 2026-12-03 (srs-programme vignette 023ada65): a generic editor that is a DRY sibling of the essay editor, not a dedicated training editor; the agent policy is per kind and lives in package data; essays keep decision 82fbca88 exactly.

## Context

The essay editor's outline, drafts, Bin, comments and copy are wanted for other writing: video scripts whose beats carry what is said, shown and timed, and training sessions of timed modules. The essay code names its two paragraph types (`isParagraphType`) and its agent rule (`essayWriteGuard`) in code. srs-web may not name a private package's definitions (ADR-029 §4), so a training editor written in srs-web is ruled out. The site editor already solved the same shape: the package's Composition and Views decide what the editor offers.

## Decision

1. **A kind is a Composition tagged `document`.**
   - Its `rootTypeRefs[0]` is the anchor type: the record that anchors and identifies a document's container.
   - Each section's `typeDispatch` maps a member type to a View. That map is the set of types the outline offers.
   - The View's field views give the order, `visible`, and `displayHint` (`brief` = editor-only, as ADR-029).
   - `src/lib/document-kinds.ts` reads it (`findDocumentKinds`). The View reader is shared with the site editor (`readDispatch`).
2. **The agent policy is the Composition's tags.** This is a tool convention, like `site`, and like ADR-029's `layout:<name>`.
   - **No policy tag:** agents comment through records and relations, never write the text. The document's container, draft and Bin, its anchor and its editor state are locked. This is decision 82fbca88 and the default.
   - **`agents-write`:** the document, draft and Bin are add-only (srs-rust#1324). Agents add members and write them, but only the writer removes, moves or replaces, so the anchor and editor state can't be detached. The anchor and editor state records stay locked.
   - **`fill-only:<field name>`:** an agent may set that field only while it is empty. The engine applies this to locked records only. Under `agents-write` the members are writable, so there it guards the anchor and editor state, not the members.
   - The comments and references containers are never locked.
   - The policy is not a field hint: `displayHint` is one presentation value per field (the essay's `paragraph_title` is already `de-emphasised`), and Views are presentation only.
3. **One guard builder.** `documentWriteGuard(ids, policy)` turns a policy into the engine guard (srs-rust#1165). The essay's guard is that builder with `ESSAY_POLICY`, until the essay package tags its own Composition (`document`, `fill-only:paragraph_title`). The test `document-kinds.wasm.test.ts` holds the two equal.
4. **Editor state** reuses the essay package's `document-state`, so a kind's package depends on the essay package. An essay's state names it in `essay`; any other kind's names its anchor in `document` (essay 1.14.0).
5. **The registry offers one `document` editor** when any kind is present: an optional `offered(repo)` beside `entryTypeId`, amending ADR-022's "offered because an entry type is present". When `offered` is false the editor is not listed at all, not even for install, and a new repository is never created for it.
6. **The kind drives the essay shell; there is no second shell.** `DocumentShell` only finds the kind and renders `EssayShell` with it. `loadEssay(repo, id, {kind})` reads the kind's anchor type and member types. For each member type, the View gives three things:
   - **Title:** the type's identity field.
   - **Body:** the first visible field after the title. It is edited as a paragraph's text is: split, counts, visual mode.
   - **Other fields:** every remaining field of the View, shown under the body (`MemberFields`). A number field is written as a number.

   So drafts, the Bin, comments, layers, copy and the agent guard are the essay's, unchanged.
7. **What a document holds, and its default.** The package controls the types (owner, 2026-12-04, srs-programme vignette ee12b1a5).
   - A kind holds exactly the types its Composition lists. The first in the section's `typeFilter` order is the default: the first block, and what "add below" makes when nothing else decides. Writers see each type by its name in words ("Add script beat below"), never an id.
   - A new block after, or split from, another is of that block's type. A member's menu also offers "Add <type> below" for each other type the kind holds.
   - A record in the document whose type the kind does not list is shown read-only and named by its type. It can be moved and binned, never written here, and an essay paragraph is no exception.

## Rejected

- **A training or script editor in srs-web.** It names a private package (ADR-029 §4), and every new kind would need a srs-web change.
- **A per-document agent flag on `document-state`.** One loosened essay would silently weaken 82fbca88. A kind is a deliberate, package-level choice that anyone can read.
- **Policy as a field `displayHint`.** It collides with presentation hints already in use.

- **Splitting `EssayShell` into a generic shell plus essay panels** (the plan in srs-web#847). The essay panels (references, domain, notes) are harmless on another kind, and the split is a large change behind the essay's whole e2e suite. Revisit it when a kind needs to hide them.

## Consequences

- **Adding a kind** means adding a Composition, Views and types in a package. The editor needs no change.
- **The essay's words still show on other kinds.** "Essay" in the count, the Essays list and the empty draft area are labels, not behaviour; they follow the kind's name in a later change.
- **Durations** (srs-web#848) and **sessions** (srs-web#849) build on the same declaration.
- **The essay** can become a kind by publishing a new essay package version with its Composition tagged. `essayWriteGuard` then reads the policy from it.

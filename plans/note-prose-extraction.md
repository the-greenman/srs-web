# Plan: Extract NoteProse — dedupe note-sections rendering

## Summary

PR #871 added Tier-0 note rendering (sections, loop, label-only-if-many) duplicated verbatim
between `src/lib/read/ReadPage.svelte` and `src/lib/lens/Focus.svelte`. The PR's own review
flagged it as a nit and left it. This plan extracts the shared rendering into one small
presentation component, `src/rendering/NoteProse.svelte`, mirroring the existing
`src/rendering/RecordProse.svelte` pattern. Pure refactor — no behaviour, DOM structure, or
test-observable change.

## Agent Assignments

| Role | Agent |
|---|---|
| Lead Integrator | self (single-session, single-phase) |
| Web App Worker | self |
| Verification | self (gates run directly; one architecture-review pass in Stage 7) |

## Architecture Decisions

| ADR | Decision | Status |
|---|---|---|
| [ADR-001](../docs/adr/001-thin-client.md) | srs-web is a thin client; zero SRS semantics in TS | accepted — unaffected, no semantics touched |
| [ADR-027](../docs/adr/027-editor-layers.md) | Layering: core / headless / component / screen | accepted — `NoteProse.svelte` is a **component** layer, same as its sibling `RecordProse.svelte`; no look change, so no `/styleguide` specimen is required (component renders identical markup to what it replaces, not a new look) |

---

## Contracts

### WASM API surface

No. Pure client-side presentational refactor; no new or changed WASM call.

### TypeScript types

No new TS type. `NoteProse` consumes the existing `NoteInstance` type from `$lib/srs-client.js`.

---

## Scope

- Add `src/rendering/NoteProse.svelte` (props: `note: NoteInstance`, `title: string`, `heading?: "h2"|"h3"`). No wrapper element — renders the heading and sections as a fragment, matching today's unwrapped markup at both call sites (unlike `RecordProse`, which intentionally wraps in `.record-prose`).
- Replace the duplicated block in `src/lib/read/ReadPage.svelte`'s `{:else if page.note}` branch with `<NoteProse>`.
- Replace the duplicated block in `src/lib/lens/Focus.svelte`'s `read` snippet (note branch) with `<NoteProse>`.
- Keep class names and visible rendering equivalent to what each site currently produces. **Deliberate, documented exception:** add `data-part="title"` / `data-part="label"` to the title/label elements, bringing note markup's hooks in line with `RecordProse`'s existing convention (`RecordProse.svelte` already has `data-part="title"` and `data-part="label"`) — this is additive only (a new attribute, not a changed one) and no test selects on the absence of these attributes (confirmed: neither `tests/ReadPage.test.ts` nor `tests/Focus.test.ts` nor `e2e/read.spec.ts` asserts `data-part` on a note's title/label; `e2e/read.spec.ts:18` selects by the `.record-prose__title` class, which is unchanged).
- Add `tests/NoteProse.test.ts`, mirroring the existing `tests/RecordProse.test.ts`, covering: `sections` undefined; `sections: []`; all-blank `content`; exactly one section (no `<h4>` label rendered); more than one section (label rendered, `s.label || humanise(s.name)`); the `heading` prop (`h2` vs `h3`).
- In `Focus.svelte`'s `read` snippet, the no-note branch keeps its own `<svelte:element this={heading} class="record-prose__title">{b.label}</svelte:element>` + the `lens-empty` paragraph exactly as today; `<NoteProse>` is used only when `b.note` is set, and in that branch alone it supplies the title (so the title is not rendered twice).

**Out of scope:**

- Any new `/styleguide` specimen (no new look — existing look is being deduplicated, not changed).
- Any change to `tryRecord`/`loadRead`/`lens-data.ts` data shaping (already landed in #871).
- Any WASM or spec change.

---

## Phases

### Phase 1: Extract NoteProse and adopt it at both call sites

**Goal:** `ReadPage.svelte` and `Focus.svelte` both render notes through one shared component; no duplicated sections loop remains.

**Agent:** Web App Worker

#### Tasks

- [x] Create `src/rendering/NoteProse.svelte`: props `note: NoteInstance`, `title: string`, `heading?: "h2"|"h3" = "h2"`. Renders `<svelte:element this={heading} class="record-prose__title" data-part="title">{title}</svelte:element>`, then loops `note.sections ?? []`, skipping blank `content`, with `<h4 class="record-prose__label" data-part="label">{s.label || humanise(s.name ?? "")}</h4>` only when `(note.sections?.length ?? 0) > 1`, then `<MarkdownView value={s.content} />`. No wrapper element. Header comment documents it like `RecordProse.svelte` (purpose, props-only, Parts: title, label).
- [x] Add `tests/NoteProse.test.ts` (mirrors `tests/RecordProse.test.ts`): renders with `sections: undefined`, `sections: []`, all-blank content (expect no `<h4>`, no stray markdown), one section (no `<h4>` label), two-plus sections (labels present, falling back to `humanise(name)` when `label` is absent), and both `heading` values producing the right tag.
- [x] `ReadPage.svelte`: in the `{:else if page.note}` branch, keep the `Note` eyebrow line, replace the `<h2 class="record-prose__title">{page.title}</h2>` + sections loop with `<NoteProse note={page.note} title={page.title} />` (`page.title` is already `string`, not optional — no `?? ""` needed).
- [x] `Focus.svelte`: in the `read` snippet's non-record branch, when `b.note` is set render `<NoteProse note={b.note} title={b.label} {heading} />` in place of the current title element + sections loop; the `{:else}` (no-note) branch is untouched — it keeps its own `<svelte:element this={heading} class="record-prose__title">{b.label}</svelte:element>` and the `lens-empty` paragraph exactly as today.
- [x] Update imports: `ReadPage.svelte` drops `MarkdownView` (its only use was the note branch) and keeps `humanise`; `Focus.svelte` drops `humanise` (its only use was the note-label line) and keeps `MarkdownView` (still used for the "As published" doc view); `NoteProse.svelte` imports both.

#### Acceptance Criteria

- [x] `npm run typecheck` passes (0 errors, same 4 pre-existing warnings as PR #871's baseline)
- [x] `npm run lint` passes
- [x] `npm test` — full suite green: 195/195 files, 1536/1536 tests pass (a `npm run build` part-way through this session fetched/generated the WASM binding artifacts that were initially missing in this cloud sandbox, resolving the ~32-file pre-existing failure set PR #871 had documented). The code-review pass caught a real bug in two of `NoteProse.test.ts`'s own new assertions (exact-equality on `textContent` tripped by a stray whitespace text node from the markup's line break) — fixed with `.trim()`; not a logic bug in `NoteProse.svelte` itself.
- [x] `npm run build` succeeds; verified in a real browser (pre-installed Chromium, pointed at the dev server) that `/styleguide`'s `sg-read-wall` frame — which exercises `ReadPage`'s note branch through the real WASM engine (not mocked) — renders identically to before: "Findings" title, the single section's content with no label, no console/page errors.
- [ ] `npm run e2e` — could not run in this environment: the project's pinned Chromium build (`chromium-1194`) and the environment's installed Playwright-core build (`chromium_headless_shell-1223`) are both absent; only `chromium-1243`/`chromium_headless_shell-1243` and a generic `chromium` symlink are installed. Pre-existing environment/tooling version drift, unrelated to this change — not attempted to fix here (out of scope for a presentation refactor). Compensated for with the direct-browser styleguide verification above.

#### Testing

```bash
npm run typecheck
npm run lint
npm run build
npm test
npm run e2e
```

#### Milestone gate

1. Verify acceptance criteria above.
2. Run `npm run typecheck` and `npm run build`.
3. Mark checkboxes `[x]`.
4. Commit: `refactor(lens): extract shared NoteProse component (#872)`.

---

## Final Acceptance

- [x] `npm run typecheck` passes
- [x] `npm run lint` passes
- [x] `npm run build` succeeds
- [x] `npm test` — full suite green (195/195 files, 1536/1536 tests; see Acceptance Criteria above)
- [x] Diff touches `src/rendering/NoteProse.svelte` (new), `tests/NoteProse.test.ts` (new), `src/lib/read/ReadPage.svelte`, `src/lib/lens/Focus.svelte`

## Coordination Rules

- Single phase, single worker — no cross-agent handoff needed.
- No SRS semantics in TypeScript (ADR-001) — not applicable here, nothing touches SRS semantics.

## Assumptions

- Neither `tests/ReadPage.test.ts` nor `tests/Focus.test.ts` currently assert on the specific note-sections DOM structure beyond text content, so no test changes are required (verified by reading both files before writing this plan).
- Stage 7.5 (docs) and Stage 7.6 (dogfooding) will be skipped with a one-sentence justification each, as this is a purely internal refactor with no user-facing surface change (permitted explicitly by the `/ship-web` pipeline for internal-only changes).

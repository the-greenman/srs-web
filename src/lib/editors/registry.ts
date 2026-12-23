import type { Address } from "$lib/address.js";
import type { AgentPanelCtx, AgentStatus } from "$lib/agent-activity.js";
import { COMMENT_TYPE_ID, SO_COMMENT_TYPE_ID } from "$lib/comments.js";
import { findDocumentKinds } from "$lib/document-kinds.js";
import DocumentShell from "$lib/essay/DocumentShell.svelte";
import EssayShell from "$lib/essay/EssayShell.svelte";
import { newEssay } from "$lib/essay/essay-document.js";
import { DOCUMENT_STATE_TYPE_ID, ESSAY_TYPE_ID } from "$lib/essay/type-registry.js";
import GovernanceShell from "$lib/governance/GovernanceShell.svelte";
import { DECISION_TYPE_ID } from "$lib/governance/type-registry.js";
import GuidesShell from "$lib/guides/GuidesShell.svelte";
import MethodShell from "$lib/method/MethodShell.svelte";
import { PROBLEM_TYPE_ID } from "$lib/method/method-document.js";
import { bundledPackage } from "$lib/packages/bundles.js";
import ReviewShell from "$lib/review/ReviewShell.svelte";
import SiteShell from "$lib/site/SiteShell.svelte";
import { newPage } from "$lib/site/site-edit.js";
import { findSite } from "$lib/site/site-views.js";
import {
  type AgentWriteGuard,
  type PackageRequirement,
  REQUIREMENT_MISSING,
  REQUIREMENT_VERSION_TOO_LOW,
  type RequirementOutcome,
  type SrsRepository,
  type TypeSummary,
  checkPackageRequirements,
  createGovernanceDocument,
  installBundles,
} from "$lib/srs-client.js";
/**
 * The one editor registry (srs-web#338).
 *
 * An EditorDefinition is presentation wiring, not repository interpretation: the Rust
 * engine supplies the resolved types; this registry decides which Svelte shell may be
 * offered for a known contract. Availability is keyed on UUID identity (`entryTypeId`),
 * never on a namespace/name label. Adding an editor = adding one entry here.
 */
import type { Component, Snippet } from "svelte";

/** The props App passes to every editor shell; each component is type-checked against this. */
export interface EditorShellProps {
  repo: SrsRepository;
  repoName: string;
  /** The Toolbar's displayed title (srs-web#480) — the manifest/identity title when one
   * resolves, else the same value as `repoName`. Kept separate because `repoName` also
   * names the export/download file and remains tied to the opened file/URL name. */
  documentTitle?: string;
  onExport: () => void;
  onExportSrsj?: () => void;
  onSave?: () => Promise<void>;
  /** Document > Save a copy…, on a read-only document only (#699). */
  onSaveCopy?: () => void;
  saving?: boolean;
  documentDirty?: boolean;
  documentRevision?: number;
  onDocumentMutation?: () => boolean;
  /** Whether the last (deferred, srs-web#353) recovery-copy write succeeded. */
  workingCopySaved?: boolean;
  onOpenAnother: () => void;
  onOpenExplorer?: () => void;
  /** Open the agent library (Go > Agents…). Absent for a shell that hosts its own agent panel. */
  onOpenAgents?: () => void;
  /** Open Document > Packages… (#450). Absent while the document is read-only. */
  onOpenPackages?: () => void;
  /** Document > Merge changes from a file… (srs-web#733); absent while read-only. */
  onOpenMerge?: () => void;
  documentProvider: string;
  readOnlyReason?: string | null;
  /** The document is read-only (opened from a link, #699): a shell with `readOnly` on its definition must not offer writes. */
  readOnly?: boolean;
  /** A shell declares (or, with null, withdraws) the write guard App applies to agent MCP writes. */
  /** `replacing` = the guard being withdrawn; App ignores a null from a shell whose guard is no longer current. */
  onAgentWriteGuard?: (guard: AgentWriteGuard | null, replacing?: AgentWriteGuard) => void;
  /**
   * The agent (MCP) connections UI, built once by App. A shell that renders it (the essay rail's
   * Agents panel) owns its placement; App shows the floating dock only for shells that do not.
   */
  agentPanel?: Snippet<[AgentPanelCtx?]>;
  /**
   * Connected/total agents, per-agent status and the newest-first agent writes, computed once in
   * App (agent-activity.ts). A shell that renders `agentPanel` shows this beside it (Panel `aside`,
   * AgentFeed); `agentPanel` is rendered with an `AgentPanelCtx` (per-agent last activity); the write source is each agent's own MCP session, never inferred.
   */
  agentStatus?: AgentStatus;
}

export interface EditorDefinition {
  id: string;
  label: string;
  description: string;
  /** UUID of the type whose presence in the repo's resolved types makes this editor available. */
  entryTypeId: string;
  /** Other types whose presence also makes the editor available (an editor over several packages). */
  alsoEntryTypeIds?: string[];
  /**
   * A further test, for an editor a package's definitions offer rather than one type (ADR-033 amends
   * ADR-022): false = not offered at all, not even for install.
   */
  offered?: (repo: SrsRepository) => boolean;
  requires: PackageRequirement[];
  create?: (repo: SrsRepository) => void | Promise<void>;
  /**
   * A new repository built for this editor instead of a blank one. Transitional: only governance
   * has one, until its package is installable (srs#390) and this field is removed.
   */
  seed?: (title: string) => SrsRepository;
  component: Component<EditorShellProps>;
  /**
   * The hash address that opens this editor on one record of its entry type (ADR-023), when the
   * editor takes one. Absent = the editor opens on its own default (srs-web#691).
   */
  addressOf?: (instanceId: string) => Address;
  /** The shell renders `agentPanel` in its own layout, so App hides the floating agent dock. */
  hostsAgentPanel?: boolean;
  /** The shell renders a read-only document (`readOnlyReason`), so it is offered on a read-only link (#699). */
  readOnly?: true;
}

export const EDITORS: EditorDefinition[] = [
  {
    id: "governance",
    label: "Governance",
    description: "Decision log editor for governance repositories.",
    // The decision type is what the shell edits; fixtures and seeds may lack the optional decision_log header.
    entryTypeId: DECISION_TYPE_ID,
    requires: [
      {
        packageId: "1cd9622e-3d05-4214-a683-4cb81d0c44d9",
        namespace: "com.mudemocracy.governance",
        name: "governance",
        version: "1.0.0",
      },
    ],
    seed: (title) => createGovernanceDocument(title).repo,
    component: GovernanceShell,
  },
  {
    id: "guides",
    label: "Guides",
    description: "Blueprint-driven guides editor.",
    entryTypeId: "8f138dd6-11d2-42a5-99ec-3d6e23bed54f",
    // No standalone guides package yet — see the-greenman/muDemocracy.org#244.
    requires: [],
    component: GuidesShell,
  },
  {
    id: "essay",
    label: "Essay",
    hostsAgentPanel: true,
    readOnly: true,
    description: "Structured essay editor.",
    entryTypeId: ESSAY_TYPE_ID,
    requires: [
      {
        packageId: "5b14a4d4-ec08-4e5b-be75-c183aec90c40",
        namespace: "com.mudemocracy.essay",
        name: "essay",
        version: "1.3.0",
      },
    ],
    create: (repo) => {
      newEssay(repo, "Untitled essay");
    },
    component: EssayShell,
    addressOf: (essayId) => ({ essayId }),
  },
  {
    id: "document",
    label: "Document",
    hostsAgentPanel: true,
    description:
      "Outline documents a package declares: scripts and the like, with drafts and a Bin (ADR-033).",
    // Every kind keeps its editor state in the essay package's document-state, `document` since 1.14.0.
    entryTypeId: DOCUMENT_STATE_TYPE_ID,
    offered: (repo) => findDocumentKinds(repo).length > 0,
    requires: [
      {
        packageId: "5b14a4d4-ec08-4e5b-be75-c183aec90c40",
        namespace: "com.mudemocracy.essay",
        name: "essay",
        version: "1.14.0",
      },
    ],
    component: DocumentShell,
  },
  {
    id: "site",
    label: "Site",
    description: "Website page editor: pages built from the site's own blocks (ADR-029).",
    // The page type of the website package; the package's `site` Composition names it.
    entryTypeId: "5de26162-3fd5-4fc9-b32e-567db46bb552",
    requires: [
      {
        packageId: "b3603f72-990a-408a-b6fc-28764ebabe78",
        namespace: "com.mudemocracy.website",
        name: "website",
        version: "0.6.0",
      },
    ],
    create: (repo) => {
      const site = findSite(repo);
      if (!site) throw new Error("The website package has no site Composition");
      newPage(repo, site, "Home", "home");
    },
    component: SiteShell,
  },
  {
    id: "method",
    label: "Method",
    description: "Review and decide suggested problems.",
    entryTypeId: PROBLEM_TYPE_ID,
    // The method package has no pinned bundle yet: offered whenever the problem type is installed.
    requires: [],
    component: MethodShell,
  },
  {
    id: "review",
    label: "Review",
    description:
      "Everything waiting for you in one queue: proposed decisions, suggested records and agents' questions, each with where it came from.",
    // Offered wherever something can be asked: a decision to ratify, or a comment to answer.
    entryTypeId: DECISION_TYPE_ID,
    alsoEntryTypeIds: [SO_COMMENT_TYPE_ID, COMMENT_TYPE_ID],
    requires: [],
    component: ReviewShell,
  },
];

/** An unmet requirement and the one human-readable reason (built once; the picker shows it in two places). */
export interface UnmetRequirement {
  requirement?: PackageRequirement;
  reason: string;
  /** Present only when every unsatisfied requirement is missing and has a pinned bundle (Install offers these). */
  install?: PackageRequirement[];
  /** Present only when every unsatisfied requirement is outdated (`version-too-low`) and has a pinned bundle (Upgrade offers these). */
  upgrade?: PackageRequirement[];
}

/** An editor that is offered; `unmet` = why it cannot be opened (null = usable). */
export interface OfferedEditor {
  editor: EditorDefinition;
  unmet: UnmetRequirement | null;
}

function unmetReason(req: PackageRequirement, have: (string | null)[] | undefined): string {
  // The core's installed-set order is shown as given: no client version comparison.
  const installed = (have ?? []).filter((v): v is string => !!v);
  return `Needs ${req.name} package ${req.version}${installed.length ? ` (you have ${installed.join(", ")})` : ""}`;
}

/**
 * The unsatisfied requirements, when every one has the core's `reason` and a pinned bundle.
 * Undefined when nothing is unsatisfied or any one does not qualify (so a mix of missing and
 * outdated is blocked: neither Install nor Upgrade is offered, one consistent rule).
 */
function bundledUnsatisfied(
  outcomes: (RequirementOutcome | undefined)[],
  requires: PackageRequirement[],
  reason: string
): PackageRequirement[] | undefined {
  const unsatisfied = requires.filter((_, n) => !outcomes[n]?.satisfied);
  const ok = unsatisfied.every(
    (req) => outcomes[requires.indexOf(req)]?.reason === reason && bundledPackage(req.packageId)
  );
  return unsatisfied.length > 0 && ok ? unsatisfied : undefined;
}

/** Installable (R1): the core says `missing` (an outdated or incompatible package is never installed over) and a bundle is pinned. */
export const installableRequirements = (
  outcomes: (RequirementOutcome | undefined)[],
  requires: PackageRequirement[]
) => bundledUnsatisfied(outcomes, requires, REQUIREMENT_MISSING);

/**
 * Upgradable (#450): the core says `version-too-low` and a bundle is pinned. Whether the bundle
 * satisfies the requirement is the core's, checked after the upgrade by re-deriving availability.
 * `incompatible` (another major) is never upgraded across.
 */
export const upgradableRequirements = (
  outcomes: (RequirementOutcome | undefined)[],
  requires: PackageRequirement[]
) => bundledUnsatisfied(outcomes, requires, REQUIREMENT_VERSION_TOO_LOW);

/**
 * The one availability computation (srs-web#399): App's shell selection and the picker both consume it.
 * Entry type present = offered; an entry type that is absent is offered only when Install can supply it.
 * An unmet `requires` (RFC-044, decided by the core) = offered but unusable.
 * Fails closed: if the check throws or returns nonsense, every editor with requirements is unmet.
 */
export function availableEditors(repo: SrsRepository, types: TypeSummary[]): OfferedEditor[] {
  const ids = new Set(types.map((type) => type.id));
  const offered: OfferedEditor[] = [];
  for (const editor of EDITORS) {
    if (editor.offered && !offeredSafely(editor.offered, repo)) continue;
    const present = [editor.entryTypeId, ...(editor.alsoEntryTypeIds ?? [])].some((id) =>
      ids.has(id)
    );
    if (editor.requires.length === 0) {
      if (present) offered.push({ editor, unmet: null });
      continue;
    }
    let outcomes: RequirementOutcome[];
    try {
      outcomes = checkPackageRequirements(repo, editor.requires);
    } catch {
      if (present) {
        offered.push({ editor, unmet: { reason: "Could not check package requirements" } });
      }
      continue;
    }
    const i = editor.requires.findIndex((_, n) => !outcomes[n]?.satisfied);
    if (i < 0) {
      if (present) offered.push({ editor, unmet: null });
      continue;
    }
    const install = installableRequirements(outcomes, editor.requires);
    const upgrade = upgradableRequirements(outcomes, editor.requires);
    if (!present && !install) continue;
    offered.push({
      editor,
      unmet: {
        requirement: editor.requires[i],
        reason: unmetReason(editor.requires[i], outcomes[i]?.candidateVersions),
        install,
        upgrade,
      },
    });
  }
  return offered;
}

function offeredSafely(offered: (repo: SrsRepository) => boolean, repo: SrsRepository): boolean {
  try {
    return offered(repo);
  } catch {
    return false; // fail closed: not offered
  }
}

/** Install the bundles an offered editor needs (its `unmet.install`), in order; the core checks each. */
export function installEditor(repo: SrsRepository, offered: OfferedEditor): void {
  installBundles(
    repo,
    (offered.unmet?.install ?? []).map((req) => req.packageId)
  );
}

/**
 * The editors a new repository can be created for: a `seed`, or every requirement bundled. Not an
 * editor that a package's definitions offer (`offered`): a new repository has none of them yet.
 */
export function creatableEditors(): EditorDefinition[] {
  return EDITORS.filter(
    (e) =>
      !e.offered &&
      (e.seed || (e.requires.length > 0 && e.requires.every((r) => bundledPackage(r.packageId))))
  );
}

/** The one shell gate: the editor App may render for `mode`, or null (generic shell) if it is absent or unmet. */
export function usableEditor(offered: OfferedEditor[], mode: string): EditorDefinition | null {
  return offered.find((o) => o.editor.id === mode && !o.unmet)?.editor ?? null;
}

/**
 * Built-in engine views (ADR-022): reserved `editorMode` values that are not registry entries. They
 * read engine structures only, work on every repository (read-only links included) and are exempt
 * from the `usableEditor` gate. No `EDITORS` id may equal one.
 */
export const BUILT_IN_VIEWS = ["generic", "lenses", "read"] as const;
export type BuiltInView = (typeof BUILT_IN_VIEWS)[number];
export const isBuiltInView = (mode: string): mode is BuiltInView =>
  (BUILT_IN_VIEWS as readonly string[]).includes(mode);

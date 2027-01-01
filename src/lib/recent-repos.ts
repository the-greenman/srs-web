/**
 * recent-repos.ts - the repositories this viewer opened lately, with stars (srs-web#661).
 *
 * A per-viewer convenience kept in IndexedDB, like the recovery copy (`browser-cache.ts`); it carries
 * no semantics (ADR-001). The list functions are pure; `loadRecent`/`saveRecent` never throw, so with
 * storage unavailable the page simply shows no list.
 */
import type { WorkingCopySource } from "./browser-cache.js";
import { GitHubRepoTreeHandle } from "./storage/github.js";
import { LocalDocumentHandle, LocalTreeHandle } from "./storage/local.js";
import type { DocumentHandle } from "./storage/types.js";

export type RecentSource =
  /** `where` is `owner/repo:branch:dir`, the form `GitHubProvider.openTree` takes as an entry path. */
  | { kind: "github"; where: string }
  /**
   * A folder or file on this device (srs-web#662, #663). It has no address, only a name that others
   * may share, so `where` is an id made when it is first remembered.
   */
  | {
      kind: "device";
      where: string;
      handle: FileSystemDirectoryHandle | FileSystemFileHandle;
    };

export interface RecentRepo {
  key: string;
  source: RecentSource;
  label: string;
  starred: boolean;
  lastOpened: string;
}

/** Unstarred entries kept; starred ones are never evicted. */
export const MAX_RECENT = 20;

const DB_NAME = "srs-web-recent";
const STORE = "lists";
const KEY = "repos";

const keyOf = (s: RecentSource) => `${s.kind}:${s.where}`;

/**
 * The source and label to remember for an opened handle, or null when it cannot be reopened. Something
 * on this device is labelled with its repository's `title`: folders and files share names.
 */
export async function describeHandle(
  handle: DocumentHandle,
  title: string,
  list: RecentRepo[]
): Promise<{ source: RecentSource; label: string } | null> {
  if (handle instanceof GitHubRepoTreeHandle) {
    return { source: { kind: "github", where: handle.where }, label: handle.repoLabel };
  }
  const device =
    handle instanceof LocalTreeHandle
      ? handle.dir
      : handle instanceof LocalDocumentHandle
        ? handle.device
        : undefined;
  return device ? { source: await deviceSource(device, list), label: title } : null;
}

/** The one rule for sameness on this device: ask the browser whether it is the same entry, never compare names. */
async function deviceSource(
  handle: FileSystemDirectoryHandle | FileSystemFileHandle,
  list: RecentRepo[]
): Promise<RecentSource> {
  for (const { source } of list) {
    if (source.kind === "device" && (await handle.isSameEntry(source.handle))) return source;
  }
  return { kind: "device", where: crypto.randomUUID(), handle };
}

/** What a recovery copy keeps to save back to `handle` after a reload, when it can (srs-web#732). */
export function workingCopySource(handle: DocumentHandle | null): WorkingCopySource | undefined {
  if (handle?.provider !== "github" || handle.kind !== "tree" || !handle.revision) return undefined;
  const { where } = handle as DocumentHandle & { where?: string };
  return where ? { kind: "github", where, commitSha: handle.revision } : undefined;
}

function order(list: RecentRepo[]): RecentRepo[] {
  return [...list].sort(
    (a, b) => Number(b.starred) - Number(a.starred) || b.lastOpened.localeCompare(a.lastOpened)
  );
}

/** Add or refresh an opened repository (its star is kept), then cap the unstarred tail. */
export function recordOpened(
  list: RecentRepo[],
  source: RecentSource,
  label: string,
  now: string
): RecentRepo[] {
  const key = keyOf(source);
  const was = list.find((r) => r.key === key);
  const next = [
    ...list.filter((r) => r.key !== key),
    { key, source, label, starred: was?.starred ?? false, lastOpened: now },
  ];
  const sorted = order(next);
  let unstarred = 0;
  return sorted.filter((r) => r.starred || ++unstarred <= MAX_RECENT);
}

export const toggleStar = (list: RecentRepo[], key: string): RecentRepo[] =>
  order(list.map((r) => (r.key === key ? { ...r, starred: !r.starred } : r)));

export const removeRecent = (list: RecentRepo[], key: string): RecentRepo[] =>
  list.filter((r) => r.key !== key);

function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(STORE, mode);
        const req = run(tx.objectStore(STORE));
        // Settled on the transaction, so a commit-time abort (quota) is a failure, not a success.
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(tx.error ?? req.error);
        };
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}

/** Entries from another shape or a newer build are dropped one by one, never the whole list. */
const isRecent = (r: unknown): r is RecentRepo =>
  typeof r === "object" &&
  r !== null &&
  typeof (r as RecentRepo).key === "string" &&
  typeof (r as RecentRepo).label === "string" &&
  typeof (r as RecentRepo).starred === "boolean" &&
  typeof (r as RecentRepo).lastOpened === "string" &&
  typeof (r as RecentRepo).source?.where === "string" &&
  isSource((r as RecentRepo).source);

const isSource = (s: RecentSource): boolean =>
  s.kind === "github" || (s.kind === "device" && typeof s.handle?.isSameEntry === "function");

export async function loadRecent(): Promise<RecentRepo[]> {
  try {
    const stored = await idb("readonly", (s) => s.get(KEY));
    return Array.isArray(stored) ? order(stored.filter(isRecent)) : [];
  } catch {
    return [];
  }
}

export async function saveRecent(list: RecentRepo[]): Promise<void> {
  try {
    await idb("readwrite", (s) => s.put(list, KEY));
  } catch (e) {
    // A convenience list: losing a write is fine, but say so (srs-web#728).
    console.warn("Could not save the recent repositories:", e);
  }
}

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  describeHandle,
  MAX_RECENT,
  type RecentRepo,
  loadRecent,
  saveRecent,
  recordOpened,
  removeRecent,
  toggleStar,
  workingCopySource,
} from "../src/lib/recent-repos.js";
import { GitHubRepoTreeHandle } from "../src/lib/storage/github.js";
import { LocalDocumentHandle, LocalTreeHandle, reopenLocal } from "../src/lib/storage/local.js";

const gh = (n: number) => ({ kind: "github" as const, where: `o/r${n}:main:` });
const at = (n: number) => new Date(2026, 0, 1, 0, 0, n).toISOString();

describe("recent-repos", () => {
  it("lists the newest first and refreshes a repeat open without duplicating it", () => {
    let l: RecentRepo[] = [];
    l = recordOpened(l, gh(1), "o/r1", at(1));
    l = recordOpened(l, gh(2), "o/r2", at(2));
    l = recordOpened(l, gh(1), "o/r1", at(3));
    expect(l.map((r) => r.label)).toEqual(["o/r1", "o/r2"]);
  });

  it("puts starred first, keeps the star on reopen, and removes", () => {
    let l: RecentRepo[] = [];
    l = recordOpened(l, gh(1), "o/r1", at(1));
    l = recordOpened(l, gh(2), "o/r2", at(2));
    l = toggleStar(l, l.find((r) => r.label === "o/r1")?.key ?? "");
    expect(l.map((r) => r.label)).toEqual(["o/r1", "o/r2"]);
    l = recordOpened(l, gh(1), "o/r1", at(3));
    expect(l[0]?.starred).toBe(true);
    expect(removeRecent(l, l[0]?.key ?? "").map((r) => r.label)).toEqual(["o/r2"]);
  });

  it("caps the unstarred tail and never evicts a star", () => {
    let l = recordOpened([], gh(0), "o/r0", at(0));
    l = toggleStar(l, l[0]?.key ?? "");
    for (let i = 1; i <= MAX_RECENT + 5; i++) l = recordOpened(l, gh(i), `o/r${i}`, at(i));
    expect(l.filter((r) => !r.starred)).toHaveLength(MAX_RECENT);
    expect(l.some((r) => r.label === "o/r0" && r.starred)).toBe(true);
    expect(l.some((r) => r.label === "o/r1")).toBe(false);
  });

  it("loads an empty list when IndexedDB is unavailable", async () => {
    await expect(loadRecent()).resolves.toEqual([]);
  });
});

// In-memory IndexedDB stub: open/transaction/objectStore/put/get, settling on tx.oncomplete (or onabort).
function stubIndexedDB(opts: { abortWrites?: boolean } = {}) {
  const data = new Map<string, unknown>();
  vi.stubGlobal("indexedDB", {
    open() {
      const open: Record<string, unknown> = {};
      queueMicrotask(() => {
        const db = {
          createObjectStore() {},
          close() {},
          transaction() {
            const tx: Record<string, unknown> = {};
            const finish = (req: { result?: unknown }, fn: () => unknown) => {
              queueMicrotask(() => {
                if (opts.abortWrites) {
                  tx.error = new Error("quota");
                  (tx.onabort as () => void)?.();
                  return;
                }
                req.result = fn();
                (tx.oncomplete as () => void)?.();
              });
              return req;
            };
            tx.objectStore = () => ({
              put: (v: unknown, k: string) => finish({}, () => void data.set(k, v)),
              get: (k: string) => finish({}, () => data.get(k)),
            });
            return tx;
          },
        };
        open.result = db;
        (open.onupgradeneeded as () => void)?.();
        (open.onsuccess as () => void)?.();
      });
      return open;
    },
  });
  return data;
}

describe("recent-repos persistence", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("round-trips the list through IndexedDB", async () => {
    stubIndexedDB();
    const list = toggleStar(recordOpened([], gh(1), "o/r1", at(1)), "github:o/r1:main:");
    await saveRecent(list);
    expect(await loadRecent()).toEqual(list);
  });

  it("drops a malformed entry but keeps the rest", async () => {
    const data = stubIndexedDB();
    const good = recordOpened([], gh(1), "o/r1", at(1));
    data.set("repos", [
      ...good,
      { key: "x", label: "x", source: { kind: "github", where: "a/b:m:" } },
    ]);
    expect(await loadRecent()).toEqual(good);
  });

  it("does not throw when a write aborts", async () => {
    stubIndexedDB({ abortWrites: true });
    await expect(saveRecent(recordOpened([], gh(1), "o/r1", at(1)))).resolves.toBeUndefined();
  });
});

describe("workingCopySource (srs-web#732)", () => {
  const location = { apiBase: "https://x", owner: "o", repo: "r", branch: "main", dir: "gov" };

  it("gives a restored handle's source and starting commit, as plain data", () => {
    const handle = new GitHubRepoTreeHandle("i", "r", location, () => "t", "abc");
    expect(workingCopySource(handle)).toEqual({ kind: "github", where: "o/r:main:gov", commitSha: "abc" });
  });

  it("gives nothing without a handle or before a base exists", () => {
    expect(workingCopySource(null)).toBeUndefined();
    expect(workingCopySource(new GitHubRepoTreeHandle("i", "r", location, () => "t"))).toBeUndefined();
  });
});

describe("folders and files on this device (srs-web#662, #663)", () => {
  /** `entry` stands for the thing on disk: two handles on one entry are the same, whatever the name. */
  const device = (entry: object, over: object = {}) =>
    ({
      kind: "directory",
      name: "context",
      entry,
      isSameEntry: async (other: { entry?: object }) => other.entry === entry,
      ...over,
    }) as unknown as FileSystemDirectoryHandle;
  const folder = (dir?: FileSystemDirectoryHandle) => new LocalTreeHandle("i", "context", {}, dir);
  const remember = async (list: RecentRepo[], dir: FileSystemDirectoryHandle, title: string, n: number) => {
    const opened = await describeHandle(folder(dir), title, list);
    return opened ? recordOpened(list, opened.source, opened.label, at(n)) : list;
  };

  it("keeps two folders of one name apart, and the star with its own folder", async () => {
    const one = {};
    let list = await remember([], device(one), "One", 1);
    list = toggleStar(list, list[0]?.key ?? "");
    list = await remember(list, device({}), "Two", 2);
    expect(list.map((r) => [r.label, r.starred])).toEqual([["One", true], ["Two", false]]);
    list = await remember(list, device(one), "One, renamed", 3);
    expect(list.map((r) => [r.label, r.starred])).toEqual([["One, renamed", true], ["Two", false]]);
  });

  it("remembers a file by the same rule, and nothing that has no handle", async () => {
    const file = device({}, { kind: "file", name: "a.srsj" }) as unknown as FileSystemFileHandle;
    const opened = await describeHandle(new LocalDocumentHandle(new File([], "a.srsj"), file), "A", []);
    expect(opened).toMatchObject({ label: "A", source: { kind: "device", handle: file } });
    expect(await describeHandle(new LocalDocumentHandle(new File([], "a.srsj")), "A", [])).toBeNull();
    expect(await describeHandle(folder(), "A", [])).toBeNull();
  });

  it("says why when access is refused or the folder is gone", async () => {
    const open = { onOpen: async () => {} };
    for (const state of ["denied", "prompt"])
      await expect(
        reopenLocal(device({}, { requestPermission: async () => state }), open)
      ).rejects.toThrow(/not allowed to open "context"/);
    const gone = device({}, {
      requestPermission: async () => "granted",
      // biome-ignore lint/correctness/useYield: it fails before the first entry
      async *entries() {
        throw new DOMException("x", "NotFoundError");
      },
    });
    await expect(reopenLocal(gone, open)).rejects.toThrow(/moved or deleted/);
  });
});

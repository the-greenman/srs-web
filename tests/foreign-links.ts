/**
 * The next engine's answers, over today's (srs-web#876, RFC-062): a repository that also holds `held`,
 * relations with one end in another repository. The pinned engine cannot store one, so this keeps them
 * beside it and answers as the next engine does: a filter or a cascade reads a foreign end as an
 * Address, so it never matches a local record with the same id ([R9]), and every read names the
 * repository of a foreign end ([R10]).
 */
import type { SrsRepository } from "../src/lib/srs-client.js";

export const ELSEWHERE = "bbbbbbbb-0000-4000-8000-00000000000b";

export interface Held {
  relationId: string;
  relationType: string;
  sourceInstanceId: string;
  targetInstanceId: string;
  sourceRepositoryId?: string;
  targetRepositoryId?: string;
}

export function withForeignLinks(real: SrsRepository, held: Held[]): SrsRepository {
  let writes = 0;
  const isSource = (r: Held, id: string) => !r.sourceRepositoryId && r.sourceInstanceId === id;
  const isTarget = (r: Held, id: string) => !r.targetRepositoryId && r.targetInstanceId === id;
  const drop = (gone: (r: Held) => boolean) => {
    for (let i = held.length - 1; i >= 0; i--) if (gone(held[i])) held.splice(i, 1);
    writes++;
  };
  const edges = (id: string) => [
    ...held.filter((r) => isSource(r, id)).map((r) => ({ direction: "out" as const, r })),
    ...held.filter((r) => isTarget(r, id)).map((r) => ({ direction: "in" as const, r })),
  ];
  const over: Record<string, unknown> = {
    // Pushing to `held` is a write too: caches keyed on the epoch must see it.
    write_epoch: () => real.write_epoch() + writes * 1000 + held.length,
    list_relations: (json: string) => {
      const f = JSON.parse(json) as { source?: string; target?: string; relationType?: string };
      return [
        ...real.list_relations(json),
        ...held.filter(
          (r) =>
            (!f.source || isSource(r, f.source)) &&
            (!f.target || isTarget(r, f.target)) &&
            (!f.relationType || r.relationType === f.relationType)
        ),
      ];
    },
    create_relation: (json: string) => {
      const input = JSON.parse(json) as Held;
      if (!input.sourceRepositoryId && !input.targetRepositoryId) return real.create_relation(json);
      const made = { ...input, relationId: `made-${++writes}` };
      held.push(made);
      return made;
    },
    delete_relation: (id: string) =>
      held.some((r) => r.relationId === id)
        ? drop((r) => r.relationId === id)
        : real.delete_relation(id),
    delete_record: (id: string, cascade: boolean) => {
      if (!cascade && held.some((r) => isTarget(r, id))) throw new Error("inbound relations");
      const out = real.delete_record(id, cascade);
      drop((r) => isSource(r, id) || isTarget(r, id));
      return out;
    },
    neighbours: (id: string, type?: string, dir?: string, limit?: number, offset?: number) => {
      const own = real.neighbours(id, type, dir);
      const all = [
        ...own.neighbours,
        ...edges(id)
          .filter((e) => (!type || e.r.relationType === type) && (!dir || e.direction === dir))
          .map(({ direction, r }) => ({
            direction,
            relationId: r.relationId,
            relationType: r.relationType,
            neighbour:
              direction === "out"
                ? { instanceId: r.targetInstanceId, repositoryId: r.targetRepositoryId }
                : { instanceId: r.sourceInstanceId, repositoryId: r.sourceRepositoryId },
          })),
      ];
      const from = offset ?? 0;
      return {
        ...own,
        total: all.length,
        neighbours: all.slice(from, limit === undefined ? undefined : from + limit),
      };
    },
    context_record: (json: string) => {
      const own = real.context_record(json);
      const extra = edges(JSON.parse(json).recordId).map(({ direction, r }) => ({
        ...r,
        direction,
        neighbour: null,
      }));
      return { ...own, relations: [...own.relations, ...extra] };
    },
  };
  return new Proxy(real, {
    get(target, key) {
      if (typeof key === "string" && key in over) return over[key];
      const v = Reflect.get(target, key, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

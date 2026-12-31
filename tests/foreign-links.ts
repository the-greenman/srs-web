/**
 * Links with one end in another repository (srs-web#876, RFC-062), stored by the engine itself. A
 * browser session holds one repository, so the engine cannot check the far end: it writes the link and
 * says so.
 */
import type { SrsRelation, SrsRepository } from "../src/lib/srs-client.js";

export const ELSEWHERE = "bbbbbbbb-0000-4000-8000-00000000000b";

export type Held = Pick<
  SrsRelation,
  | "relationType"
  | "sourceInstanceId"
  | "targetInstanceId"
  | "sourceRepositoryId"
  | "targetRepositoryId"
>;

const ends = ({ relationType, sourceInstanceId, targetInstanceId, ...r }: Held): Held => ({
  relationType,
  sourceInstanceId,
  targetInstanceId,
  ...(r.sourceRepositoryId ? { sourceRepositoryId: r.sourceRepositoryId } : {}),
  ...(r.targetRepositoryId ? { targetRepositoryId: r.targetRepositoryId } : {}),
});

/** Store `links` in `repo`, and answer it. */
export function withForeignLinks(repo: SrsRepository, links: Held[]): SrsRepository {
  for (const link of links) repo.create_relation(JSON.stringify(ends(link)));
  return repo;
}

/** Every link to another repository that `repo` holds now. */
export const foreignLinks = (repo: SrsRepository): Held[] =>
  (repo.list_relations("{}") as Held[])
    .filter((r) => r.sourceRepositoryId || r.targetRepositoryId)
    .map(ends);

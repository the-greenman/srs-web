/**
 * Read-only repositories (#471). The core has no read-only repository handle, so the client refuses
 * every mutating binding here, as a hard stop beneath the hidden editing controls. A new binding is not
 * silently writable: tests/read-only.test.ts fails until it is classified below.
 */
import type { AgentWriteGuard, SrsRepository } from "./srs-client.js";
import { listContainers, listRecords } from "./srs-client.js";

/** Every `SrsRepository` method that changes the repository. */
export const MUTATING_METHODS: ReadonlySet<string> = new Set([
  "accept_migration", // enables writes on an in-memory migrated document
  "set_ai_guidance", // replaces manifest.aiGuidance (srs-rust#1668)
  "update_attachment", // rewrites an attachment sidecar
  "add_attachment",
  "add_container_member",
  "add_container_member_relative",
  "apply_migration",
  "container_delete_plan", // mutates with apply=true
  "copy_container",
  "create_container",
  "create_record",
  "create_record_in_container",
  "create_record_successor",
  "create_relation",
  "delete_container",
  "delete_note",
  "delete_record",
  "delete_relation",
  "fork_record",
  "graduate_note",
  "init_new_repository",
  "scaffold_new_repository",
  "insert_into_precedes_chain",
  "install_package_bundle",
  "link_attachment",
  "duplicate_record",
  "move_definition",
  "unlink_attachment",
  "remove_attachment",
  "migrate_identity",
  "move_container_member",
  "move_container_member_relative",
  "move_in_precedes_chain",
  "protocol_run_abandon",
  "protocol_run_advance",
  "protocol_run_complete",
  "protocol_run_create",
  "rebuild_precedes_chain",
  "remove_container_member",
  "remove_from_precedes_chain",
  "repair_container_members",
  "set_lifecycle_state",
  "transition_record",
  "update_container",
  "update_record",
  "upgrade_package_bundle",
  "merge_apply", // brings items in from another copy (srs-rust#1580)
]);

/** Methods that do not change repository data (reads, exports, session/actor plumbing, `free`). */
export const NON_MUTATING_METHODS: ReadonlySet<string> = new Set([
  "comment_state", // one comment's current state; a read (srs-rust#1527)
  "comments_on", // an instance's comments, each with its state; a read (srs-rust#1527)
  "get_theme", // a read (srs-rust#1558)
  "list_themes", // a read (srs-rust#1558)
  "ai_guidance", // manifest.aiGuidance; a read (srs-rust#1668)
  "get_type_subtypes", // a Type's subtypes; a read (srs-rust#1147)
  "navigation_coverage", // what the outline does not reach; a read (srs-rust#1490)
  "reach", // bounded n-hop walk of the relation graph; a read (srs-rust#1413)
  "repository_outline", // the readable outline from the root container; a read (srs-rust#1490)
  "schema_sql", // derived relational projection, never a store (srs-rust#1603)
  "merge_preview", // plans a merge from another copy; writes nothing (srs-rust#1580)
  "changes", // the engine's diff since the save point (srs-rust#1522); a read
  "clear_attention", // in memory only, never written to the corpus (srs-rust#1344)
  "get_attachment_policy",
  "get_attention",
  "mark_saved", // moves the in-memory save baseline; not a write (srs-rust#1522)
  "set_attention", // in memory only, never written to the corpus
  "available_migrations",
  "blueprint_schema",
  "check_package_requirements",
  "clear_actor",
  "clear_write_guard",
  "compositions_for_container",
  "containers_for_instance",
  "context_field",
  "context_record",
  "context_record_markdown",
  "declared_extensions_conformance",
  "doctor",
  "export_archive",
  "export_package_bundle",
  "export_slice",
  "export_srsj",
  "export_tree",
  "find",
  "find_protocol_by_target_type",
  "find_similar",
  "free",
  "generate_schema_bundle",
  "get_allowed_lifecycle_transitions",
  "get_attachment_bytes",
  "get_container",
  "get_container_arrangement",
  "get_container_outline",
  "get_field",
  "get_field_value_by_name",
  "get_instance",
  "get_protocol_by_id",
  "get_composition",
  "get_record",
  "get_record_attachments",
  "get_type",
  "get_view",
  "list_attachments",
  "list_blueprint_structure",
  "list_blueprints",
  "compositions_showing",
  "list_compositions",
  "list_containers",
  "list_fields",
  "list_notes",
  "list_package_imports_json",
  "list_packages",
  "list_protocols",
  "list_records",
  "list_relation_types",
  "list_relations",
  "list_terms",
  "list_types",
  "list_views",
  "migration_notice",
  "neighbours",
  "open_mcp_session",
  "order_by_precedes",
  "protocol_run_get",
  "protocol_run_list",
  "render_composition",
  "repository_navigation",
  "resolve_composition_attachments",
  "resolve_container_view",
  "set_actor",
  "type_json_schema",
  "type_schema",
  "validate",
  "write_epoch",
]);

/**
 * `repo` with every mutating method refused while `isReadOnly()` is true (a live flag: saving a copy to
 * the user's own storage turns it off). Reads, exports and the agent-session plumbing pass through.
 */
export function readOnlyRepo(repo: SrsRepository, isReadOnly: () => boolean): SrsRepository {
  return new Proxy(repo, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (typeof prop !== "string" || typeof value !== "function" || !MUTATING_METHODS.has(prop))
        return value;
      return (...args: unknown[]) => {
        if (isReadOnly())
          throw new Error("This repository was opened read-only. Save a copy to edit it.");
        return value.apply(target, args);
      };
    },
  });
}

/**
 * The core session write guard over the whole repository: every container (so every member at write
 * time) and every record. ponytail: the core guard cannot say "everything": relation_create and a
 * record or note created outside any container are not covered by it (srs-rust guard.rs).
 */
export function readOnlyGuard(repo: SrsRepository): AgentWriteGuard {
  return {
    containerIds: listContainers(repo).map((c) => c.containerId),
    instanceIds: [
      ...listRecords(repo).map((r) => r.instanceId),
      ...repo.list_notes().notes.map((n) => n.instanceId),
    ],
    fillOnlyFields: [],
  };
}

/** Whether the recovery copy (localStorage) may hold the document: never one opened from a link. */
export const mayKeepWorkingCopy = (readOnlyHost: string | null, dirty: boolean): boolean =>
  !readOnlyHost && dirty;

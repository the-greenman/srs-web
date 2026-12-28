// @vitest-environment happy-dom
// srs-web#880: a stored value a form cannot edit (a number, a list, an object) is shown read-only, does not
// block the save as an empty required input, and is saved back unchanged.
import { fireEvent, render } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import RecordForm from "../src/lib/components/RecordForm.svelte";
import SectionForm from "../src/lib/editor/SectionForm.svelte";
import type { FieldFormDef } from "../src/lib/governance/types.js";
import type { SrsRecord } from "../src/lib/srs-client.js";

const f = (name: string): FieldFormDef => ({ name, label: name, valueType: "string", required: true });
const fields = ["name", "tracings", "made_of", "number", "fresh"].map(f);
const stored = {
  name: "Top 1",
  tracings: ["id-1", "id-2"],
  made_of: { cloth: "cotton", colour: "#24305e" },
  number: 0,
  fresh: false,
};
const record = (extra: Record<string, unknown> = {}): SrsRecord => ({
  instanceId: "r-1",
  typeId: "t",
  typeVersion: 1,
  fieldValues: { ...structuredClone(stored), ...extra },
});

const rename = async (container: HTMLElement) => {
  await fireEvent.input(container.querySelector("#rf-name") as HTMLInputElement, { target: { value: "Top 2" } });
  const form = container.querySelector("form") as HTMLFormElement;
  // What a browser checks before it lets a submit through.
  const empty = [...form.querySelectorAll<HTMLInputElement>("[required]")].filter((e) => e.value === "");
  expect(empty).toEqual([]);
  await fireEvent.submit(form);
};

const check = async (container: HTMLElement, onSave: ReturnType<typeof vi.fn>) => {
  expect(container.querySelectorAll('[data-testid="stored-value"]')).toHaveLength(4);
  expect(container.textContent).toContain("#24305e");
  expect(container.textContent).toContain("id-2");
  await rename(container);
  expect(onSave).toHaveBeenCalledWith({ fieldValues: { ...stored, name: "Top 2" } });
};

describe("a value a form cannot edit (srs-web#880)", () => {
  it("SectionForm shows it and saves it back", async () => {
    const onSave = vi.fn();
    const { container } = render(SectionForm, {
      props: { label: "garment", fields, composites: [], record: record(), onSave, onCancel: () => {} },
    });
    await check(container, onSave);
  });

  it("RecordForm shows it and saves it back", async () => {
    const onSave = vi.fn();
    const schema = { typeId: "t", typeVersion: 1, typeNamespace: "ns", typeName: "garment", label: "Garment", fields };
    const { container } = render(RecordForm, { props: { schema, record: record(), onSave, onCancel: () => {} } });
    await check(container, onSave);
  });

  it("SectionForm does the same inside a composite entry", async () => {
    const onSave = vi.fn();
    const marks = [{ shape: "dot", radius: 8.5, at: [{ across: 50, down: 25 }] }];
    const { container } = render(SectionForm, {
      props: {
        label: "print",
        fields: [f("name")],
        composites: [{ name: "marks", label: "Marks", order: 1, fields: ["shape", "radius", "at"].map(f) }],
        record: { ...record(), fieldValues: { name: "Dots", marks } },
        onSave,
        onCancel: () => {},
      },
    });
    const entry = container.querySelector('[data-testid="group-entry"]') as HTMLElement;
    expect(entry.querySelectorAll('[data-testid="stored-value"]')).toHaveLength(2);
    expect(entry.textContent).toContain("8.5");
    await rename(container);
    expect(onSave).toHaveBeenCalledWith({ fieldValues: { name: "Top 2", marks } });
  });

  it("an empty value stays an input, and a new record has inputs only", () => {
    const { container } = render(SectionForm, {
      props: { label: "garment", fields, composites: [], onSave: () => {}, onCancel: () => {} },
    });
    expect(container.querySelector('[data-testid="stored-value"]')).toBeNull();
    expect(container.querySelectorAll("input")).toHaveLength(5);
  });
});

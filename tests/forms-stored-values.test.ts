// @vitest-environment happy-dom
// srs-web#880: a stored value a form cannot edit (a number, a list, an object) is shown read-only, does not
// block the save as an empty required input, and is saved back unchanged.
import { fireEvent, render } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import RecordForm from "../src/lib/components/RecordForm.svelte";
import SectionForm from "../src/lib/editor/SectionForm.svelte";
import type { FieldFormDef } from "../src/lib/governance/types.js";
import { definitionToFields } from "../src/lib/editor/blueprint-fields.js";
import type { SchemaDefinition, SrsRecord } from "../src/lib/srs-client.js";

const f = (name: string): FieldFormDef => ({ name, label: name, valueType: "string", required: true, ...(name !== "name" && name !== "shape" && { notText: true }) });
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

  it("a wrongly typed value in a text field is shown beside its input, and can be put right", async () => {
    const text = f("name");
    const schema = { typeId: "t", typeVersion: 1, typeNamespace: "ns", typeName: "garment", label: "Garment", fields: [text] };
    const wrong = { ...record(), fieldValues: { name: ["Top 1"] } };
    for (const [form, props] of [
      [SectionForm, { label: "garment", fields: [text], composites: [] }],
      [RecordForm, { schema }],
    ] as const) {
      const onSave = vi.fn();
      // biome-ignore lint/suspicious/noExplicitAny: two components, one check
      const { container, unmount } = render(form as any, { props: { ...props, record: wrong, onSave, onCancel: () => {} } });
      expect(container.querySelector('[data-testid="stored-value"]')?.textContent).toContain("Top 1");
      await rename(container);
      expect(onSave).toHaveBeenCalledWith({ fieldValues: { name: "Top 2" } });
      unmount();
    }
  });

  it("the schema's declared type decides which fields can never hold text", () => {
    const def = {
      type: "object",
      properties: { a: { type: "string" }, b: { type: "number" }, c: { type: "object", properties: {} }, d: { type: "array", items: { type: "string" } }, e: { enum: ["x", "y"] }, f: {} },
    };
    expect(definitionToFields(def as unknown as SchemaDefinition).filter((x) => x.notText).map((x) => x.name)).toEqual(["b", "c", "d"]);
  });

  it("a required field of no declared type that holds a number does not block the save", async () => {
    // A dependent field: its engine schema has neither `type` nor `enum`.
    const untyped: FieldFormDef = { name: "value", label: "Value", valueType: "string", required: true };
    const schema = { typeId: "t", typeVersion: 1, typeNamespace: "ns", typeName: "x", label: "X", fields: [f("name"), untyped] };
    const five = { ...record(), fieldValues: { name: "Top 1", value: 5 } };
    for (const [form, props] of [
      [SectionForm, { label: "x", fields: schema.fields, composites: [] }],
      [RecordForm, { schema }],
    ] as const) {
      const onSave = vi.fn();
      // biome-ignore lint/suspicious/noExplicitAny: two components, one check
      const { container, unmount } = render(form as any, { props: { ...props, record: five, onSave, onCancel: () => {} } });
      await rename(container);
      expect(onSave).toHaveBeenCalledWith({ fieldValues: { name: "Top 2", value: 5 } });
      unmount();
    }
  });

  it("inside an entry, text typed over a stored value and cleared again gives the value back", async () => {
    const onSave = vi.fn();
    const untyped: FieldFormDef = { name: "value", label: "Value", valueType: "string", required: false };
    const { container } = render(SectionForm, {
      props: {
        label: "x",
        fields: [f("name")],
        composites: [{ name: "parts", label: "Parts", order: 1, fields: [untyped] }],
        record: { ...record(), fieldValues: { name: "Top 1", parts: [{ value: 4 }, { value: 5 }] } },
        onSave,
        onCancel: () => {},
      },
    });
    // The first entry goes, so the second must be known by itself and not by its place.
    await fireEvent.click(container.querySelector('[data-testid="group-remove-entry"]') as HTMLElement);
    const input = () => container.querySelector("#g-parts-0-value") as HTMLInputElement;
    await fireEvent.input(input(), { target: { value: "6" } });
    expect(container.querySelector('[data-testid="stored-value"]')?.textContent).toBe("5");
    const save = () => fireEvent.submit(container.querySelector("form") as HTMLFormElement);
    await save();
    expect(onSave).toHaveBeenLastCalledWith({ fieldValues: { name: "Top 1", parts: [{ value: "6" }] } });
    await fireEvent.input(input(), { target: { value: "" } });
    await save();
    expect(onSave).toHaveBeenLastCalledWith({ fieldValues: { name: "Top 1", parts: [{ value: 5 }] } });
  });
});

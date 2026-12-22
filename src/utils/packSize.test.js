import { buildPackIndex, packContents } from "./packSize";

const ix = buildPackIndex([
  { rawMaterialId: 78, materialCode: "RM0066", materialName: "Butter", packSize: 500, packUom: "g" },
  { rawMaterialId: 90, materialCode: "RM0100", materialName: "Oil", packSize: 18.5, packUom: "kg" },
]);

test("pack shows its contents", () => {
  expect(packContents(ix, 0.9, "pack", { code: "RM0066" })).toBe(" (450 g)");
  expect(packContents(ix, 0.01, "pack", { id: 189, name: "butter" })).toBe(" (5 g)");
  expect(packContents(ix, 0.02, "can", { code: "rm0100" })).toBe(" (370 g)");
  expect(packContents(ix, 2, "can", { code: "RM0100" })).toBe(" (37 kg)");
});

test("nothing for non-pack units or unknown materials", () => {
  expect(packContents(ix, 0.9, "kg", { code: "RM0066" })).toBe("");
  expect(packContents(ix, 0.9, "pack", { code: "XX" })).toBe("");
  expect(packContents(null, 0.9, "pack", { code: "RM0066" })).toBe("");
});

test("same container units as the server", () => {
  expect(packContents(ix, 2, "sack", { code: "RM0100" })).toBe(" (37 kg)");
  expect(packContents(ix, 2, "tin", { code: "RM0100" })).toBe("");
});

test("nothing for zero stock", () => {
  expect(packContents(ix, 0, "pack", { code: "RM0066" })).toBe("");
});

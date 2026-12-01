// the functions themselves are tested with the feature on (it is switched off in utils/features.js)
jest.mock("./features", () => ({ FEATURES: { barcode: true } }));
import { scanReader, findByBarcode } from "./barcode";

const typeAll = (read, text, start, gap) => {
  let out = null;
  [...text, "Enter"].forEach((k, i) => { const r = read(k, start + i * gap); if (r) out = r; });
  return out;
};

test("fast keys ending in Enter are a scan", () => {
  expect(typeAll(scanReader(), "4796000123456", 1000, 5)).toBe("4796000123456");
});

test("a person typing slowly is not a scan", () => {
  expect(typeAll(scanReader(), "4796000123456", 1000, 150)).toBeNull();
});

test("short bursts and a bare Enter are not a scan", () => {
  expect(typeAll(scanReader(), "12", 1000, 5)).toBeNull();
  expect(scanReader()("Enter", 1000)).toBeNull();
});

test("a pause before the scan starts a fresh code", () => {
  const read = scanReader();
  read("9", 0);
  expect(typeAll(read, "12345678", 5000, 5)).toBe("12345678");
});

test("findByBarcode matches the exact barcode only", () => {
  const items = [{ id: 1, barcode: "4796000123456" }, { id: 2, barcode: null }, { id: 3 }];
  expect(findByBarcode(items, " 4796000123456 ").id).toBe(1);
  expect(findByBarcode(items, "479600012345")).toBeUndefined();
  expect(findByBarcode(items, "")).toBeUndefined();
});

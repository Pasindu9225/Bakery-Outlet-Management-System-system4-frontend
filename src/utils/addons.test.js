import { addonKey, addonsPerItem, addonLabel, withAddons, addonPayload } from "./addons";

const cheese = { rawMaterialId: 31, name: "Extra cheese", price: 150 };
const egg = { rawMaterialId: 32, name: "Egg", price: 80 };

test("same add-ons in any order make the same line; none is its own line", () => {
  expect(addonKey([{ ...egg, qty: 2 }, { ...cheese, qty: 1 }])).toBe(addonKey([{ ...cheese, qty: 1 }, { ...egg, qty: 2 }]));
  expect(addonKey([{ ...cheese, qty: 0 }])).toBe("");
});

test("price, label and payload of the add-ons on one item", () => {
  const picked = [{ ...cheese, qty: 1 }, { ...egg, qty: 2 }, { ...egg, rawMaterialId: 99, qty: 0 }];
  expect(addonsPerItem(picked)).toBe(310);
  expect(addonLabel(picked)).toBe(" (+ Extra cheese, Egg x2)");
  expect(addonPayload(picked)).toEqual([{ rawMaterialId: 31, qty: 1 }, { rawMaterialId: 32, qty: 2 }]);
});

test("a cart line with add-ons: own id, name and prices include them; unset app price stays unset", () => {
  const kottu = { id: 7, name: "Chicken Kottu", price: 900, uberPrice: 1000, pickmePrice: 0 };
  const line = withAddons(kottu, [{ ...cheese, qty: 1 }]);
  expect(line.id).toBe(7);                                   // still the product
  expect(line.lineId).not.toBe(withAddons(kottu, []).lineId);
  expect(line.name).toBe("Chicken Kottu (+ Extra cheese)");
  expect(line.price).toBe(1050);
  expect(line.uberPrice).toBe(1150);
  expect(line.pickmePrice).toBe(0);
  expect(withAddons(kottu, []).name).toBe("Chicken Kottu");
});

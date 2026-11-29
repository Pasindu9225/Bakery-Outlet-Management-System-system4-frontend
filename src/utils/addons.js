// Add-ons on a bill line (client 29 Nov). A product lists the add-ons it takes ({rawMaterialId, name, price});
// the cashier picks how many of each for ONE item. The server prices them again from the product, never from here.

const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Only add-ons with a qty above 0. */
export const chosenAddons = (addons = []) => (addons || []).filter((a) => (a.qty || 0) > 0);

/** Same add-ons = same key (order does not matter); no add-ons = "". */
export const addonKey = (addons = []) =>
  chosenAddons(addons).map((a) => `${a.rawMaterialId}x${a.qty}`).sort().join(",");

/** Price of the add-ons on ONE item. */
export const addonsPerItem = (addons = []) =>
  money(chosenAddons(addons).reduce((s, a) => s + (Number(a.price) || 0) * a.qty, 0));

/** " (+ Extra cheese, Egg x2)" - shown on the cart line, the bill and the KOT. */
export const addonLabel = (addons = []) => {
  const list = chosenAddons(addons);
  return list.length ? ` (+ ${list.map((a) => (a.qty > 1 ? `${a.name} x${a.qty}` : a.name)).join(", ")})` : "";
};

/** A cart line for this product with these add-ons: its own line id, name and prices include the add-ons. */
export const withAddons = (product, addons = []) => {
  const list = chosenAddons(addons);
  const per = addonsPerItem(list);
  const plus = (p) => (Number(p) > 0 ? money(Number(p) + per) : p);   // an Uber / PickMe price only when it is set
  return {
    ...product,
    lineId: `${product.id}|${addonKey(list)}`,
    addons: list,
    name: `${product.name}${addonLabel(list)}`,
    price: money((Number(product.price) || 0) + per),
    uberPrice: plus(product.uberPrice),
    pickmePrice: plus(product.pickmePrice),
  };
};

/** What the server needs: which add-on and how many on ONE item. */
export const addonPayload = (addons = []) =>
  chosenAddons(addons).map((a) => ({ rawMaterialId: a.rawMaterialId, qty: a.qty }));

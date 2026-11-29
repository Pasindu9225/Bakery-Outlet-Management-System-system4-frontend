import { newBillRef, queueBill, offlineBills, syncBills, retryBill, isNetworkError, localNow, saveCache, loadCache } from "./offline";

beforeEach(() => localStorage.clear());

test("bill references are unique per computer and count up", () => {
  const a = newBillRef(), b = newBillRef();
  expect(a).toMatch(/^OFF-[A-Z0-9]{4}-0001$/);
  expect(b).toMatch(/^OFF-[A-Z0-9]{4}-0002$/);
  expect(a.slice(0, 8)).toBe(b.slice(0, 8));
});

test("local time is sent without a time zone", () => {
  expect(localNow()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
});

test("saved lists come back with their time", () => {
  saveCache("items:5", [{ id: 1 }]);
  expect(loadCache("items:5").data).toEqual([{ id: 1 }]);
  expect(loadCache("nothing")).toBeNull();
});

test("a network error is no answer at all; a server refusal is not", () => {
  expect(isNetworkError({ message: "Network Error" })).toBe(true);
  expect(isNetworkError({ response: { status: 400 }, message: "Not enough stock" })).toBe(false);
});

test("sync sends waiting bills, keeps refused ones with the reason, stops when there is no answer", async () => {
  queueBill({ clientRef: "OFF-T-1" });
  queueBill({ clientRef: "OFF-T-2" });
  queueBill({ clientRef: "OFF-T-3" });
  const seen = [];
  const submit = async (sale) => {
    seen.push(sale.clientRef);
    if (sale.clientRef === "OFF-T-2") throw { response: { status: 400 }, message: "Day end is done" };
    if (sale.clientRef === "OFF-T-3") throw { message: "Network Error" };
  };
  expect(await syncBills(submit)).toBe(1);
  expect(seen).toEqual(["OFF-T-1", "OFF-T-2", "OFF-T-3"]);
  expect(offlineBills().map((b) => [b.ref, b.status])).toEqual([["OFF-T-2", "FAILED"], ["OFF-T-3", "WAITING"]]);
  expect(offlineBills()[0].error).toBe("Day end is done");

  retryBill("OFF-T-2");
  expect(await syncBills(async () => {})).toBe(2);
  expect(offlineBills()).toEqual([]);
});

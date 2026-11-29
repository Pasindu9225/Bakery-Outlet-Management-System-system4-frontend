import { serviceChargeOf } from "./serviceCharge";

test("percent of the bill, rounded half-up to cents like the server", () => {
  expect(serviceChargeOf(1235, 10)).toBe(123.5);
  expect(serviceChargeOf(333.33, 7.5)).toBe(25);      // 24.99975 -> 25.00 (float maths would give 24.99)
  expect(serviceChargeOf(100.1, 10)).toBe(10.01);
  expect(serviceChargeOf(0.05, 10)).toBe(0.01);       // 0.005 -> 0.01
});

test("no % or nothing to charge = 0", () => {
  expect(serviceChargeOf(500, 0)).toBe(0);
  expect(serviceChargeOf(500, null)).toBe(0);
  expect(serviceChargeOf(0, 10)).toBe(0);
});

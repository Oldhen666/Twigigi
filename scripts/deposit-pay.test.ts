import assert from "node:assert/strict";
import test from "node:test";
import { cashDepositProblem, depositPayMethods, lineDepositCents, methodsForFulfillment } from "../lib/payments.ts";

test("a zero cash deposit keeps pickup cash and does not require a transfer method", () => {
  assert.equal(cashDepositProblem(["cash_pickup"], 0), null);
  assert.equal(lineDepositCents(0, 2, 6998), 0);
});

test("a cash deposit needs e-Transfer, PayPal, or Venmo and is charged per item", () => {
  assert.match(cashDepositProblem(["cash_pickup"], 1000) ?? "", /e-Transfer, PayPal, or Venmo/);
  assert.equal(cashDepositProblem(["cash_pickup", "interac"], 1000), null);
  assert.deepEqual(depositPayMethods(["cash_pickup", "interac", "paypal"]), ["interac", "paypal"]);
  assert.equal(lineDepositCents(1000, 2, 6998), 2000);
  assert.equal(lineDepositCents(5000, 1, 3499), 3499);
});

test("delivery and shipping still hide cash methods", () => {
  assert.deepEqual(methodsForFulfillment(["interac", "cash_pickup", "paypal"], "pickup"), ["interac", "cash_pickup", "paypal"]);
  assert.deepEqual(methodsForFulfillment(["interac", "cash_pickup", "paypal"], "shipping"), ["interac", "paypal"]);
});

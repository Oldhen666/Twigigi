import assert from "node:assert/strict";
import test from "node:test";
import { cashDepositProblem, depositCheckoutParams, depositPayMethods, lineDepositCents, methodsForFulfillment } from "../lib/payments.ts";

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

test("card deposit shows only when the seller connected Stripe", () => {
  assert.deepEqual(depositPayMethods(["cash_pickup", "interac"], false), ["interac"]);
  assert.deepEqual(depositPayMethods(["cash_pickup", "interac"], true), ["card", "interac"]);
  assert.deepEqual(depositPayMethods(["cash_pickup"], true), ["card"]);
  assert.equal(cashDepositProblem(["cash_pickup"], 500, true), null);
  assert.match(cashDepositProblem(["cash_pickup"], 500, false) ?? "", /connect Stripe/);
  assert.deepEqual(depositPayMethods(["cash_pickup", "interac"], true, false), ["interac"]);
  assert.deepEqual(depositPayMethods(["cash_pickup"], true, false), []);
  assert.match(cashDepositProblem(["cash_pickup"], 500, true, false) ?? "", /connect Stripe/);
});

test("deposit checkout charges only the deposit to the seller account session", () => {
  const params = depositCheckoutParams({
    orderId: "ord_1",
    amountCents: 500,
    currency: "CAD",
    itemName: "Catan board game",
    buyerEmail: "buyer@example.com",
    origin: "https://twigigi.com",
  });
  assert.equal(params.mode, "payment");
  assert.deepEqual(params.payment_method_types, ["card"]);
  assert.equal(params.line_items[0].price_data.unit_amount, 500);
  assert.equal(params.line_items[0].price_data.currency, "cad");
  assert.equal(params.metadata.purpose, "pickup_deposit");
  assert.equal(params.success_url, "https://twigigi.com/order/ord_1?session_id={CHECKOUT_SESSION_ID}");
  assert.equal(params.cancel_url, "https://twigigi.com/order/ord_1?canceled=1");
});

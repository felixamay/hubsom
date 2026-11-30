import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canTransitionOrderStatus,
  illegalOrderStatusError,
} from "./status-transitions";

test("unpaid checkout can only be paid or cancelled", () => {
  assert.equal(canTransitionOrderStatus("pending_payment", "paid"), true);
  assert.equal(canTransitionOrderStatus("pending_payment", "cancelled"), true);
  assert.equal(canTransitionOrderStatus("pending_payment", "processing"), false);
  assert.equal(canTransitionOrderStatus("pending_payment", "fulfilled"), false);
  assert.equal(canTransitionOrderStatus("pending_payment", "shipped"), false);
  assert.equal(canTransitionOrderStatus("pending_payment", "delivered"), false);
});

test("paid orders may move into fulfillment", () => {
  assert.equal(canTransitionOrderStatus("paid", "processing"), true);
  assert.equal(canTransitionOrderStatus("paid", "fulfilled"), true);
  assert.equal(canTransitionOrderStatus("paid", "cancelled"), true);
  assert.equal(canTransitionOrderStatus("paid", "pending_payment"), false);
});

test("cancelled and delivered orders cannot be resurrected", () => {
  assert.equal(canTransitionOrderStatus("cancelled", "paid"), false);
  assert.equal(canTransitionOrderStatus("cancelled", "processing"), false);
  assert.equal(canTransitionOrderStatus("delivered", "paid"), false);
  assert.equal(canTransitionOrderStatus("fulfilled", "cancelled"), false);
  assert.equal(canTransitionOrderStatus("cancelled", "cancelled"), true);
});

test("illegal transition error names unpaid skip", () => {
  assert.match(
    illegalOrderStatusError("pending_payment", "fulfilled"),
    /Unpaid orders can only be marked paid or cancelled/,
  );
  assert.equal(
    illegalOrderStatusError("cancelled", "paid"),
    "Cancelled orders cannot be reopened",
  );
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { orderStatusCountsAsPurchase } from "./purchase.ts";

describe("orderStatusCountsAsPurchase", () => {
  it("rejects unpaid checkout and cancellations", () => {
    assert.equal(orderStatusCountsAsPurchase("pending_payment"), false);
    assert.equal(orderStatusCountsAsPurchase("cancelled"), false);
  });

  it("accepts paid and fulfilled orders", () => {
    assert.equal(orderStatusCountsAsPurchase("paid"), true);
    assert.equal(orderStatusCountsAsPurchase("fulfilled"), true);
  });
});

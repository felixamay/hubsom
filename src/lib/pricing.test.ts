import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FLASH_SALE_MAX_DISCOUNT_PCT,
  clampFlashSaleDiscountPct,
  getEffectivePrice,
} from "./pricing.ts";

describe("flash sale checkout price", () => {
  it("applies a normal discount", () => {
    assert.equal(
      getEffectivePrice({
        priceGhs: 100,
        flashSale: { endsAt: "2099-01-01T00:00:00.000Z", discountPct: 20 },
      }),
      80,
    );
  });

  it("does not charge a negative price when discountPct exceeds 100", () => {
    assert.equal(clampFlashSaleDiscountPct(200), FLASH_SALE_MAX_DISCOUNT_PCT);
    assert.equal(
      getEffectivePrice({
        priceGhs: 100,
        flashSale: { endsAt: "2099-01-01T00:00:00.000Z", discountPct: 200 },
      }),
      10,
    );
  });

  it("does not inflate the price when discountPct is negative", () => {
    assert.equal(
      getEffectivePrice({
        priceGhs: 80,
        flashSale: { endsAt: "2099-01-01T00:00:00.000Z", discountPct: -50 },
      }),
      80,
    );
  });

  it("ignores non-numeric discount percentages", () => {
    assert.equal(
      getEffectivePrice({
        priceGhs: 40,
        flashSale: {
          endsAt: "2099-01-01T00:00:00.000Z",
          discountPct: Number.NaN,
        },
      }),
      40,
    );
  });
});

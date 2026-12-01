import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getEffectivePrice,
  isFlashSaleActive,
  normalizeFlashSaleInput,
} from "./pricing.ts";

const list = { priceGhs: 100 };

describe("isFlashSaleActive", () => {
  it("is false when there is no flash sale", () => {
    assert.equal(isFlashSaleActive(undefined), false);
  });

  it("is false after endsAt", () => {
    assert.equal(
      isFlashSaleActive(
        { endsAt: "2020-01-01T00:00:00.000Z", discountPct: 40 },
        Date.parse("2026-12-01T12:00:00.000Z"),
      ),
      false,
    );
  });

  it("is true before endsAt", () => {
    assert.equal(
      isFlashSaleActive(
        { endsAt: "2099-01-01T00:00:00.000Z", discountPct: 40 },
        Date.parse("2026-12-01T12:00:00.000Z"),
      ),
      true,
    );
  });
});

describe("getEffectivePrice", () => {
  it("uses list price when the flash sale has expired", () => {
    assert.equal(
      getEffectivePrice(
        {
          ...list,
          flashSale: { endsAt: "2020-01-01T00:00:00.000Z", discountPct: 40 },
        },
        Date.parse("2026-12-01T12:00:00.000Z"),
      ),
      100,
    );
  });

  it("applies the discount while the sale is live", () => {
    assert.equal(
      getEffectivePrice(
        {
          ...list,
          flashSale: { endsAt: "2099-01-01T00:00:00.000Z", discountPct: 20 },
        },
        Date.parse("2026-12-01T12:00:00.000Z"),
      ),
      80,
    );
  });

  it("never returns a negative price for >100% discounts", () => {
    assert.equal(
      getEffectivePrice(
        {
          ...list,
          flashSale: { endsAt: "2099-01-01T00:00:00.000Z", discountPct: 150 },
        },
        Date.parse("2026-12-01T12:00:00.000Z"),
      ),
      0,
    );
  });
});

describe("normalizeFlashSaleInput", () => {
  it("rejects expired windows", () => {
    assert.throws(
      () =>
        normalizeFlashSaleInput(
          { endsAt: "2020-01-01T00:00:00.000Z", discountPct: 20 },
          Date.parse("2026-12-01T12:00:00.000Z"),
        ),
      /endsAt/,
    );
  });

  it("rejects discounts outside 1–90", () => {
    assert.throws(
      () =>
        normalizeFlashSaleInput(
          { endsAt: "2099-01-01T00:00:00.000Z", discountPct: 150 },
          Date.parse("2026-12-01T12:00:00.000Z"),
        ),
      /discountPct/,
    );
  });
});

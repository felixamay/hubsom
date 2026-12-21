import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BUYER_ADDRESS_LOCKED_ERROR,
  assertSellerCannotRewriteBuyerAddress,
  sellerAllowedDestinationOverlay,
} from "./buyer-dropoff.ts";

describe("seller drop-off address lock", () => {
  it("allows a location-only pin so riders can navigate", () => {
    assert.doesNotThrow(() =>
      assertSellerCannotRewriteBuyerAddress({
        location: { latitude: 5.6037, longitude: -0.187, source: "manual" },
      }),
    );
    const overlay = sellerAllowedDestinationOverlay({
      location: { latitude: 5.6037, longitude: -0.187, source: "manual" },
      notes: "Gate on the left",
      label: "Home",
    });
    assert.equal(overlay.location?.latitude, 5.6037);
    assert.equal(overlay.notes, "Gate on the left");
    assert.equal(overlay.label, "Home");
    assert.equal("recipientName" in overlay, false);
    assert.equal("line1" in overlay, false);
  });

  it("rejects rewriting the paid checkout street or recipient", () => {
    assert.throws(
      () =>
        assertSellerCannotRewriteBuyerAddress({
          recipientName: "Thief",
          phone: "0249999999",
          line1: "Warehouse 9",
          city: "Tema",
          region: "Greater Accra",
        }),
      { message: BUYER_ADDRESS_LOCKED_ERROR },
    );
    assert.throws(
      () => assertSellerCannotRewriteBuyerAddress({ line1: "Attacker street" }),
      { message: BUYER_ADDRESS_LOCKED_ERROR },
    );
    assert.throws(
      () => assertSellerCannotRewriteBuyerAddress({ city: "Kumasi" }),
      { message: BUYER_ADDRESS_LOCKED_ERROR },
    );
    assert.throws(
      () => assertSellerCannotRewriteBuyerAddress({ phone: "0200000000" }),
      { message: BUYER_ADDRESS_LOCKED_ERROR },
    );
  });

  it("ignores an empty patch", () => {
    assert.doesNotThrow(() => assertSellerCannotRewriteBuyerAddress(undefined));
    assert.doesNotThrow(() => assertSellerCannotRewriteBuyerAddress(null));
    assert.deepEqual(sellerAllowedDestinationOverlay(undefined), {});
  });

  it("does not copy street fields into the overlay a seller may apply", () => {
    assert.throws(
      () =>
        sellerAllowedDestinationOverlay({
          line1: "Warehouse 9",
          location: { latitude: 5.6, longitude: -0.2, source: "manual" },
        }),
      { message: BUYER_ADDRESS_LOCKED_ERROR },
    );
  });
});

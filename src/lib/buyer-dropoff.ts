import type { OrderShipping } from "@/types/orders";

/** Street / recipient fields captured at checkout. Sellers may add a map pin. */
export const BUYER_ADDRESS_FIELDS = [
  "recipientName",
  "phone",
  "line1",
  "line2",
  "city",
  "region",
] as const;

export const BUYER_ADDRESS_LOCKED_ERROR =
  "Sellers cannot change the buyer's delivery address. Keep the checkout address and add a map pin if riders need coordinates.";

export type BuyerAddressField = (typeof BUYER_ADDRESS_FIELDS)[number];

/**
 * Sellers pack and dispatch; they must not rewrite who receives a paid order
 * or where it goes. A pin (`location`) is allowed so riders can navigate.
 */
export function assertSellerCannotRewriteBuyerAddress(
  patch: Partial<OrderShipping> | undefined | null,
): void {
  if (!patch) return;
  for (const key of BUYER_ADDRESS_FIELDS) {
    if (patch[key] !== undefined) {
      throw new Error(BUYER_ADDRESS_LOCKED_ERROR);
    }
  }
}

/** Location (and optional notes/label) a seller may attach without moving the drop-off. */
export function sellerAllowedDestinationOverlay(
  patch: Partial<OrderShipping> | undefined | null,
): Partial<Pick<OrderShipping, "location" | "notes" | "label">> {
  assertSellerCannotRewriteBuyerAddress(patch);
  if (!patch) return {};
  const overlay: Partial<Pick<OrderShipping, "location" | "notes" | "label">> =
    {};
  if ("location" in patch) overlay.location = patch.location;
  if ("notes" in patch) overlay.notes = patch.notes;
  if ("label" in patch) overlay.label = patch.label;
  return overlay;
}

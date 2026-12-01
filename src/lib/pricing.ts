import type { Product } from "@/types";

export type FlashSaleWindow = NonNullable<Product["flashSale"]>;

/** True while a flash sale is still inside its `endsAt` window. */
export function isFlashSaleActive(
  flashSale: Product["flashSale"] | null | undefined,
  now = Date.now(),
): boolean {
  if (!flashSale) return false;
  const endsAt = Date.parse(flashSale.endsAt);
  if (!Number.isFinite(endsAt) || endsAt <= now) return false;
  const pct = Number(flashSale.discountPct);
  return Number.isFinite(pct) && pct > 0;
}

/**
 * List price unless an unexpired flash sale is in effect.
 * Expired, malformed, or >100% discounts never produce a negative unit price.
 */
export function getEffectivePrice(
  product: Pick<Product, "priceGhs" | "flashSale">,
  now = Date.now(),
): number {
  const raw = Number(product.priceGhs);
  const list = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  if (!isFlashSaleActive(product.flashSale, now)) return list;
  const pct = Math.min(
    100,
    Math.max(0, Number(product.flashSale!.discountPct) || 0),
  );
  return Math.max(0, Math.round(list * (1 - pct / 100)));
}

/** Rejects expired or out-of-range flash-sale payloads on product create. */
export function normalizeFlashSaleInput(
  input: FlashSaleWindow | null | undefined,
  now = Date.now(),
): FlashSaleWindow | undefined {
  if (!input) return undefined;
  const pct = Number(input.discountPct);
  if (!Number.isFinite(pct) || pct < 1 || pct > 90) {
    throw new Error("flashSale.discountPct must be between 1 and 90");
  }
  const endsAt = Date.parse(input.endsAt);
  if (!Number.isFinite(endsAt) || endsAt <= now) {
    throw new Error("flashSale.endsAt must be a future timestamp");
  }
  return {
    endsAt: new Date(endsAt).toISOString(),
    discountPct: Math.floor(pct),
  };
}

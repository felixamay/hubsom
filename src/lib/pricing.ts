/** Matches the Add product form (1–90). Checkout never applies more than this. */
export const FLASH_SALE_MAX_DISCOUNT_PCT = 90;

export function clampFlashSaleDiscountPct(value: unknown): number {
  const pct = Math.round(Number(value));
  if (!Number.isFinite(pct)) return 0;
  return Math.min(FLASH_SALE_MAX_DISCOUNT_PCT, Math.max(0, pct));
}

export function getEffectivePrice(product: {
  priceGhs: number;
  flashSale?: { discountPct: number } | null;
}): number {
  const price = Number(product.priceGhs);
  if (!Number.isFinite(price)) return 0;
  const base = Math.max(0, price);
  if (!product.flashSale) return Math.round(base);
  const pct = clampFlashSaleDiscountPct(product.flashSale.discountPct);
  return Math.max(0, Math.round(base * (1 - pct / 100)));
}

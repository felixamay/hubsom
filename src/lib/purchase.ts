/** Checkout writes pending_payment before money is captured. */
export function orderStatusCountsAsPurchase(status: string): boolean {
  return status === "paid" || status === "fulfilled";
}

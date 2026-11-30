/**
 * Seller-facing order status changes. Checkout creates pending_payment;
 * only a paid capture (or an explicit cancel) may leave that state.
 * Processing/shipped/delivered are Flutter fulfillment labels.
 */
export function canTransitionOrderStatus(from: string, to: string): boolean {
  if (from === to) return true;
  switch (from) {
    case "pending_payment":
      return to === "paid" || to === "cancelled";
    case "paid":
      return (
        to === "processing" ||
        to === "shipped" ||
        to === "delivered" ||
        to === "fulfilled" ||
        to === "cancelled"
      );
    case "processing":
      return (
        to === "shipped" ||
        to === "delivered" ||
        to === "fulfilled" ||
        to === "cancelled"
      );
    case "shipped":
      return to === "delivered" || to === "fulfilled";
    default:
      return false;
  }
}

export function illegalOrderStatusError(from: string, to: string): string {
  const current = from.replaceAll("_", " ");
  const next = to.replaceAll("_", " ");
  if (from === "pending_payment") {
    return `Unpaid orders can only be marked paid or cancelled (not ${next})`;
  }
  if (from === "cancelled") {
    return "Cancelled orders cannot be reopened";
  }
  return `Cannot change order from ${current} to ${next}`;
}

import type { Order, OrderLine } from "@/types/orders";

/** True when every line belongs to this seller (no mixed-cart order). */
export function sellerOwnsAllLines(
  lines: Array<{ sellerId?: string }>,
  sellerId: string,
): boolean {
  return (
    Boolean(sellerId) &&
    lines.length > 0 &&
    lines.every((line) => line.sellerId === sellerId)
  );
}

export function sellerOwnsOrder(order: Pick<Order, "lines">, sellerId: string) {
  return sellerOwnsAllLines(order.lines, sellerId);
}

export function groupLinesBySeller<T extends Pick<OrderLine, "sellerId">>(
  lines: T[],
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const line of lines) {
    const sellerId = line.sellerId;
    if (!sellerId) continue;
    const bucket = grouped.get(sellerId) ?? [];
    bucket.push(line);
    grouped.set(sellerId, bucket);
  }
  return grouped;
}

export function subtotalForLines(
  lines: Array<{ lineTotalGhs: number }>,
): number {
  return lines.reduce((sum, line) => sum + line.lineTotalGhs, 0);
}

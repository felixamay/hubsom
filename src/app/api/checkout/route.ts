import { NextResponse } from "next/server";
import { auth } from "@/auth";
import {
  createOrder,
  formatShippingBlock,
  normalizeShipping,
  type Order,
  type OrderShipping,
} from "@/lib/data/orders";
import { sendDirectMessage } from "@/lib/data/messages";
import { adjustProductStock, getProduct } from "@/lib/data/products";
import { getSeller } from "@/lib/data/sellers";
import { getUserById, listUsers, upsertAddress } from "@/lib/data/users";
import { formatGhs } from "@/lib/currency";
import {
  groupLinesBySeller,
  subtotalForLines,
} from "@/lib/orders/seller-scope";
import { getEffectivePrice } from "@/lib/pricing";
import type { ProductCategory } from "@/types";

export async function POST(request: Request) {
  const session = await auth();
  const body = (await request.json()) as {
    items?: Array<{ productId: string; quantity: number }>;
    streamId?: string;
    oneTap?: boolean;
    shipping?: Partial<OrderShipping>;
    addressId?: string;
    saveAddress?: boolean;
  };

  if (!body.items?.length) {
    return NextResponse.json({ error: "items required" }, { status: 400 });
  }

  try {
    let shippingInput = body.shipping;
    const userId = session?.user?.id;
    const user = userId ? await getUserById(userId) : undefined;

    if (body.addressId && user) {
      const saved = user.addresses.find((a) => a.id === body.addressId);
      if (!saved) {
        return NextResponse.json(
          { error: "Saved address not found" },
          { status: 400 },
        );
      }
      shippingInput = {
        recipientName:
          body.shipping?.recipientName?.trim() || user.name || "Customer",
        phone: body.shipping?.phone?.trim() || saved.phone || user.phone || "",
        line1: saved.line1,
        line2: saved.line2,
        city: saved.city,
        region: saved.region,
        label: saved.label,
        notes: body.shipping?.notes,
        location: body.shipping?.location ?? saved.location,
      };
    }

    const shipping = normalizeShipping(shippingInput);

    if (userId && body.saveAddress) {
      await upsertAddress(userId, {
        label: shipping.label || "Delivery",
        line1: shipping.line1,
        line2: shipping.line2,
        city: shipping.city,
        region: shipping.region,
        phone: shipping.phone,
        isDefault: true,
        location: shipping.location,
      });
    }

    const lines = [];
    for (const item of body.items) {
      const product = await getProduct(item.productId);
      if (!product) {
        return NextResponse.json(
          { error: `Unknown product ${item.productId}` },
          { status: 400 },
        );
      }
      if (product.stock < item.quantity) {
        return NextResponse.json(
          { error: `Insufficient stock for ${product.name}` },
          { status: 409 },
        );
      }
      const unit = getEffectivePrice(product);
      lines.push({
        productId: product.id,
        sellerId: product.sellerId,
        name: product.name,
        image: product.images[0],
        quantity: item.quantity,
        unitPriceGhs: unit,
        lineTotalGhs: unit * item.quantity,
        category: product.category as ProductCategory,
      });
    }

    const bySeller = groupLinesBySeller(lines);
    if (bySeller.size === 0) {
      return NextResponse.json(
        { error: "Each item needs a seller before checkout" },
        { status: 400 },
      );
    }

    const subtotalGhs = subtotalForLines(lines);

    for (const line of lines) {
      await adjustProductStock(line.productId, -line.quantity);
    }

    const buyerName =
      user?.name || session?.user?.name || shipping.recipientName;
    const buyerEmail = user?.email || session?.user?.email || undefined;
    const paymentMethods = ["Mobile Money", "Card", "Hubsom Pay"] as const;
    const deliveryEstimate = "Same-day Accra · 1–3 days nationwide";

    // One order per store so seller A cannot fulfill/cancel seller B's lines.
    const orders: Order[] = [];
    for (const sellerLines of bySeller.values()) {
      orders.push(
        await createOrder({
          currency: "GHS",
          subtotalGhs: subtotalForLines(sellerLines),
          status: "pending_payment",
          userId,
          buyerName,
          buyerEmail,
          streamId: body.streamId,
          oneTap: Boolean(body.oneTap),
          lines: sellerLines,
          shipping,
          paymentMethods: [...paymentMethods],
          deliveryEstimate,
        }),
      );
    }

    const primary = orders[0];
    if (!primary) {
      return NextResponse.json({ error: "Checkout failed" }, { status: 500 });
    }

    if (userId) {
      const allUsers = await listUsers();
      for (const order of orders) {
        const sellerId = order.lines[0]?.sellerId;
        if (!sellerId) continue;
        const seller = await getSeller(sellerId);
        const ownerId =
          seller?.ownerUserId ??
          allUsers.find((u) => u.sellerId === sellerId)?.id;
        if (!ownerId || ownerId === userId) continue;

        const productBlock = order.lines
          .map(
            (l) =>
              `• ${l.name} ×${l.quantity} — ${formatGhs(l.lineTotalGhs)} (${l.category})`,
          )
          .join("\n");

        const text = [
          `New Hubsom order ${order.id}`,
          `Buyer: ${order.buyerName ?? shipping.recipientName}`,
          order.buyerEmail ? `Email: ${order.buyerEmail}` : null,
          "",
          "Products:",
          productBlock,
          `Subtotal: ${formatGhs(order.subtotalGhs)}`,
          "",
          "Ship to:",
          formatShippingBlock(shipping),
          "",
          `Status: ${order.status.replace("_", " ")}`,
          order.streamId ? `From live: ${order.streamId}` : null,
        ]
          .filter((line) => line !== null)
          .join("\n");

        try {
          await sendDirectMessage({
            fromUserId: userId,
            toUserId: ownerId,
            text,
          });
        } catch {
          /* non-blocking */
        }
      }
    }

    return NextResponse.json({
      orderId: primary.id,
      orderIds: orders.map((order) => order.id),
      currency: primary.currency,
      subtotalGhs,
      deliveryEstimate: primary.deliveryEstimate,
      paymentMethods: primary.paymentMethods,
      streamId: primary.streamId,
      oneTap: primary.oneTap,
      lines,
      shipping: primary.shipping,
      status: primary.status,
      createdAt: primary.createdAt,
      orders: orders.map((order) => ({
        orderId: order.id,
        subtotalGhs: order.subtotalGhs,
        status: order.status,
        lines: order.lines,
        createdAt: order.createdAt,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Checkout failed" },
      { status: 400 },
    );
  }
}

import { createOrder } from "@/lib/data/orders";
import { getProduct } from "@/lib/data/products";
import type { LiveAuction, LiveStream, ProductCategory } from "@/types";
import { winnerOrderId } from "@/lib/data/auction-close";

export {
  auctionHasWinner,
  closeAuction,
  closedAuctionStatus,
  winnerOrderId,
} from "@/lib/data/auction-close";

export async function attachWinnerOrder(
  stream: LiveStream,
  auction: LiveAuction,
): Promise<LiveAuction> {
  if (auction.status !== "sold") return auction;
  const orderId = auction.orderId || winnerOrderId(auction.id);
  const product = await getProduct(auction.productId);
  const price = auction.currentBidGhs;
  const category = (product?.category ?? "miscellaneous") as ProductCategory;
  await createOrder({
    id: orderId,
    currency: "GHS",
    subtotalGhs: price,
    status: "paid",
    userId: auction.highestBidderId,
    buyerName: auction.highestBidder,
    buyerEmail: auction.highestBidderEmail,
    streamId: stream.id,
    lines: [
      {
        productId: auction.productId,
        sellerId: stream.sellerId,
        name: product?.name ?? "Live auction win",
        image: product?.images[0],
        quantity: 1,
        unitPriceGhs: price,
        lineTotalGhs: price,
        category,
      },
    ],
    shipping: {
      recipientName: auction.highestBidder?.trim() || "Auction winner",
      phone: "TBD",
      line1: "Live auction win — confirm delivery with buyer",
      city: "Accra",
      region: "Greater Accra",
      notes: `Won on Hubsom live auction ${auction.id}`,
      label: "Live auction",
    },
    paymentMethods: ["live-auction"],
    deliveryEstimate: "Arrange with buyer",
  });
  return { ...auction, orderId };
}

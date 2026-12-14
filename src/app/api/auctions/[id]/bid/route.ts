import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { applyAuctionBid } from "@/lib/data/stream-registry";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in to place a bid" }, { status: 401 });
  }

  const { id } = await context.params;

  let body: { amountGhs?: number } = {};
  try {
    body = (await request.json()) as { amountGhs?: number };
  } catch {
    body = {};
  }

  const amountRaw = Number(body.amountGhs);
  if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
    return NextResponse.json(
      { error: "A positive bid amount is required" },
      { status: 400 },
    );
  }
  const amount = Math.round(amountRaw * 100) / 100;

  const bidderName =
    session.user.name?.trim() ||
    session.user.email?.split("@")[0] ||
    "Bidder";

  const result = await applyAuctionBid({
    auctionId: id,
    amountGhs: amount,
    bidderName,
    bidderId: session.user.id,
    bidderEmail: session.user.email ?? undefined,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        auction: result.auction,
        minNextGhs: result.minNextGhs,
        currentBidGhs: result.currentBidGhs,
      },
      { status: result.status },
    );
  }

  const nextAuction = result.auction;
  return NextResponse.json({
    auctionId: id,
    streamId: result.stream.id,
    currentBidGhs: nextAuction.currentBidGhs,
    bidderCount: nextAuction.bidderCount,
    highestBidder: nextAuction.highestBidder,
    highestBidderId: nextAuction.highestBidderId,
    endsAt: nextAuction.endsAt,
    minIncrementGhs: nextAuction.minIncrementGhs,
    status: nextAuction.status,
    auction: nextAuction,
  });
}

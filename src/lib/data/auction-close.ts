import type { LiveAuction } from "../../types";

export function auctionHasWinner(auction: LiveAuction): boolean {
  return (
    auction.bidderCount > 0 ||
    Boolean(auction.highestBidder?.trim()) ||
    Boolean(auction.highestBidderId?.trim())
  );
}

export function closedAuctionStatus(auction: LiveAuction): "sold" | "unsold" {
  return auctionHasWinner(auction) ? "sold" : "unsold";
}

/** Close an in-flight auction without wiping a winning bid as unsold. */
export function closeAuction(auction: LiveAuction): LiveAuction {
  if (auction.status === "sold" || auction.status === "unsold") {
    return auction;
  }
  return {
    ...auction,
    status: closedAuctionStatus(auction),
  };
}

export function winnerOrderId(auctionId: string): string {
  return `ord_auc_${auctionId}`;
}

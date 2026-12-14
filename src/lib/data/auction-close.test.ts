import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  auctionHasWinner,
  closeAuction,
  closedAuctionStatus,
  winnerOrderId,
} from "./auction-close";
import type { LiveAuction } from "../../types";

function auction(partial: Partial<LiveAuction> = {}): LiveAuction {
  return {
    id: "auction-1",
    productId: "p1",
    startingBidGhs: 50,
    currentBidGhs: 50,
    minIncrementGhs: 10,
    endsAt: new Date(Date.now() - 1000).toISOString(),
    bidderCount: 0,
    status: "open",
    ...partial,
  };
}

describe("closedAuctionStatus", () => {
  it("marks auctions with no bids as unsold", () => {
    assert.equal(closedAuctionStatus(auction()), "unsold");
    assert.equal(auctionHasWinner(auction()), false);
  });

  it("marks auctions with a high bidder as sold", () => {
    const withName = auction({
      bidderCount: 1,
      currentBidGhs: 150,
      highestBidder: "Kojo Bidder",
    });
    assert.equal(closedAuctionStatus(withName), "sold");
    assert.equal(auctionHasWinner(withName), true);
  });

  it("treats bidderCount as a winner even without a display name", () => {
    const counted = auction({ bidderCount: 2, currentBidGhs: 90 });
    assert.equal(closedAuctionStatus(counted), "sold");
  });

  it("does not rewrite an already-sold or already-unsold lot", () => {
    const sold = closeAuction(auction({ status: "sold", highestBidder: "Ama" }));
    assert.equal(sold.status, "sold");
    const unsold = closeAuction(auction({ status: "unsold" }));
    assert.equal(unsold.status, "unsold");
  });

  it("uses a stable winner order id so settlement is idempotent", () => {
    assert.equal(winnerOrderId("auction-1"), "ord_auc_auction-1");
  });
});

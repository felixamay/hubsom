import { AsyncLocalStorage } from "async_hooks";
import { promises as fs } from "fs";
import path from "path";
import type { LiveAuction, LiveStream, ProductCategory, StreamHost } from "@/types";
import {
  attachWinnerOrder,
  closeAuction,
} from "@/lib/data/auction-settlement";
import { getProduct } from "@/lib/data/products";
import { ensureDefaultSeller } from "@/lib/data/sellers";

const DATA_DIR = path.join(process.cwd(), ".data");
const STORE_FILE = path.join(DATA_DIR, "live-streams.json");

type StoreShape = Record<string, LiveStream>;

let writeChain: Promise<unknown> = Promise.resolve();
const lockHeld = new AsyncLocalStorage<boolean>();

function withStreamStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  if (lockHeld.getStore()) return fn();
  const run = writeChain.then(
    () => lockHeld.run(true, fn),
    () => lockHeld.run(true, fn),
  );
  writeChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function ensureStore(): Promise<StoreShape> {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const raw = await fs.readFile(STORE_FILE, "utf8");
    return JSON.parse(raw) as StoreShape;
  } catch {
    const empty: StoreShape = {};
    await fs.writeFile(STORE_FILE, JSON.stringify(empty, null, 2), "utf8");
    return empty;
  }
}

async function writeStore(store: StoreShape) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(STORE_FILE, JSON.stringify(store, null, 2), "utf8");
}

export async function listAllStreams(): Promise<LiveStream[]> {
  const store = await ensureStore();
  return Object.values(store).sort((a, b) => {
    const rank = (s: LiveStream) =>
      s.status === "live" ? 0 : s.status === "scheduled" ? 1 : 2;
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    return (b.startedAt ?? "").localeCompare(a.startedAt ?? "");
  });
}

export async function getStreamById(
  id: string,
): Promise<LiveStream | undefined> {
  const store = await ensureStore();
  return store[id];
}

export async function upsertStream(stream: LiveStream): Promise<LiveStream> {
  return withStreamStoreLock(async () => {
    const store = await ensureStore();
    store[stream.id] = stream;
    await writeStore(store);
    return stream;
  });
}

export async function patchStream(
  id: string,
  patch: Partial<LiveStream>,
): Promise<LiveStream | undefined> {
  return withStreamStoreLock(async () => {
    const current = await getStreamById(id);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    return upsertStream(next);
  });
}

export async function endLiveStream(id: string): Promise<LiveStream | undefined> {
  return withStreamStoreLock(async () => {
    const current = await getStreamById(id);
    if (!current) return undefined;
    if (current.status === "ended" || current.status === "replay") {
      return current;
    }

    let auction = current.auction;
    if (
      auction &&
      (auction.status === "open" || auction.status === "closing")
    ) {
      auction = closeAuction(auction);
      auction = await attachWinnerOrder(current, auction);
    }

    return upsertStream({
      ...current,
      status: "ended",
      endedAt: new Date().toISOString(),
      auction,
      replayAvailable: current.replayAvailable || Boolean(current.recordingUrl),
    });
  });
}

export type ApplyAuctionBidInput = {
  auctionId: string;
  amountGhs: number;
  bidderName: string;
  bidderId: string;
  bidderEmail?: string;
};

export type ApplyAuctionBidResult =
  | { ok: true; stream: LiveStream; auction: LiveAuction }
  | {
      ok: false;
      status: number;
      error: string;
      auction?: LiveAuction;
      minNextGhs?: number;
      currentBidGhs?: number;
    };

export async function applyAuctionBid(
  input: ApplyAuctionBidInput,
): Promise<ApplyAuctionBidResult> {
  return withStreamStoreLock(async () => {
    const stream = await findStreamByAuctionId(input.auctionId);
    if (!stream?.auction) {
      return { ok: false, status: 404, error: "Auction not found" };
    }

    const auction = stream.auction;
    if (auction.status !== "open" && auction.status !== "closing") {
      return {
        ok: false,
        status: 400,
        error: "This auction is no longer accepting bids",
        auction,
      };
    }

    if (new Date(auction.endsAt).getTime() <= Date.now()) {
      const closed = closeAuction(auction);
      const settled = await attachWinnerOrder(stream, closed);
      const updated = await upsertStream({ ...stream, auction: settled });
      return {
        ok: false,
        status: 400,
        error: "Auction has ended",
        auction: updated.auction ?? settled,
      };
    }

    const minNext =
      Math.round((auction.currentBidGhs + auction.minIncrementGhs) * 100) /
      100;
    if (input.amountGhs < minNext) {
      return {
        ok: false,
        status: 400,
        error: `Bid must be at least GHS ${minNext.toFixed(2)}`,
        minNextGhs: minNext,
        currentBidGhs: auction.currentBidGhs,
        auction,
      };
    }

    const nextAuction: LiveAuction = {
      ...auction,
      currentBidGhs: input.amountGhs,
      bidderCount: auction.bidderCount + 1,
      highestBidder: input.bidderName,
      highestBidderId: input.bidderId,
      highestBidderEmail: input.bidderEmail,
      status: "open",
    };

    const updated = await upsertStream({ ...stream, auction: nextAuction });
    return {
      ok: true,
      stream: updated,
      auction: updated.auction ?? nextAuction,
    };
  });
}

export interface CreateStreamInput {
  title: string;
  description?: string;
  sellerId?: string;
  productIds: string[];
  pinnedProductId?: string;
  auctionProductId?: string;
  multiHost?: boolean;
  enableRecording?: boolean;
  startingBidGhs?: number;
}

export async function createLiveStream(
  input: CreateStreamInput,
): Promise<LiveStream> {
  const seller = input.sellerId
    ? { id: input.sellerId }
    : await ensureDefaultSeller();

  const id = `stream-${Date.now().toString(36)}`;
  const channelName = `hubsom_${id.replace(/[^a-z0-9]/gi, "_").toLowerCase()}`;

  const productIds: string[] = [];
  for (const pid of input.productIds) {
    if (await getProduct(pid)) productIds.push(pid);
  }

  const categories = Array.from(
    new Set(
      (
        await Promise.all(
          productIds.map(async (pid) => (await getProduct(pid))?.category),
        )
      ).filter(Boolean) as ProductCategory[],
    ),
  );

  const hosts: StreamHost[] = [
    {
      id: "host-you",
      name: "You",
      role: "host",
      avatar: "/brand/hubsom-logo.png",
    },
  ];

  if (input.multiHost) {
    hosts.push(
      {
        id: "guest-slot",
        name: "Guest slot open",
        role: "guest",
        avatar: "/brand/hubsom-logo.png",
      },
      {
        id: "mod-slot",
        name: "Moderator",
        role: "moderator",
        avatar: "/brand/hubsom-logo.png",
      },
    );
  }

  const auctionProductId = input.auctionProductId;
  const auction =
    auctionProductId && productIds.includes(auctionProductId)
      ? {
          id: `auction-${Date.now().toString(36)}`,
          productId: auctionProductId,
          startingBidGhs: input.startingBidGhs ?? 50,
          currentBidGhs: input.startingBidGhs ?? 50,
          minIncrementGhs: 10,
          endsAt: new Date(Date.now() + 1000 * 60 * 30).toISOString(),
          bidderCount: 0,
          status: "open" as const,
        }
      : undefined;

  const firstProduct = productIds[0]
    ? await getProduct(productIds[0])
    : undefined;

  const stream: LiveStream = {
    id,
    title: input.title.trim() || "Hubsom Live Show",
    description:
      input.description?.trim() ||
      "Live commerce on Hubsom — pin, bid, and one-tap checkout.",
    sellerId: seller.id,
    status: "live",
    channelName,
    cover: firstProduct?.images[0] ?? "/brand/hubsom-logo.png",
    viewerCount: 1,
    peakViewers: 1,
    startedAt: new Date().toISOString(),
    productIds,
    pinnedProductId:
      input.pinnedProductId ??
      auctionProductId ??
      productIds[0],
    hosts,
    auction,
    categories,
    latencyMs: 0,
    isMultiHost: Boolean(input.multiHost),
    replayAvailable: Boolean(input.enableRecording),
  };

  return upsertStream(stream);
}

export async function findStreamByAuctionId(auctionId: string) {
  const streams = await listAllStreams();
  return streams.find((s) => s.auction?.id === auctionId);
}

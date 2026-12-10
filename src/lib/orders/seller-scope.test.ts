import assert from "node:assert/strict";
import test from "node:test";
import {
  groupLinesBySeller,
  sellerOwnsAllLines,
  subtotalForLines,
} from "./seller-scope.ts";

test("sellerOwnsAllLines is false when another store has a line", () => {
  const lines = [
    { sellerId: "seller-a", lineTotalGhs: 40 },
    { sellerId: "seller-b", lineTotalGhs: 60 },
  ];
  assert.equal(sellerOwnsAllLines(lines, "seller-a"), false);
  assert.equal(sellerOwnsAllLines(lines, "seller-b"), false);
});

test("sellerOwnsAllLines is true only for a single-seller order", () => {
  const lines = [
    { sellerId: "seller-a", lineTotalGhs: 40 },
    { sellerId: "seller-a", lineTotalGhs: 10 },
  ];
  assert.equal(sellerOwnsAllLines(lines, "seller-a"), true);
  assert.equal(sellerOwnsAllLines(lines, "seller-b"), false);
  assert.equal(sellerOwnsAllLines([], "seller-a"), false);
});

test("groupLinesBySeller splits a mixed cart into per-store buckets", () => {
  const grouped = groupLinesBySeller([
    { sellerId: "seller-a", lineTotalGhs: 40, name: "Wax" },
    { sellerId: "seller-b", lineTotalGhs: 60, name: "Shea" },
    { sellerId: "seller-a", lineTotalGhs: 15, name: "Beads" },
  ]);
  assert.equal(grouped.size, 2);
  assert.deepEqual(
    grouped.get("seller-a")?.map((l) => l.name),
    ["Wax", "Beads"],
  );
  assert.equal(subtotalForLines(grouped.get("seller-a") ?? []), 55);
  assert.equal(subtotalForLines(grouped.get("seller-b") ?? []), 60);
});

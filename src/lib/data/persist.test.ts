import assert from "node:assert/strict";
import { promises as fs } from "fs";
import path from "path";
import { describe, it, after } from "node:test";
import { readJsonFile, writeJsonFile } from "./persist";

const DATA_DIR = path.join(process.cwd(), ".data");
const files: string[] = [];

function testFile(label: string) {
  const name = `_persist-test-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`;
  files.push(name);
  return name;
}

after(async () => {
  await Promise.all(
    files.map((name) => fs.unlink(path.join(DATA_DIR, name)).catch(() => undefined)),
  );
});

describe("persist JSON store", () => {
  it("creates a missing file from the fallback once", async () => {
    const name = testFile("missing");
    const first = await readJsonFile(name, { items: ["seed"] });
    assert.deepEqual(first, { items: ["seed"] });
    const onDisk = JSON.parse(await fs.readFile(path.join(DATA_DIR, name), "utf8"));
    assert.deepEqual(onDisk, { items: ["seed"] });
  });

  it("does not wipe a corrupt store when parse fails", async () => {
    const name = testFile("corrupt");
    const file = path.join(DATA_DIR, name);
    await fs.mkdir(DATA_DIR, { recursive: true });
    const corrupt = '{"products":[{"id":"keep-me"';
    await fs.writeFile(file, corrupt, "utf8");

    await assert.rejects(() => readJsonFile(name, { products: [] }), {
      name: "SyntaxError",
    });

    const leftover = await fs.readFile(file, "utf8");
    assert.equal(leftover, corrupt);
  });

  it("does not wipe an empty torn write", async () => {
    const name = testFile("empty");
    const file = path.join(DATA_DIR, name);
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(file, "", "utf8");

    await assert.rejects(() => readJsonFile(name, { products: [] }));

    const leftover = await fs.readFile(file, "utf8");
    assert.equal(leftover, "");
  });

  it("keeps complete JSON visible to concurrent readers", async () => {
    const name = testFile("atomic");
    await writeJsonFile(name, { n: 0, blob: "start" });

    const writers = Array.from({ length: 12 }, (_, i) =>
      writeJsonFile(name, { n: i, blob: "x".repeat(8000) }),
    );
    const readers: Promise<unknown>[] = [];
    for (let i = 0; i < 20; i++) {
      readers.push(readJsonFile(name, { n: -1, blob: "" }));
    }

    const [readResults] = await Promise.all([
      Promise.all(readers),
      Promise.all(writers),
    ]);

    for (const row of readResults) {
      const parsed = row as { n: number; blob: string };
      assert.equal(typeof parsed.n, "number");
      assert.ok(parsed.n >= 0);
      assert.ok(parsed.blob === "start" || parsed.blob.length === 8000);
    }

    const final = JSON.parse(
      await fs.readFile(path.join(DATA_DIR, name), "utf8"),
    ) as { n: number; blob: string };
    assert.equal(final.blob.length, 8000);
  });
});

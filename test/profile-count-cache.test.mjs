import test from "node:test";
import assert from "node:assert/strict";
import { createProfileCountCache, LocalStorageProfileCountCache, MemoryProfileCountCache } from "../src/storage/profile-count-cache.mjs";

test("memory profile cache expires stale records", async () => {
  let now = Date.parse("2026-08-11T00:00:00Z");
  const cache = new MemoryProfileCountCache({ ttlMs: 1000, now: () => now });
  await cache.set("u1", { followers: 10, following: 20 });
  assert.equal((await cache.get("u1")).followers, 10);
  now += 1001;
  assert.equal(await cache.get("u1"), null);
});

test("local storage profile cache survives a new cache instance", async () => {
  const data = new Map();
  const storage = {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); }
  };
  const now = () => Date.parse("2026-08-11T00:00:00Z");
  const first = new LocalStorageProfileCountCache({ storage, key: "test", now });
  await first.set("u1", { followers: 5, following: 15 });
  const second = new LocalStorageProfileCountCache({ storage, key: "test", now });
  assert.deepEqual(await second.get("u1"), {
    followers: 5,
    following: 15,
    fetchedAt: "2026-08-11T00:00:00.000Z"
  });
});

test("restricted storage and quota errors keep profiles available in memory", async () => {
  function blocked() { throw new Error("Storage disabled"); }
  for (const windowRef of [
    { get localStorage() { return blocked(); } },
    { localStorage: { getItem: blocked, setItem: blocked, removeItem: blocked } },
    { localStorage: { getItem: () => null, setItem: blocked, removeItem: blocked } }
  ]) {
    const cache = createProfileCountCache({ windowRef });
    await cache.set("u", { followers: 10, following: 30 });
    assert.equal(cache.persistent, false);
    assert.equal((await cache.get("u")).following, 30);
    await cache.clear();
    assert.equal(await cache.get("u"), null);
  }
});

test("profile reads do not rewrite storage or accept stale or corrupted cache entries", async () => {
  const now = Date.parse("2026-08-11T00:00:00Z");
  const record = { followers: 10, following: 30, fetchedAt: new Date(now).toISOString() };
  let writes = 0;
  const storage = {
    getItem: () => JSON.stringify({
      valid: record, wrong: { ...record, id: "other" }, blank: { ...record, followers: null },
      stale: { ...record, fetchedAt: new Date(now - 8 * 86400000).toISOString() },
      future: { ...record, fetchedAt: new Date(now + 1).toISOString() }
    }),
    setItem() { writes++; }
  };
  const cache = createProfileCountCache({ storage, now: () => now });
  assert.deepEqual(await cache.get("valid"), record);
  for (const id of ["wrong", "blank", "stale", "future"]) assert.equal(await cache.get(id), null);
  assert.equal(writes, 0);
});

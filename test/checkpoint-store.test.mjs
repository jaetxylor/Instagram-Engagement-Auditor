import test from "node:test";
import assert from "node:assert/strict";
import { createAuditRun, updateAuditProgress } from "../src/core/audit-schema.mjs";
import { createCheckpointStore, IndexedDbCheckpointStore, MemoryCheckpointStore } from "../src/storage/checkpoint-store.mjs";

test("memory checkpoint store saves and restores audit runs", async () => {
  const store = new MemoryCheckpointStore();
  const run = updateAuditProgress(createAuditRun({
    id: "run-1",
    source: { type: "browser", accountId: "123" }
  }), {
    phase: "engagement",
    completedItems: 4,
    totalItems: 10,
    percent: 40,
    message: "4 / 10 posts complete"
  });

  await store.save(run);
  const restored = await store.get("run-1");

  assert.deepEqual(restored, run);
  assert.notEqual(restored, run);
});

test("getLatest can filter by account and status", async () => {
  const store = new MemoryCheckpointStore();

  const first = createAuditRun({
    id: "first",
    source: { type: "browser", accountId: "123" },
    createdAt: "2026-08-11T00:00:00.000Z"
  });
  first.updatedAt = "2026-08-11T00:01:00.000Z";

  const second = updateAuditProgress(createAuditRun({
    id: "second",
    source: { type: "browser", accountId: "123" },
    createdAt: "2026-08-11T00:02:00.000Z"
  }), {
    phase: "engagement",
    completedItems: 8,
    totalItems: 20,
    percent: 40
  });
  second.updatedAt = "2026-08-11T00:03:00.000Z";

  await store.save(first);
  await store.save(second);

  const latest = await store.getLatest({
    accountId: "123",
    sourceType: "browser",
    statuses: ["running", "paused"]
  });

  assert.equal(latest.id, "second");
});

test("delete and clear remove checkpoints", async () => {
  const store = new MemoryCheckpointStore();
  await store.save(createAuditRun({ id: "a" }));
  await store.save(createAuditRun({ id: "b" }));

  assert.equal((await store.list()).length, 2);
  assert.equal(await store.delete("a"), true);
  assert.equal((await store.list()).length, 1);

  await store.clear();
  assert.equal((await store.list()).length, 0);
});

test("IndexedDB scans newest first and stops at the first match for this account, source and status", async () => {
  const store = new IndexedDbCheckpointStore({ indexedDB: {} });
  const rows = [
    { id: 5, source: { accountId: "other", type: "browser" }, status: "paused" },
    { id: 4, source: { accountId: "user", type: "browser" }, status: "complete" },
    { id: 3, source: { accountId: "user", type: "api" }, status: "paused" },
    { id: 2, source: { accountId: "user", type: "browser" }, status: "paused" },
    { id: 1, source: { accountId: "user", type: "browser" }, status: "paused" }
  ];
  let read = 0;
  store.open = async () => ({
    transaction(name, mode) {
      assert.equal(mode, "readonly");
      const tx = {
        objectStore() { return tx; },
        index(key) { assert.equal(key, "updatedAt"); return tx; },
        openCursor(query, direction) {
          assert.equal(query, null);
          assert.equal(direction, "prev");
          const request = {};
          const next = () => {
            let continued = false;
            request.result = read < rows.length ? {
              value: rows[read++],
              continue() { continued = true; queueMicrotask(next); }
            } : null;
            request.onsuccess();
            if (!continued) tx.oncomplete();
          };
          queueMicrotask(next);
          return request;
        }
      };
      return tx;
    }
  });
  const result = await store.getLatest({ accountId: "user", sourceType: "browser", statuses: ["paused"] });
  assert.equal(result.id, 2);
  assert.equal(read, 4);
  read = 0;
  assert.equal(await store.getLatest({ accountId: "missing" }), null);
  assert.equal(read, 5);
});

test("quota errors preserve the active checkpoint and validation errors still surface", async () => {
  const store = createCheckpointStore({
    indexedDB: { open() { throw new DOMException("Storage full", "QuotaExceededError"); } }
  });
  const audit = createAuditRun({ id: "memory" });
  await assert.rejects(store.save({}), /invalid audit/);
  assert.equal(store.persistenceWarning, null);
  await store.save(audit);
  assert.deepEqual(await store.get("memory"), audit);
  assert.match(store.persistenceWarning, /only in this tab/);
  await assert.rejects(store.clear(), /Storage full/);
});

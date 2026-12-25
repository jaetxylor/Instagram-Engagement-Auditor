import { deserializeAuditRun, serializeAuditRun, validateAuditRun } from "../core/audit-schema.mjs";

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function matchesCheckpoint({ accountId = null, sourceType = null, statuses = null } = {}) {
  const allowed = Array.isArray(statuses) ? new Set(statuses) : null;
  return run => (accountId == null || String(run.source?.accountId) === String(accountId)) &&
    (sourceType == null || run.source?.type === sourceType) &&
    (!allowed || allowed.has(run.status));
}

export class MemoryCheckpointStore {
  constructor() {
    this.runs = new Map();
  }

  async save(run) {
    const validation = validateAuditRun(run);
    if (!validation.valid) throw new TypeError(`Cannot save invalid audit run: ${validation.errors.join(" ")}`);
    const copy = deserializeAuditRun(serializeAuditRun(run));
    this.runs.set(copy.id, copy);
    return clone(copy);
  }

  async get(id) {
    return clone(this.runs.get(String(id)) ?? null);
  }

  async list({ limit = 20 } = {}) {
    return [...this.runs.values()]
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, Math.max(0, Number(limit) || 0))
      .map(clone);
  }

  async getLatest(options) {
    const matches = matchesCheckpoint(options);
    let latest = null;
    for (const run of this.runs.values()) {
      if (matches(run) && (!latest || run.updatedAt > latest.updatedAt)) latest = run;
    }
    return clone(latest);
  }

  async delete(id) {
    return this.runs.delete(String(id));
  }

  async clear() {
    this.runs.clear();
  }
}

function requestPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionPromise(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export class IndexedDbCheckpointStore {
  constructor({
    indexedDB = globalThis.indexedDB,
    databaseName = "instagram-engagement-auditor",
    storeName = "audit_runs",
    version = 1
  } = {}) {
    if (!indexedDB) throw new Error("IndexedDB is not available in this environment.");
    this.indexedDB = indexedDB;
    this.databaseName = databaseName;
    this.storeName = storeName;
    this.version = version;
    this.dbPromise = null;
  }

  async open() {
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise((resolve, reject) => {
      const request = this.indexedDB.open(this.databaseName, this.version);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          const store = db.createObjectStore(this.storeName, { keyPath: "id" });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
          store.createIndex("status", "status", { unique: false });
          store.createIndex("sourceAccountId", "source.accountId", { unique: false });
          store.createIndex("sourceType", "source.type", { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error ?? new Error("Could not open audit checkpoint database."));
      };
      request.onblocked = () => {
        this.dbPromise = null;
        reject(new Error("Audit checkpoint database upgrade is blocked by another open tab."));
      };
    });

    return this.dbPromise;
  }

  async save(run) {
    const validation = validateAuditRun(run);
    if (!validation.valid) throw new TypeError(`Cannot save invalid audit run: ${validation.errors.join(" ")}`);

    const db = await this.open();
    const tx = db.transaction(this.storeName, "readwrite");
    const done = transactionPromise(tx);
    tx.objectStore(this.storeName).put(clone(run));
    await done;
    return clone(run);
  }

  async get(id) {
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readonly");
    const done = transactionPromise(tx);
    const [result] = await Promise.all([requestPromise(tx.objectStore(this.storeName).get(String(id))), done]);
    return result ? clone(result) : null;
  }

  async list({ limit = 20 } = {}) {
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readonly");
    const done = transactionPromise(tx);
    const [rows] = await Promise.all([requestPromise(tx.objectStore(this.storeName).getAll()), done]);

    return rows
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, Math.max(0, Number(limit) || 0))
      .map(clone);
  }

  async getLatest(options) {
    const matches = matchesCheckpoint(options);
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readonly");
    // A single run can hold thousands of interactions. Read newest first and
    // stop immediately once we have the matching checkpoint for this account.
    const firstMatch = new Promise((resolve, reject) => {
      const request = tx.objectStore(this.storeName).index("updatedAt").openCursor(null, "prev");
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return resolve(null);
        if (matches(cursor.value)) return resolve(cursor.value);
        cursor.continue();
      };
      request.onerror = () => reject(request.error ?? new Error("Could not read the latest audit."));
    });
    const [result] = await Promise.all([firstMatch, transactionPromise(tx)]);
    return result;
  }

  async delete(id) {
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readwrite");
    const done = transactionPromise(tx);
    tx.objectStore(this.storeName).delete(String(id));
    await done;
    return true;
  }

  async clear() {
    const db = await this.open();
    const tx = db.transaction(this.storeName, "readwrite");
    const done = transactionPromise(tx);
    tx.objectStore(this.storeName).clear();
    await done;
  }

  async close() {
    const db = await this.open();
    db.close();
    this.dbPromise = null;
  }
}

const SESSION_WARNING = "Persistent storage is unavailable. New checkpoints last only in this tab. Export your results before closing or reloading.";

// Safari may expose indexedDB but deny opening it, or exhaust the quota
// during a long scan. Preserve the current checkpoint in this tab in either case.
class BrowserCheckpointStore {
  constructor(database) {
    this.database = database;
    this.memory = database ? null : new MemoryCheckpointStore();
  }

  get persistenceWarning() {
    return this.memory ? SESSION_WARNING : null;
  }

  async access(method, argument) {
    if (!this.memory) {
      try {
        return await this.database[method](argument);
      } catch (error) {
        // Validation failures should surface regardless of storage mode.
        if (error instanceof TypeError) throw error;
        this.memory = new MemoryCheckpointStore();
      }
    }
    return this.memory[method](argument);
  }

  save(run) { return this.access("save", run); }
  get(id) { return this.access("get", id); }
  list(options) { return this.access("list", options); }
  getLatest(options) { return this.access("getLatest", options); }

  // Never report a successful removal of persistent data if it failed.
  async delete(id) {
    const removed = await this.memory?.delete(id);
    return this.database ? this.database.delete(id) : removed;
  }

  async clear() {
    await this.memory?.clear();
    if (this.database) await this.database.clear();
  }

  async close() {
    if (this.database?.dbPromise) await this.database.close();
  }
}

export function createCheckpointStore(options = {}) {
  if (options.memory) return new MemoryCheckpointStore();
  let indexedDB = options.indexedDB;
  if (indexedDB === undefined) {
    try { indexedDB = globalThis.indexedDB; } catch { indexedDB = null; }
  }
  const database = indexedDB ? new IndexedDbCheckpointStore({ ...options, indexedDB }) : null;
  return new BrowserCheckpointStore(database);
}

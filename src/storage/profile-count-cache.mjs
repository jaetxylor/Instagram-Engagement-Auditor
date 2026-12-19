function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

export class MemoryProfileCountCache {
  constructor({ ttlMs = 7 * 24 * 60 * 60 * 1000, now = () => Date.now() } = {}) {
    this.persistent = false;
    this.ttlMs = Math.max(0, Number(ttlMs) || 0);
    this.now = now;
    this.records = new Map();
  }

  isFresh(record) {
    if (!Number.isSafeInteger(record?.followers) || record.followers < 0 ||
        !Number.isSafeInteger(record?.following) || record.following < 0) return false;
    if (!this.ttlMs) return true;
    const timestamp = Date.parse(record.fetchedAt ?? "");
    const age = this.now() - timestamp;
    return Number.isFinite(age) && age >= 0 && age <= this.ttlMs;
  }

  async get(id) {
    const key = String(id ?? "");
    const record = this.records.get(key) ?? null;
    if (!this.isFresh(record) || (record.id != null && String(record.id) !== key)) {
      if (record) this.records.delete(key);
      return null;
    }
    return clone(record);
  }

  async set(id, record) {
    const key = String(id ?? "");
    if (!key) return null;
    const next = {
      ...clone(record),
      fetchedAt: record?.fetchedAt ?? new Date(this.now()).toISOString()
    };
    this.records.set(key, next);
    return clone(next);
  }

  async delete(id) {
    return this.records.delete(String(id ?? ""));
  }

  async clear() {
    this.records.clear();
  }
}

export class LocalStorageProfileCountCache extends MemoryProfileCountCache {
  constructor({
    storage = globalThis.localStorage,
    key = "iga_v4_profile_counts",
    ttlMs = 7 * 24 * 60 * 60 * 1000,
    now = () => Date.now()
  } = {}) {
    super({ ttlMs, now });
    if (!storage) throw new Error("Local storage is unavailable in this environment.");
    this.storage = storage;
    this.persistent = true;
    this.key = key;
    this.loaded = false;
    this.dirty = false;
  }

  load() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const parsed = JSON.parse(this.storage.getItem(this.key) || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
      for (const [id, record] of Object.entries(parsed ?? {})) {
        if (id && (record?.id == null || String(record.id) === id) && this.isFresh(record)) {
          this.records.set(id, record);
        }
      }
    } catch (error) {
      this.records.clear();
      if (!(error instanceof SyntaxError)) this.persistent = false;
    }
  }

  flush() {
    if (!this.dirty) return;
    try {
      this.storage.setItem(this.key, JSON.stringify(Object.fromEntries(this.records)));
      this.persistent = true;
      this.dirty = false;
    } catch {
      this.persistent = false;
    }
  }

  async get(id) {
    this.load();
    return super.get(id);
  }

  async set(id, record, { defer = false } = {}) {
    this.load();
    const value = await super.set(id, record);
    this.dirty = true;
    if (!defer) this.flush();
    return value;
  }

  async delete(id) {
    this.load();
    const removed = await super.delete(id);
    this.dirty = true;
    this.flush();
    return removed;
  }

  async clear() {
    this.load();
    await super.clear();
    this.dirty = false;
    try {
      this.storage.removeItem(this.key);
      this.persistent = true;
    } catch {
      this.persistent = false;
    }
  }
}

export function createProfileCountCache(options = {}) {
  if (!options.memory) {
    try {
      const storage = options.storage ?? (options.windowRef ?? globalThis).localStorage;
      if (storage) return new LocalStorageProfileCountCache({ ...options, storage });
    } catch {
      // A restricted Safari tab may throw while reading the storage property itself.
    }
  }
  return new MemoryProfileCountCache(options);
}

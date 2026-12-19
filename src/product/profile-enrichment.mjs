import { countOrNull } from "../core/statistics.mjs";
import { calculateFollowRatio } from "../core/engagement.mjs";
import { patchAuditRun } from "../core/audit-schema.mjs";
import { isTerminalError, throwIfAborted } from "../runtime/request-client.mjs";

const COMPLETION_HANDLERS = new WeakMap();

function idOf(account) {
  const id = account?.id ?? account?.pk ?? account?.userId;
  return typeof id === "string" || Number.isSafeInteger(id) ? String(id).trim() : "";
}

function existingCounts(account) {
  const followers = countOrNull(account?.followerCount ?? account?.profileFollowers ?? account?.followers);
  const following = countOrNull(account?.followingCount ?? account?.profileFollowing ?? account?.following);
  return followers != null && following != null ? { followers, following } : null;
}

function normalizeCacheRecord(record) {
  const followers = countOrNull(record?.followers);
  const following = countOrNull(record?.following);
  if (followers == null || following == null) return null;
  return {
    followers,
    following,
    fetchedAt: record?.fetchedAt ?? null,
    source: record?.source ?? "cache"
  };
}

export function registerProfileEnrichmentCompletionHandler(connector, handler) {
  if (!connector || (typeof connector !== "object" && typeof connector !== "function")) {
    throw new TypeError("A connector object is required to register profile enrichment persistence.");
  }
  if (handler != null && typeof handler !== "function") {
    throw new TypeError("Profile enrichment completion handler must be a function.");
  }

  if (handler == null) {
    COMPLETION_HANDLERS.delete(connector);
    return () => {};
  }

  COMPLETION_HANDLERS.set(connector, handler);
  return () => {
    if (COMPLETION_HANDLERS.get(connector) === handler) COMPLETION_HANDLERS.delete(connector);
  };
}

async function notifyProfileEnrichmentComplete(connector, result) {
  const handler = COMPLETION_HANDLERS.get(connector);
  if (typeof handler !== "function") return null;
  return handler(result);
}

export function decorateProfileCounts(account, counts, { source = "unknown", fetchedAt = null } = {}) {
  const normalized = normalizeCacheRecord({ ...counts, source, fetchedAt });
  if (!normalized) return { ...account, profileCounts: null, followRatio: null };
  return {
    ...account,
    profileCounts: normalized,
    followRatio: calculateFollowRatio({
      followers: normalized.followers,
      following: normalized.following
    })
  };
}

export function applyProfileEnrichmentToRun(run, enrichmentResult) {
  const existing = new Map((run?.enrichments?.profileCounts ?? []).map(record => [String(record?.id ?? ""), record]).filter(([id]) => id));
  for (const result of enrichmentResult?.results ?? []) {
    const id = idOf(result);
    const counts = normalizeCacheRecord(result?.profileCounts);
    if (!id || !counts) continue;
    existing.set(id, {
      id,
      username: result?.username ?? "",
      followers: counts.followers,
      following: counts.following,
      fetchedAt: counts.fetchedAt ?? null,
      source: counts.source ?? "unknown"
    });
  }
  return patchAuditRun(run, {
    enrichments: {
      ...(run?.enrichments ?? {}),
      profileCounts: [...existing.values()]
    }
  });
}

export async function enrichProfileCounts({
  connector,
  accounts = [],
  cache = null,
  signal = null,
  onProgress = null,
  continueOnError = true
} = {}) {
  if (!connector?.supports?.("profile_counts") || typeof connector?.getProfileCounts !== "function") {
    throw new Error("The selected connector does not support profile follower/following counts.");
  }

  throwIfAborted(signal);
  connector.assertSession?.();
  const unique = new Map();
  for (const account of accounts ?? []) {
    const id = idOf(account);
    if (id && (!unique.has(id) || (!existingCounts(unique.get(id)) && existingCounts(account)))) {
      unique.set(id, account);
    }
  }

  const total = unique.size;
  let completed = 0;
  let failed = 0;
  let cached = 0;
  let embedded = 0;
  const results = [];
  const errors = [];

  async function enrich(account) {
    throwIfAborted(signal);
    const id = idOf(account);
    const username = account?.username ?? "";
    let counts = existingCounts(account);
    let source = counts ? "relationship_payload" : null;

    if (counts) embedded += 1;

    if (!counts && cache?.get) {
      counts = normalizeCacheRecord(await cache.get(id));
      throwIfAborted(signal);
      if (counts) {
        source = "cache";
        cached += 1;
      }
    }

    if (!counts) {
      try {
        counts = normalizeCacheRecord(await connector.getProfileCounts({ id, username, signal }));
        throwIfAborted(signal);
        if (!counts) throw new Error("Profile counts are unavailable.");
        source = "connector";
      } catch (error) {
        throwIfAborted(signal);
        if (isTerminalError(error) || !continueOnError) throw error;
        failed += 1;
        errors.push({ id, username, message: error?.message ?? String(error) });
      }
    }

    if (counts && source !== "cache" && cache?.set) {
      const saved = await cache.set(id, {
        id, followers: counts.followers, following: counts.following, source,
        fetchedAt: counts.fetchedAt ?? null
      }, { defer: true });
      throwIfAborted(signal);
      counts.fetchedAt = saved?.fetchedAt ?? counts.fetchedAt;
    }

    results.push(decorateProfileCounts(account, counts, {
      source: source ?? "unavailable",
      fetchedAt: counts?.fetchedAt ?? null
    }));

    completed += 1;
    onProgress?.({ completed, total, failed, cached, embedded, accountId: id, username });
  }

  try {
    for (const account of unique.values()) {
      await enrich(account);
      // Cached profiles can otherwise monopolize the UI thread until the whole scan ends.
      if (completed % 50 === 0 && completed < total) {
        await new Promise(resolve => setTimeout(resolve, 0));
        connector.assertSession?.();
      }
    }
  } finally {
    // One storage write for the batch, including any completed work on pause.
    await cache?.flush?.();
  }
  throwIfAborted(signal);
  connector.assertSession?.();

  const result = {
    results,
    summary: {
      total,
      completed,
      failed,
      cached,
      embedded,
      available: results.filter(result => result.followRatio).length,
      moreFollowingThanFollowers: results.filter(result => result.followRatio?.moreFollowingThanFollowers).length
    },
    errors
  };

  await notifyProfileEnrichmentComplete(connector, result);
  return result;
}

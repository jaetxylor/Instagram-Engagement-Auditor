import { countOrNull } from "../core/statistics.mjs";
import { calculateFollowRatio, classifyFollowerObservation, observationsByAccount } from "../core/engagement.mjs";

function idOf(value) {
  return String(value?.id ?? value?.pk ?? value?.userId ?? "");
}

function safeArray(value) {
  return Array.isArray(value) ? value : [];
}

function round(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function profileFields(user = {}) {
  return {
    profilePicture: user?.profilePicture ?? user?.profile_pic_url ?? user?.pic ?? "",
    followerCount: countOrNull(user?.followerCount ?? user?.profileFollowers ?? user?.followers),
    followingCount: countOrNull(user?.followingCount ?? user?.profileFollowing ?? user?.following)
  };
}

export function buildAuditOverview(run) {
  const followers = safeArray(run?.relationships?.followers);
  const following = safeArray(run?.relationships?.following);
  const classifications = safeArray(run?.classifications);
  const followerIds = new Set(followers.map(idOf).filter(Boolean));
  const followingIds = new Set(following.map(idOf).filter(Boolean));

  let mutuals = 0;
  let notFollowingBack = 0;
  let youDoNotFollow = 0;

  for (const id of followingIds) {
    if (followerIds.has(id)) mutuals += 1;
    else notFollowingBack += 1;
  }
  for (const id of followerIds) {
    if (!followingIds.has(id)) youDoNotFollow += 1;
  }

  const classificationCounts = {
    inactiveHighConfidence: 0,
    inactiveLikely: 0,
    inactiveUncertain: 0,
    lowObservedEngagement: 0,
    active: 0
  };

  for (const row of classifications) {
    if (row?.key === "inactive_high_confidence") classificationCounts.inactiveHighConfidence += 1;
    else if (row?.key === "inactive_likely") classificationCounts.inactiveLikely += 1;
    else if (row?.key === "inactive_uncertain") classificationCounts.inactiveUncertain += 1;
    else if (row?.key === "low_observed_engagement") classificationCounts.lowObservedEngagement += 1;
    else if (row?.key === "active") classificationCounts.active += 1;
  }

  const warnings = safeArray(run?.diagnostics?.warnings);
  const errors = safeArray(run?.diagnostics?.errors);
  const progress = run?.progress ?? {};
  const profileCounts = safeArray(run?.enrichments?.profileCounts)
    .map(record => calculateFollowRatio(record))
    .filter(Boolean);

  return {
    auditId: run?.id ?? null,
    status: run?.status ?? "unknown",
    account: {
      id: run?.source?.accountId ?? null,
      username: run?.source?.accountUsername ?? null
    },
    relationships: {
      followers: followerIds.size,
      following: followingIds.size,
      mutuals,
      notFollowingBack,
      youDoNotFollow
    },
    posts: safeArray(run?.posts).length,
    engagement: {
      profileEngagementRate: round(run?.metrics?.profileEngagementRate, 2),
      allPostsAverageEngagementRate: round(run?.metrics?.allPostsAverageEngagementRate, 2),
      averageLikesRecent: round(run?.metrics?.averageLikesRecent, 1),
      averageCommentsRecent: round(run?.metrics?.averageCommentsRecent, 1),
      outliersRemoved: Number(run?.metrics?.outliersRemoved ?? 0)
    },
    classifications: classificationCounts,
    enrichments: {
      profileCountsAvailable: profileCounts.length,
      moreFollowingThanFollowers: profileCounts.filter(record => record.moreFollowingThanFollowers).length
    },
    auditQuality: {
      identityCoveragePercent: round(run?.coverage?.overallPercent, 1),
      confidenceLevel: run?.coverage?.confidence?.level ?? "low",
      confidenceReasons: safeArray(run?.coverage?.confidence?.reasons),
      incompletePosts: Number(run?.coverage?.incompletePosts ?? 0),
      unknownPosts: Number(run?.coverage?.unknownPosts ?? 0),
      missingModalities: safeArray(run?.coverage?.missingModalities)
    },
    progress: {
      phase: progress.phase ?? null,
      completedItems: Number(progress.completedItems ?? 0),
      totalItems: countOrNull(progress.totalItems),
      percent: round(Number(progress.percent ?? 0), 0),
      message: progress.message ?? ""
    },
    diagnostics: {
      warnings: [...warnings],
      errors: [...errors],
      requestCount: Number(run?.diagnostics?.requestCount ?? 0),
      retries: Number(run?.diagnostics?.retries ?? 0)
    },
    canResume: ["running", "paused", "failed", "cancelled"].includes(run?.status) && Boolean(run?.source?.accountId)
  };
}

function classificationTone(key) {
  if (key === "active") return "positive";
  if (key === "low_observed_engagement") return "warning";
  if (key === "inactive_high_confidence") return "danger";
  if (key === "inactive_likely") return "warning";
  if (key === "inactive_uncertain") return "neutral";
  if (key === "not_following_back") return "danger";
  if (key === "follower_only") return "neutral";
  if (key === "other_engager") return "positive";
  return "neutral";
}

function indexed(items, getId = idOf) {
  const entries = new Map();
  for (const item of safeArray(items)) {
    const id = getId(item);
    if (id) entries.set(id, item);
  }
  return entries;
}

function withEnrichment(row, enrichment) {
  const ratio = calculateFollowRatio(enrichment ?? {});
  if (!ratio) return row;
  const { followers, following } = ratio;
  return {
    ...row,
    followerCount: followers,
    followingCount: following,
    profileCounts: {
      followers,
      following,
      fetchedAt: enrichment.fetchedAt ?? null,
      source: enrichment.source ?? "unknown"
    },
    followRatio: ratio
  };
}

export function buildAccountRows(run) {
  const followers = indexed(run?.relationships?.followers);
  const following = indexed(run?.relationships?.following);
  const classified = indexed(run?.classifications, row => idOf(row?.account));
  const enriched = indexed(run?.enrichments?.profileCounts);
  const events = observationsByAccount(run, id => !classified.has(id));
  const ids = new Set([...classified.keys(), ...following.keys(), ...followers.keys(), ...events.keys()]);
  ids.delete(String(run?.source?.accountId ?? ""));
  const rows = [];

  for (const id of ids) {
    const classification = classified.get(id);
    const follower = followers.get(id);
    const followed = following.get(id);
    const event = events.get(id);
    const followsYou = Boolean(follower || classification);
    const youFollow = Boolean(followed || classification?.relationship?.youFollow);
    const mutual = followsYou && youFollow;
    const [key, label] = classification ? [classification.key, classification.label]
      : mutual ? ["mutual", "Mutual"]
      : youFollow ? ["not_following_back", "Not following you back"]
      : followsYou ? ["follower_only", "You do not follow"]
      : ["other_engager", "Other engager"];

    // Keep both counts from the same snapshot. A missing count never gives
    // us a zero denominator for the ratio.
    const users = [followed, follower, classification?.account].filter(Boolean);
    const profiles = users.map(profileFields);
    const counts = profiles.find(p => p.followerCount != null && p.followingCount != null) ?? profiles[0];
    const embedded = { followers: counts?.followerCount, following: counts?.followingCount, source: "relationship" };
    const record = enriched.get(id);
    const observed = classification?.observed ?? (event
      ? classifyFollowerObservation({ ...event, totalPosts: safeArray(run?.posts).length }).observed
      : null);
    rows.push(withEnrichment({
      id,
      username: users.find(user => user.username)?.username || event?.username || "",
      fullName: users.map(user => user.fullName || user.full_name).find(Boolean) || "",
      profilePicture: profiles.find(p => p.profilePicture)?.profilePicture || "",
      followerCount: counts?.followerCount ?? null,
      followingCount: counts?.followingCount ?? null,
      relationship: { followsYou, youFollow, mutual },
      observed,
      confidence: classification?.confidence ?? (event ? run?.coverage?.confidence ?? null : null),
      key,
      label,
      tone: classificationTone(key),
      source: classification ? "follower_classification" : followsYou || youFollow ? "relationship" : "observation"
    }, record && calculateFollowRatio(record) ? record : embedded));
  }
  return rows;
}

export function filterAccountRows(rows, {
  query = "",
  keys = null,
  mutualOnly = false
} = {}) {
  const normalizedQuery = String(query).trim().replace(/^@/, "").toLowerCase();
  const allowed = Array.isArray(keys) && keys.length ? new Set(keys) : null;

  return safeArray(rows).filter(row => {
    if (allowed && !allowed.has(row.key)) {
      const followerOnly = row?.relationship?.followsYou && !row?.relationship?.youFollow;
      const otherEngager = !row?.relationship?.followsYou && row?.observed?.postsEngaged > 0;
      if (!(allowed.has("follower_only") && followerOnly) &&
          !(allowed.has("mutual") && row?.relationship?.mutual) &&
          !(allowed.has("other_engager") && otherEngager)) return false;
    }
    if (mutualOnly && !row?.relationship?.mutual) return false;
    if (!normalizedQuery) return true;
    return String(row?.username ?? "").toLowerCase().includes(normalizedQuery) ||
      String(row?.fullName ?? "").toLowerCase().includes(normalizedQuery);
  });
}

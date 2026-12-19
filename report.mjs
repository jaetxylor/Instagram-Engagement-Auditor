// Local report viewer. Keep only data the dashboard needs, never image URLs,
// HTML, API messages or the export's filtered (and potentially partial) view.
const labels = new Map([
  ["active", "Active"],
  ["low", "Low observed engagement"],
  ["uncertain", "Uncertain · no observed engagement"],
  ["inactiveLikely", "Likely inactive"],
  ["inactiveHigh", "High-confidence inactive"]
]);

function check(condition, message = "This audit is incomplete or has invalid data. Choose a full V3 or V4 JSON export.") {
  if (!condition) throw new Error(message);
}

function number(value, { integer = false, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value == null) return null;
  check(Number.isFinite(value) && value >= 0 && value <= max && (!integer || Number.isSafeInteger(value)));
  return value;
}

const count = value => number(value, { integer: true });
const percent = value => number(value, { max: 100 });

function date(value) {
  if (value == null || value === "") return null;
  check(typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value));
  const timestamp = Date.parse(value);
  check(Number.isFinite(timestamp));
  const iso = new Date(timestamp).toISOString();
  check(iso.slice(0, 10) === value.slice(0, 10));
  return iso;
}

function id(value, seen) {
  check(typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value));
  if (seen) {
    check(!seen.has(value), "This report contains duplicate IDs. Choose a fresh JSON export.");
    seen.add(value);
  }
  return value;
}

function scanSettings(settings) {
  if (settings == null) return null; // V3.0 did not export scan settings.
  const { likes, comments, postLimit, lowPct, lowPosts } = settings;
  check(typeof likes === "boolean" && typeof comments === "boolean" && (likes || comments));
  check(postLimit != null && lowPct != null && lowPosts != null);
  return { likes, comments, postLimit: count(postLimit), lowPct: percent(lowPct), lowPosts: count(lowPosts) };
}

// V4 saves the engine run, including raw observations and profile metadata.
// Project only the dashboard fields. Never use observations as a follower list.
const v4Statuses = new Map([
  ["active", "active"],
  ["low_observed_engagement", "low"],
  ["inactive_uncertain", "uncertain"],
  ["inactive_likely", "inactiveLikely"],
  ["inactive_high_confidence", "inactiveHigh"]
]);

function fromV4({ exportSchemaVersion, audit, meta }) {
  check(exportSchemaVersion === 1 && audit?.schemaVersion === 1, "Choose a supported V4 JSON export.");
  check(audit.status === "complete", "Choose a completed audit. A partial scan cannot be used for comparisons.");
  const { configuration, relationships, classifications, metrics, posts, coverage } = audit;
  check(configuration && typeof configuration === "object" && !Array.isArray(configuration));
  check(Array.isArray(relationships?.followers) && Array.isArray(relationships.following));
  check(Array.isArray(classifications) && classifications.length === relationships.followers.length);
  check(Array.isArray(posts) && Array.isArray(coverage?.diagnostics) && metrics && typeof metrics === "object" && !Array.isArray(metrics));
  const settings = {
    likes: configuration.likes ?? true, comments: configuration.comments ?? true,
    postLimit: configuration.postLimit ?? 0, lowPct: configuration.lowParticipationPercent ?? 10,
    lowPosts: configuration.lowEngagedPosts ?? 1
  };
  const roster = new Set(), following = new Set();
  for (const user of relationships.followers) id(user?.id, roster);
  for (const user of relationships.following) id(user?.id, following);
  let mutuals = 0;
  const followers = classifications.map(row => {
    const account = row?.account, observed = row?.observed;
    check(roster.delete(account?.id), "Follower IDs do not match the full roster. Choose a complete audit export.");
    const mutual = following.has(account.id);
    check(row.relationship?.mutual === mutual && observed?.totalPosts === posts.length);
    check(observed.postsEngaged != null && observed.postsEngaged <= posts.length);
    if (mutual) mutuals++;
    return {
      id: account.id, username: account.username, fullName: account.fullName, mutual,
      statusKey: v4Statuses.get(row.key), likes: settings.likes ? observed.likes : null,
      comments: settings.comments ? observed.comments : null, engagedPosts: observed.postsEngaged,
      participation: observed.participationPercent, score: observed.weightedScore, last: observed.last
    };
  });
  return {
    meta: { version: meta.version, exportedAt: meta.exportedAt, accountId: id(audit.source?.accountId), settings },
    runId: id(audit.id), completedAt: date(audit.completedAt), erFollowers: count(metrics.followerCount),
    relationships: { followers: followers.length, following: following.size, mutuals },
    followers,
    posts: posts.map(post => {
      const stamp = number(post?.timestamp ?? post?.takenAt ?? post?.taken_at, { integer: true, max: 253402300799999 });
      const time = stamp && stamp < 1e11 ? stamp * 1000 : stamp;
      return {
        pk: post?.id, code: post?.shortcode, date: time ? new Date(time).toISOString() : null,
        likesHidden: post?.likesHidden, likeCount: post?.likeCount, commentCount: post?.commentCount
      };
    }),
    profileMetrics: {
      profileER: metrics.profileEngagementRate, avgLikes: metrics.averageLikesRecent, avgComments: metrics.averageCommentsRecent
    },
    coverage: {
      overall: coverage.overallPercent, level: coverage.confidence?.level,
      diagnostics: coverage.diagnostics.map(entry => ({ post: { pk: entry?.postId }, combined: entry?.percent }))
    }
  };
}

/**
 * Parse a V3.0, V3.1 or V4 JSON export. Followers are the full roster,
 * posts are oldest first, dates are ISO strings, percentages use 0–100 units
 * (ER can exceed 100), and unavailable metrics stay null. Render names as text.
 */
export function parseReport(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("Could not read this JSON file. Choose an audit exported with Export JSON.");
  }
  const version = raw?.meta?.version;
  const v4 = typeof version === "string" && /^4\.\d+\.\d+(?:-[\w.-]+)?$/.test(version);
  check(raw?.meta?.tool === "Instagram Engagement Auditor" && typeof version === "string" && (v4 || /^3\.[01]\.\d+$/.test(version)),
    "Choose a V3.0, V3.1 or V4 Instagram Engagement Auditor JSON export.");
  if (v4) raw = fromV4(raw);
  const { meta, relationships, profileMetrics, coverage } = raw;
  const exportedAt = date(meta.exportedAt);
  check(exportedAt && Array.isArray(raw.followers) && Array.isArray(raw.posts) && (v4 || raw.posts.length));
  check(relationships?.followers === raw.followers.length, "The follower total does not match the report. Choose a complete JSON export.");
  check(["low", "medium", "high"].includes(coverage?.level));
  check(profileMetrics == null || (typeof profileMetrics === "object" && !Array.isArray(profileMetrics)));
  const followerIds = new Set();
  const followers = raw.followers.map(row => {
    check(labels.has(row?.statusKey) && typeof row.mutual === "boolean");
    check(typeof row.username === "string" && /^[A-Za-z0-9_.]{0,100}$/.test(row.username));
    check(row.fullName == null || typeof row.fullName === "string");
    return {
      id: id(row.id, followerIds), username: row.username, fullName: row.fullName ?? "", mutual: row.mutual,
      likes: count(row.likes), comments: count(row.comments), engagedPosts: count(row.engagedPosts),
      participation: percent(row.participation), score: v4 ? number(row.score) : count(row.score), last: date(row.last),
      statusKey: row.statusKey, status: labels.get(row.statusKey)
    };
  });
  const mutuals = count(relationships.mutuals), following = count(relationships.following);
  if (mutuals != null) {
    check(mutuals === followers.filter(row => row.mutual).length && (following == null || mutuals <= following));
  }

  const diagnostics = new Map(), postIds = new Set();
  if (coverage.diagnostics != null) {
    check(Array.isArray(coverage.diagnostics));
    for (const entry of coverage.diagnostics) {
      const key = id(entry?.post?.pk);
      check(!diagnostics.has(key));
      diagnostics.set(key, percent(entry.combined));
    }
  }
  const erFollowers = v4 ? raw.erFollowers : followers.length;
  const posts = raw.posts.map(row => {
    const pk = id(row?.pk, postIds);
    check(row.code == null || (typeof row.code === "string" && /^[A-Za-z0-9_-]{0,100}$/.test(row.code)));
    const likeCount = row.likesHidden ? null : count(row.likeCount), commentCount = count(row.commentCount);
    const er = erFollowers && likeCount != null && commentCount != null
      ? (likeCount + commentCount) / erFollowers * 100 : null;
    return { pk, code: row.code ?? "", date: date(row.date), likeCount, commentCount, er, coverage: diagnostics.get(pk) ?? null };
  }).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
  if (v4) for (const key of diagnostics.keys()) check(postIds.has(key));
  const unknownPosts = coverage.diagnostics == null
    ? count(coverage.unknownPosts) : posts.filter(post => post.coverage == null).length;
  check(unknownPosts == null || unknownPosts <= posts.length);

  return {
    version: meta.version, exportedAt, accountId: meta.accountId == null ? null : id(meta.accountId),
    ...(v4 ? { runId: raw.runId, completedAt: raw.completedAt, erFollowers } : {}),
    settings: scanSettings(meta.settings), followers, following, mutuals, posts,
    profileER: number(profileMetrics?.profileER), avgLikes: number(profileMetrics?.avgLikes),
    avgComments: number(profileMetrics?.avgComments), coverage: percent(coverage.overall),
    confidence: coverage.level, unknownPosts
  };
}

/**
 * Compare two parsed snapshots by ID, even if a username changed. Deltas are
 * current minus previous (percentage points for ER and coverage). Absent IDs
 * require the caller to explicitly confirm the snapshots belong together.
 */
export function compareReports(current, previous, { confirmSameAccount = false } = {}) {
  if (current.accountId && previous.accountId) {
    check(current.accountId === previous.accountId, "These audits belong to different accounts. Choose an earlier report for the same account.");
  }
  check(!current.runId || current.runId !== previous.runId, "These files are exports of the same audit. Choose a different scan.");
  check((previous.completedAt ?? previous.exportedAt) < (current.completedAt ?? current.exportedAt),
    "Choose an audit from before the current report.");
  if ((!current.accountId || !previous.accountId) && confirmSameAccount !== true) {
    const error = new Error("An older export lacks an account ID. Confirm both reports belong to the same account to compare them.");
    error.code = "CONFIRM_ACCOUNT";
    throw error;
  }
  const before = new Set(previous.followers.map(row => row.id));
  const after = new Set(current.followers.map(row => row.id));
  const added = current.followers.filter(row => !before.has(row.id));
  const removed = previous.followers.filter(row => !after.has(row.id));
  const delta = { followers: after.size - before.size };
  for (const key of ["following", "mutuals", "profileER", "avgLikes", "avgComments", "coverage"]) {
    delta[key] = current[key] == null || previous[key] == null ? null : current[key] - previous[key];
  }
  return { added, removed, retained: after.size - added.length, delta };
}

/** Two fictional snapshots in the same format as parseReport's result. */
export function demoReports() {
  return { current: sample(true), previous: sample(false) };
}

function sample(current) {
  const exportedAt = current ? "2026-12-16T09:00:00.000Z" : "2026-10-17T09:00:00.000Z";
  const totals = current
    ? [34, 39, 29, 49, 37, 44, 47, 56, 45, 63, 51, 59, 68, 60, 72, 65, 84, 76]
    : [32, 35, 36, 46, 32, 34, 44, 39, 41, 50, 39, 43, 42, 47, 46, 54, 45, 51];
  const names = ["Nora", "Jules", "Kai", "Elio", "Rae", "Zara", "Drew", "Mira", "Ash", "Max", "Sora", "Luca", "Lea"];
  const surnames = ["Lin", "Cruz", "Wong", "Roy", "Tan", "Kim", "Ng", "Reed", "Singh", "Chen", "Silva"];
  const followers = Array.from({ length: current ? 1248 : 1179 }, (_, i) => {
    const n = i + (current ? 22 : 1);
    const first = names[n % names.length], last = surnames[n % surnames.length];
    return {
      id: String(n), username: `${first}.${last}_${n}`.toLowerCase(), fullName: `${first} ${last}`,
      mutual: n % 7 < 2, likes: 0, comments: 0, engagedPosts: 0, last: null
    };
  });
  let missing = 0;
  const posts = totals.map((total, i) => {
    const date = new Date(Date.parse(exportedAt) - (totals.length - i) * 3 * 86400000).toISOString();
    const commentCount = (current ? 3 : 2) + i * 5 % 7, likeCount = total - commentCount;
    const gap = (current ? 1 : 3) + i % 3;
    missing += gap;
    // A subset of followers contributes most of the observed interactions.
    for (let j = 0; j < Math.floor(total * .83); j++) {
      const slot = (i * i * 13 + j * 17 + 9) % 521;
      const row = followers[slot * 37 % followers.length];
      if (j < commentCount - 1) row.comments++;
      else row.likes++;
      row.engagedPosts++;
      row.last = date;
    }
    return {
      pk: `${current ? "new" : "old"}-${i + 1}`, code: "", date, likeCount, commentCount,
      er: total / followers.length * 100, coverage: (1 - gap / likeCount / 2) * 100
    };
  });
  const coverage = (1 - missing / totals.reduce((sum, n) => sum + n, 0)) * 100;
  const confidence = coverage >= 95 ? "high" : "medium";
  for (const row of followers) {
    row.participation = row.engagedPosts / posts.length * 100;
    row.score = row.likes + row.comments * 3;
    row.statusKey = row.engagedPosts === 0 ? (confidence === "high" ? "inactiveHigh" : "inactiveLikely")
      : row.participation < 10 ? "low" : "active";
    row.status = labels.get(row.statusKey);
  }
  // Both sample windows have 12 usable posts and no IQR outliers.
  const recent = posts.slice(-12).sort((a, b) => a.er - b.er);
  const average = key => recent.reduce((sum, p) => sum + p[key], 0) / recent.length;
  return {
    version: "3.1.0", accountId: "demo", exportedAt,
    settings: { likes: true, comments: true, postLimit: 0, lowPct: 10, lowPosts: 1 },
    followers, following: current ? 516 : 509, mutuals: followers.filter(row => row.mutual).length, posts,
    profileER: (recent[5].er + recent[6].er) / 2, avgLikes: average("likeCount"), avgComments: average("commentCount"),
    coverage, confidence, unknownPosts: 0
  };
}

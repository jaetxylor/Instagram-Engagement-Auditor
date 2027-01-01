import { filterAccountRows } from "../product/view-model.mjs";

// Relationship groups overlap the engagement classifications.
export const FILTERS = [
  ["all", "All accounts", () => true],
  ["followers", "Followers", r => r.relationship.followsYou],
  ["inactive", "Inactive", r => ["inactive_high_confidence", "inactive_likely"].includes(r.key)],
  ["high", "High-confidence inactive", r => r.key === "inactive_high_confidence"],
  ["likely", "Likely inactive", r => r.key === "inactive_likely"],
  ["uncertain", "Uncertain", r => r.key === "inactive_uncertain"],
  ["low", "Low engagement", r => r.key === "low_observed_engagement"],
  ["active", "Active", r => r.key === "active"],
  ["nonfollowers", "Not following back", r => r.relationship.youFollow && !r.relationship.followsYou],
  ["followerOnly", "You don’t follow", r => r.relationship.followsYou && !r.relationship.youFollow],
  ["otherEngagers", "Other engagers", r => !r.relationship.followsYou && r.observed?.postsEngaged > 0],
  ["ratioHigher", "Following > followers", r => r.relationship.youFollow && r.followRatio?.moreFollowingThanFollowers]
];

const STATUS_ORDER = [
  "inactive_high_confidence", "inactive_likely", "inactive_uncertain", "low_observed_engagement",
  "not_following_back", "active", "follower_only", "other_engager"
];

export const SORTS = [
  ["status", "Classification", r => STATUS_ORDER.indexOf(r.key)],
  ["username", "Username", r => r.username.toLowerCase()],
  ["mutual", "Mutuals", r => Number(r.relationship.mutual), true],
  ["participation", "Participation", r => r.observed?.participationPercent],
  ["likes", "Likes", r => r.observed?.likes, true],
  ["comments", "Comments", r => r.observed?.comments, true],
  ["engagedPosts", "Posts engaged", r => r.observed?.postsEngaged, true],
  ["score", "Weighted score", r => r.observed?.weightedScore, true],
  ["last", "Last observed", r => r.observed?.last, true],
  ["profileFollowers", "Followers", r => r.followerCount, true],
  ["profileFollowing", "Following", r => r.followingCount, true],
  ["ratio", "Follow ratio", r => r.followRatio?.followingToFollowers, true],
  ["deltaFollowing", "Following − followers", r => r.followRatio?.followingMinusFollowers, true],
  ["confidence", "Confidence", r => r.confidence?.percent, true]
];

export function selectAccounts(rows, { activeFilter, query, mutualOnly, sort, descending }) {
  const [, , matches] = FILTERS.find(([id]) => id === activeFilter) ?? FILTERS[0];
  const [, , value] = SORTS.find(([id]) => id === sort) ?? SORTS[0];
  const filtered = filterAccountRows(rows, { query, mutualOnly }).filter(matches);
  return filtered.sort((a, b) => {
    const left = value(a), right = value(b);
    // Missing counts stay at the bottom, even for descending sorts.
    if (left == null || right == null) return Number(left == null) - Number(right == null);
    if (left === right) return 0;
    return (left < right ? -1 : 1) * (descending ? -1 : 1);
  });
}

export const RATIO_SCOPES = [
  ["current", "Current filtered results"],
  ["inactive", "Inactive, uncertain or low"],
  ...FILTERS.filter(([id]) => ["high", "likely", "uncertain", "low", "nonfollowers"].includes(id)),
  ["allFollowing", "Everyone I follow"]
];

export function ratioCandidates(rows, filtered, scope) {
  const matches = FILTERS.find(([id]) => id === scope)?.[2];
  const candidates = scope === "current" ? filtered : rows;
  return candidates.filter(row => {
    if (!row.relationship.youFollow) return false;
    if (scope === "current" || scope === "allFollowing") return true;
    if (scope === "inactive") return row.key.startsWith("inactive_") || row.key === "low_observed_engagement";
    return matches?.(row);
  });
}

export function customSettings({ postLimit, lowParticipationPercent, lowEngagedPosts, likes, comments, refreshPostCounts }) {
  if (!likes && !comments) throw new Error("Choose likes, comments or both.");
  if (!Number.isInteger(postLimit) || postLimit < 0 || postLimit > 500) {
    throw new Error("Enter a whole number from 0 to 500 for the post limit.");
  }
  if (!Number.isFinite(lowParticipationPercent) || lowParticipationPercent < 0 || lowParticipationPercent > 100) {
    throw new Error("Enter a low participation threshold between 0 and 100%.");
  }
  if (!Number.isSafeInteger(lowEngagedPosts) || lowEngagedPosts < 0) {
    throw new Error("Enter zero or a positive whole number for the engaged post threshold.");
  }
  return { postLimit, lowParticipationPercent, lowEngagedPosts, likes, comments, refreshPostCounts };
}

import { average, clamp, countOrNull, iqrFilter, median } from "./statistics.mjs";

export function calculatePostEngagementRate({ likes, comments, followers }) {
  const likeCount = countOrNull(likes);
  const commentCount = countOrNull(comments);
  const followerCount = countOrNull(followers);

  if (likeCount == null || commentCount == null || !followerCount) return null;

  return ((likeCount + commentCount) / followerCount) * 100;
}

export function calculateProfileEngagementMetrics(posts, followerCount, {
  recentPostLimit = 12,
  outlierMultiplier = 1.5
} = {}) {
  const followers = countOrNull(followerCount);
  const normalized = Array.from(posts ?? [])
    .map(post => ({
      id: String(post?.id ?? post?.pk ?? ""),
      timestamp: postTimestamp(post),
      likes: post?.likesHidden ? null : countOrNull(post?.likeCount ?? post?.likes),
      comments: countOrNull(post?.commentCount ?? post?.comments)
    }))
    .filter(post => post.likes != null && post.comments != null)
    .sort((a, b) => b.timestamp - a.timestamp);

  if (!followers || !normalized.length) {
    return {
      followerCount: followers,
      usablePosts: normalized.length,
      recentPosts: 0,
      profileEngagementRate: null,
      allPostsAverageEngagementRate: null,
      averageLikesRecent: null,
      averageCommentsRecent: null,
      outliersRemoved: 0,
      perPostRecent: []
    };
  }

  const recent = normalized.slice(0, Math.max(1, recentPostLimit));
  const perPostRecent = recent.map(post => ({
    ...post,
    engagementRate: calculatePostEngagementRate({
      likes: post.likes,
      comments: post.comments,
      followers
    })
  }));

  const recentRates = perPostRecent.map(post => post.engagementRate).filter(Number.isFinite);
  const filtered = iqrFilter(recentRates, outlierMultiplier);
  const totalInteractions = normalized.reduce((sum, post) => sum + post.likes + post.comments, 0);

  return {
    followerCount: followers,
    usablePosts: normalized.length,
    recentPosts: recent.length,
    profileEngagementRate: median(filtered.kept),
    allPostsAverageEngagementRate: (totalInteractions / (followers * normalized.length)) * 100,
    averageLikesRecent: average(recent.map(post => post.likes)),
    averageCommentsRecent: average(recent.map(post => post.comments)),
    outliersRemoved: filtered.removed.length,
    outlierDetails: filtered,
    perPostRecent
  };
}

function postTimestamp(post) {
  return countOrNull(post?.timestamp ?? post?.takenAt ?? post?.taken_at) ?? 0;
}

// A comment timestamp records a different event. Last activity here means the
// publication date of the newest post the account interacted with.
function postDate(post) {
  const timestamp = postTimestamp(post);
  if (!timestamp) return null;
  const date = new Date(timestamp < 1e11 ? timestamp * 1000 : timestamp);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function observationsByAccount(run, include = () => true) {
  const owner = String(run?.source?.accountId ?? "");
  const dates = new Map((run?.posts ?? []).map(post => [String(post.id ?? post.pk), postDate(post)]));
  const accounts = new Map();

  function observe(event, isComment) {
    const id = String(event?.userId ?? "");
    const post = String(event?.postId ?? "");
    if (!id || !post || id === owner || !include(id)) return;
    let stat = accounts.get(id);
    if (!stat) {
      stat = { username: "", liked: new Set(), commented: new Set(), comments: 0, last: null };
      accounts.set(id, stat);
    }
    if (!stat.username && event.username) stat.username = event.username;
    if (isComment) {
      stat.comments++;
      stat.commented.add(post);
    } else {
      stat.liked.add(post);
    }
    const date = dates.get(post);
    if (date && (!stat.last || date > stat.last)) stat.last = date;
  }

  for (const like of run?.observations?.likes ?? []) observe(like, false);
  for (const comment of run?.observations?.comments ?? []) observe(comment, true);
  for (const [id, stat] of accounts) {
    accounts.set(id, {
      username: stat.username,
      likes: stat.liked.size,
      comments: stat.comments,
      extraComments: stat.comments - stat.commented.size,
      engagedPosts: new Set([...stat.liked, ...stat.commented]).size,
      last: stat.last
    });
  }
  return accounts;
}

export function classifyFollowerObservation({
  likes = 0,
  comments = 0,
  engagedPosts = 0,
  totalPosts = 0,
  lowParticipationPercent = 10,
  lowEngagedPosts = 1,
  confidence = { level: "low", percent: null, reasons: [] },
  extraComments = 0,
  last = null
} = {}) {
  const observedLikes = countOrNull(likes) ?? 0;
  const observedComments = countOrNull(comments) ?? 0;
  const observedEngagedPosts = countOrNull(engagedPosts) ?? 0;
  const scannedPosts = countOrNull(totalPosts) ?? 0;
  const participationPercent = scannedPosts > 0
    ? clamp((observedEngagedPosts / scannedPosts) * 100, 0, 100)
    : 0;
  const noObservedEngagement = observedLikes === 0 && observedComments === 0;
  const lowObservedEngagement = !noObservedEngagement && (
    participationPercent < lowParticipationPercent ||
    observedEngagedPosts <= lowEngagedPosts
  );

  let key;
  let label;

  if (noObservedEngagement && confidence?.level === "high") {
    key = "inactive_high_confidence";
    label = "High-confidence inactive";
  } else if (noObservedEngagement && confidence?.level === "medium") {
    key = "inactive_likely";
    label = "Likely inactive";
  } else if (noObservedEngagement) {
    key = "inactive_uncertain";
    label = "Uncertain · no observed engagement";
  } else if (lowObservedEngagement) {
    key = "low_observed_engagement";
    label = "Low observed engagement";
  } else {
    key = "active";
    label = "Active";
  }

  const commentedPosts = Math.max(0, observedComments - (countOrNull(extraComments) ?? 0));
  const weightedScore = observedLikes + commentedPosts * 3;

  return {
    key,
    label,
    observed: {
      likes: observedLikes,
      comments: observedComments,
      likedPosts: observedLikes,
      commentedPosts,
      last,
      postsEngaged: observedEngagedPosts,
      totalPosts: scannedPosts,
      participationPercent,
      weightedScore
    },
    confidence: {
      level: confidence?.level ?? "low",
      percent: Number.isFinite(confidence?.percent) ? confidence.percent : null,
      reasons: Array.isArray(confidence?.reasons) ? [...confidence.reasons] : []
    }
  };
}

export function calculateFollowRatio({ followers, following }) {
  const followerCount = countOrNull(followers);
  const followingCount = countOrNull(following);

  if (followerCount == null || followingCount == null) return null;

  return {
    followers: followerCount,
    following: followingCount,
    followingToFollowers: followerCount > 0 ? followingCount / followerCount : followingCount > 0 ? Infinity : 0,
    followersToFollowing: followingCount > 0 ? followerCount / followingCount : followerCount > 0 ? Infinity : 0,
    followingMinusFollowers: followingCount - followerCount,
    moreFollowingThanFollowers: followingCount > followerCount
  };
}

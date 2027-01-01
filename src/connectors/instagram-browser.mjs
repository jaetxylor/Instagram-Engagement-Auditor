import { countOrNull } from "../core/statistics.mjs";
import { makeCoverageUnit } from "../core/coverage.mjs";
import { defineConnector } from "./contract.mjs";
import { AdaptiveRequestClient, isTerminalError, throwIfAborted } from "../runtime/request-client.mjs";

const DEFAULT_APP_ID = "936619743392459";

function identifier(value) {
  if (typeof value === "string") return value.trim();
  return Number.isSafeInteger(value) && value >= 0 ? String(value) : "";
}

function idOf(value) {
  return identifier(value?.id) || identifier(value?.pk) || identifier(value?.pk_id) || identifier(value?.user_id);
}

function readCookie(documentRef, name) {
  try {
    const cookie = String(documentRef?.cookie ?? "")
      .split(/;\s*/)
      .find(part => part.startsWith(`${name}=`));
    return cookie ? decodeURIComponent(cookie.slice(name.length + 1)) : null;
  } catch {
    return null;
  }
}

function normalizeUser(raw) {
  return {
    id: idOf(raw),
    username: String(raw?.username ?? ""),
    fullName: String(raw?.full_name ?? ""),
    isPrivate: Boolean(raw?.is_private),
    isVerified: Boolean(raw?.is_verified),
    profilePicture: raw?.profile_pic_url ?? raw?.profile_pic_url_hd ?? "",
    followerCount: countOrNull(raw?.follower_count ?? raw?.followers_count ?? raw?.edge_followed_by?.count),
    followingCount: countOrNull(raw?.following_count ?? raw?.follows_count ?? raw?.edge_follow?.count)
  };
}

function normalizePost(raw, previous = {}) {
  const likesHidden = Boolean(raw?.like_and_view_counts_disabled ?? previous.likesHidden);
  const timestamp = countOrNull(raw?.taken_at) ?? previous.timestamp ?? previous.takenAt ?? 0;
  return {
    ...previous,
    id: previous.id ?? (identifier(raw?.id) || identifier(raw?.pk)),
    shortcode: raw?.code ?? previous.shortcode ?? "",
    timestamp,
    takenAt: timestamp,
    likeCount: likesHidden ? null : countOrNull(raw?.like_count === undefined ? previous.likeCount : raw.like_count),
    commentCount: countOrNull(raw?.comment_count === undefined ? previous.commentCount : raw.comment_count),
    likesHidden,
    commentsDisabled: Boolean(raw?.comments_disabled ?? previous.commentsDisabled),
    coverage: previous.coverage ?? {}
  };
}

function normalizeComment(raw, { parentCommentId = null, isReply = false } = {}) {
  const user = normalizeUser(raw?.user);
  const id = identifier(raw?.id) || identifier(raw?.pk) || `${user.id}:${raw?.created_at ?? ""}:${raw?.text ?? ""}`;
  return {
    id,
    user,
    text: raw?.text ?? "",
    createdAt: raw?.created_at ?? null,
    parentCommentId,
    isReply
  };
}

function parseProfileCounts(data, expectedId = null) {
  for (const raw of [data?.user, data?.data?.user, data?.data, data].filter(Boolean)) {
    const user = normalizeUser(raw);
    if (expectedId && user.id && user.id !== String(expectedId)) continue;
    if (Number.isFinite(user.followerCount) && Number.isFinite(user.followingCount)) {
      return { followers: user.followerCount, following: user.followingCount };
    }
  }
  return null;
}

class SessionError extends Error {
  constructor(message) {
    super(message);
    this.name = "SessionError";
    this.terminal = true;
  }
}

function inspectSessionResponse(data, status = 200) {
  const reason = [data?.message, data?.error_type, data?.error_title].join(" ");
  if (status === 429 || /rate[ _-]?limit|please wait a few minutes|feedback_required/i.test(reason)) {
    throw new SessionError("Instagram limited requests. The scan stopped. Try again later.");
  }
  if (status === 401 || status === 403 || data?.challenge || data?.checkpoint_url ||
      /login_required|challenge_required|checkpoint_required/i.test(reason) ||
      (status >= 200 && status < 300 && /^\s*</.test(typeof data === "string" ? data : data?.raw))) {
    throw new SessionError("Instagram requires attention. Check your session before restarting the audit.");
  }
}

export function createInstagramBrowserConnector({
  client = null,
  documentRef = globalThis.document,
  appId = DEFAULT_APP_ID,
  refreshPostCounts = true,
  requestClientOptions = {}
} = {}) {
  const warnings = [];
  const requestClient = client ?? new AdaptiveRequestClient(requestClientOptions);
  let sessionId = null;
  let initialDiagnostics = {};

  // Keep request pacing across audits without carrying old warnings into a new report.
  function beginAudit() {
    warnings.length = 0;
    initialDiagnostics = requestClient.getDiagnostics?.() ?? {};
  }

  function assertSession(accountId = null) {
    const location = documentRef?.location;
    if (location && (location.protocol !== "https:" || !/(^|\.)instagram\.com$/i.test(location.hostname))) {
      throw new SessionError("Open instagram.com in Safari to run an audit.");
    }
    const current = readCookie(documentRef, "ds_user_id");
    if (!current?.trim()) {
      throw new SessionError("No Instagram session user id was found. Log in to instagram.com and refresh the page.");
    }
    if ((sessionId && current !== sessionId) || (accountId != null && current !== String(accountId))) {
      throw new SessionError("The signed-in account changed. Refresh the page and start a new audit.");
    }
    sessionId = current;
    return sessionId;
  }

  async function getAccountContext({ signal } = {}) {
    throwIfAborted(signal);
    return { id: assertSession(), username: null, followerCount: null };
  }

  async function request(path, { signal, retries } = {}) {
    throwIfAborted(signal);
    assertSession();
    const headers = {
      accept: "*/*",
      "x-ig-app-id": appId,
      "x-requested-with": "XMLHttpRequest"
    };
    const csrf = readCookie(documentRef, "csrftoken");
    if (csrf) headers["x-csrftoken"] = csrf;
    let data;
    try {
      data = await requestClient.requestJson(path, {
        method: "GET",
        credentials: "same-origin",
        mode: "same-origin",
        headers,
        signal,
        retries,
        beforeAttempt: assertSession,
        inspectResponse: inspectSessionResponse
      });
    } catch (error) {
      throwIfAborted(signal);
      assertSession();
      inspectSessionResponse(error?.body, error?.status);
      if (error?.status) throw new Error(`Instagram rejected the request (HTTP ${error.status}).`);
      throw error;
    }
    throwIfAborted(signal);
    assertSession();
    // Injected request clients may not implement the per-attempt hooks.
    inspectSessionResponse(data);
    if (!data || typeof data !== "object" || Array.isArray(data) || data.raw != null) {
      throw new Error("Invalid response from Instagram.");
    }
    if (data.status === "fail") throw new Error("Instagram rejected the request.");
    return data;
  }

  // The user-selected post limit may stop iteration before another page is needed.
  async function* pages(path, params, field, label, limit, signal) {
    const cursors = new Set();
    const query = new URLSearchParams(params);
    for (let page = 1; page <= limit; page += 1) {
      const data = await request(`${path}?${query}`, { signal });
      const batch = data[field];
      if (!Array.isArray(batch)) throw new Error(`Invalid ${label} response. Expected a list of ${field}.`);
      yield { batch, page };

      if (field === "items" && data.more_available === false) return;
      const min = field === "comments" && (data.next_min_id || data.next_min_id_v2);
      const cursor = min || data.next_max_id || data.next_max_id_v2;
      const next = identifier(cursor);
      if (cursor && !next) throw new Error(`Invalid ${label} page cursor.`);
      if (!next && !data.more_available && !data.has_more && !data.has_more_comments) return;
      if (!next || !batch.length || cursors.has(next)) {
        throw new Error(`Incomplete ${label} list. Instagram did not provide a new page.`);
      }
      cursors.add(next);
      query.delete(min ? "max_id" : "min_id");
      query.set(min ? "min_id" : "max_id", next);
    }
    throw new Error(`Incomplete ${label} list. Reached the page limit.`);
  }

  async function listRelationship(kind, { account, signal, onProgress } = {}) {
    throwIfAborted(signal);
    const id = assertSession(account?.id);
    const output = new Map();
    const path = `/api/v1/friendships/${encodeURIComponent(id)}/${kind}/`;
    const params = { count: "50", search_surface: "follow_list_page" };
    for await (const { batch, page } of pages(path, params, "users", kind, 5000, signal)) {
      for (const raw of batch) {
        const user = normalizeUser(raw);
        if (!user.id) throw new Error(`Incomplete ${kind} list. An account ID was missing.`);
        output.set(user.id, user);
      }
      onProgress?.({ type: "relationship_page", relationship: kind, loaded: output.size, page });
      throwIfAborted(signal);
    }
    return [...output.values()];
  }

  async function listPosts({ account, limit = 0, signal, onProgress } = {}) {
    throwIfAborted(signal);
    const id = assertSession(account?.id);
    const output = new Map();
    const numericLimit = Math.max(0, Math.floor(Number(limit) || 0));
    const path = `/api/v1/feed/user/${encodeURIComponent(id)}/`;
    for await (const { batch, page } of pages(path, { count: "12" }, "items", "posts", 5000, signal)) {
      for (const raw of batch) {
        const post = normalizePost(raw);
        if (!post.id) throw new Error("Incomplete post list. A post ID was missing.");
        if (!output.has(post.id)) output.set(post.id, post);
        if (numericLimit && output.size >= numericLimit) break;
      }
      onProgress?.({ type: "post_page", loaded: output.size, page });
      throwIfAborted(signal);
      if (numericLimit && output.size >= numericLimit) break;
    }
    return [...output.values()];
  }

  async function refreshCounts(post, signal) {
    try {
      const data = await request(`/api/v1/media/${encodeURIComponent(post.id)}/info/`, { signal, retries: 0 });
      const item = Array.isArray(data.items) ? data.items[0] : null;
      if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Missing post information.");
      const mediaId = id => identifier(id).replace(/^(\d+)_\d+$/, "$1");
      const ids = [mediaId(item.id), mediaId(item.pk)].filter(Boolean);
      if (ids.length && !ids.includes(mediaId(post.id))) throw new Error("Post ID did not match.");
      return normalizePost(item, post);
    } catch (error) {
      if (isTerminalError(error)) throw error;
      warnings.push(`Could not refresh displayed counts for ${post.shortcode || post.id}: ${error.message}`);
      return post;
    }
  }

  async function collectInteractions(post, modality, signal) {
    const likes = modality === "likes";
    const expected = likes ? post.likeCount : post.commentCount;
    let known = Number.isFinite(expected) && (likes ? !post.likesHidden : !post.commentsDisabled);
    const output = new Map();
    const path = `/api/v1/media/${encodeURIComponent(post.id)}/${likes ? "likers" : "comments"}/`;
    const params = likes ? { count: "200" } : { can_support_threading: "true", permalink_enabled: "false" };

    function record(comment) {
      if (comment.user.id && !output.has(comment.id)) output.set(comment.id, comment);
    }

    if (expected === 0) {
      known = true;
    } else if (likes || !post.commentsDisabled || expected != null) {
      try {
        for await (const { batch } of pages(path, params, likes ? "users" : "comments", modality, 1000, signal)) {
          for (const raw of batch) {
            if (likes) {
              const user = normalizeUser(raw);
              if (user.id) output.set(user.id, user);
            } else {
              const root = normalizeComment(raw);
              record(root);
              if (Array.isArray(raw?.preview_child_comments)) {
                for (const child of raw.preview_child_comments) {
                  record(normalizeComment(child, { parentCommentId: root.id, isReply: true }));
                }
              }
            }
          }
        }
      } catch (error) {
        if (isTerminalError(error)) throw error;
        // Earlier pages remain positive evidence. A partial list cannot certify an absence.
        known = false;
        warnings.push(`Could not finish ${modality} for ${post.shortcode || post.id}: ${error.message}`);
      }
    }

    const records = [...output.values()];
    const unit = makeCoverageUnit({ expected, returned: records.length, known, modality });
    if (likes) {
      unit.basis = "liker_identities";
    } else {
      unit.basis = "comment_objects_including_preview_replies";
      unit.repliesReturned = records.filter(comment => comment.isReply).length;
      unit.rootCommentsReturned = records.length - unit.repliesReturned;
      unit.uniqueCommentersReturned = new Set(records.map(comment => comment.user.id)).size;
    }
    return { records, unit };
  }

  async function collectPostEngagement({
    account, post, includeLikes = true, includeComments = true, signal, refreshPostCounts: refresh = refreshPostCounts
  } = {}) {
    throwIfAborted(signal);
    assertSession(account?.id);
    const refreshedPost = refresh && (includeLikes || includeComments) ? await refreshCounts(post, signal) : post;
    const result = { post: refreshedPost, likes: [], comments: [], coverage: {} };
    for (const [modality, enabled] of [["likes", includeLikes], ["comments", includeComments]]) {
      if (!enabled) continue;
      const { records, unit } = await collectInteractions(refreshedPost, modality, signal);
      throwIfAborted(signal);
      result[modality] = records;
      result.coverage[modality] = unit;
    }
    return result;
  }

  async function getProfileCounts({ id, username, signal } = {}) {
    const paths = [];
    if (id) paths.push(`/api/v1/users/${encodeURIComponent(id)}/info/`);
    if (username) paths.push(`/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`);
    let lastError = null;
    for (const path of paths) {
      try {
        const data = await request(path, { signal, retries: 1 });
        const counts = parseProfileCounts(data, id);
        if (counts) return counts;
      } catch (error) {
        if (isTerminalError(error)) throw error;
        lastError = error;
      }
    }
    throw lastError ?? new Error("Profile follower/following counts are unavailable.");
  }

  async function getDiagnostics() {
    const requestDiagnostics = { ...requestClient.getDiagnostics?.() };
    for (const key of ["requestCount", "retries"]) {
      if (Number.isFinite(initialDiagnostics[key])) requestDiagnostics[key] -= initialDiagnostics[key];
    }
    return { ...requestDiagnostics, warnings: [...warnings], errors: [] };
  }

  return defineConnector({
    id: "instagram-browser",
    version: "4.0.0",
    sourceType: "browser",
    capabilities: [
      "account",
      "followers",
      "following",
      "posts",
      "like_identities",
      "comment_identities",
      "profile_counts"
    ],
    methods: {
      beginAudit,
      assertSession,
      getAccountContext,
      listFollowers: options => listRelationship("followers", options),
      listFollowing: options => listRelationship("following", options),
      listPosts,
      collectPostEngagement,
      getProfileCounts,
      getDiagnostics
    }
  });
}

export const __test = Object.freeze({
  normalizeUser,
  normalizePost,
  normalizeComment,
  parseProfileCounts,
  readCookie
});

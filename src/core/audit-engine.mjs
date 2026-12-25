import {
  addAuditError,
  addAuditWarning,
  createAuditRun,
  normalizeAuditSettings,
  patchAuditRun,
  updateAuditProgress,
  validateAuditRun
} from "./audit-schema.mjs";
import { countOrNull } from "./statistics.mjs";
import { makeCoverageUnit, summarizeAuditCoverage } from "./coverage.mjs";
import { calculateProfileEngagementMetrics, classifyFollowerObservation, observationsByAccount } from "./engagement.mjs";
import { assertConnector, requireCapability } from "../connectors/contract.mjs";

const PHASE_ORDER = Object.freeze([
  "followers",
  "following",
  "posts",
  "engagement",
  "scoring",
  "complete"
]);

function phaseIndex(phase) {
  return PHASE_ORDER.indexOf(phase);
}

function phaseAlreadyCompleted(run, phase) {
  const current = phaseIndex(run?.progress?.phase);
  const target = phaseIndex(phase);
  return current > target || run?.progress?.phase === "complete";
}

function userId(user) {
  return String(user?.id ?? user?.pk ?? user?.userId ?? "");
}

function postId(post) {
  return String(post?.id ?? post?.pk ?? "");
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function abortError(signal) {
  if (signal?.reason instanceof Error) return signal.reason;
  if (typeof DOMException === "function") return new DOMException("Aborted", "AbortError");
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw abortError(signal);
}

function uniqueList(items, keyFn, name) {
  if (!Array.isArray(items) || items.some(item => !keyFn(item))) {
    throw new TypeError(`Connector returned an invalid ${name} list.`);
  }
  return uniqueBy(items, keyFn);
}

function uniqueBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (key) map.set(key, item);
  }
  return [...map.values()];
}

function likeObservationKey(observation) {
  return `${observation?.postId ?? ""}:${observation?.userId ?? ""}`;
}

function commentObservationKey(observation) {
  const key = observation.id || JSON.stringify([
    observation.userId, observation.createdAt, observation.parentCommentId, observation.text
  ]);
  return `${observation.postId}:${key}`;
}

function normalizeLikeObservations(post, likes) {
  const id = postId(post);
  return Array.from(likes ?? []).map(user => ({
    postId: id,
    userId: userId(user),
    username: user?.username ?? ""
  })).filter(observation => observation.postId && observation.userId);
}

function normalizeCommentObservations(post, comments) {
  const id = postId(post);
  return Array.from(comments ?? []).map(comment => {
    // A bare comment id is not the author's id.
    const user = comment?.user ?? { id: comment?.userId ?? comment?.user_id };
    return {
      id: String(comment?.id ?? comment?.pk ?? ""),
      postId: id,
      userId: userId(user),
      username: user?.username ?? comment?.username ?? "",
      createdAt: comment?.createdAt ?? comment?.created_at ?? null,
      text: comment?.text ?? "",
      parentCommentId: comment?.parentCommentId ?? comment?.parent_comment_id ?? null,
      isReply: Boolean(comment?.isReply ?? comment?.parentCommentId ?? comment?.parent_comment_id)
    };
  }).filter(observation => observation.postId && observation.userId);
}

function replacePost(posts, replacement) {
  const id = postId(replacement);
  return Array.from(posts ?? []).map(post => postId(post) === id ? replacement : post);
}

function buildClassifications(run) {
  const followers = run.relationships.followers;
  const followerIds = new Set(followers.map(userId));
  const followingIds = new Set(run.relationships.following.map(userId));
  const stats = observationsByAccount(run, id => followerIds.has(id));
  const { lowParticipationPercent, lowEngagedPosts } = run.configuration;
  return followers.map(follower => {
    const id = userId(follower);
    const youFollow = followingIds.has(id);
    return {
      account: {
        id,
        username: follower.username || stats.get(id)?.username || "",
        fullName: follower.fullName ?? follower.full_name ?? ""
      },
      relationship: { followsYou: true, youFollow, mutual: youFollow },
      ...classifyFollowerObservation({
        ...stats.get(id),
        totalPosts: run.posts.length,
        lowParticipationPercent,
        lowEngagedPosts,
        confidence: run.coverage?.confidence
      })
    };
  });
}

export function reclassifyAuditRun(run, {
  lowParticipationPercent = run.configuration.lowParticipationPercent,
  lowEngagedPosts = run.configuration.lowEngagedPosts
} = {}) {
  if (run.status !== "complete") throw new Error("Finish the audit before adjusting thresholds.");
  const configuration = normalizeAuditSettings({ ...run.configuration, lowParticipationPercent, lowEngagedPosts });
  return patchAuditRun(run, {
    configuration,
    classifications: buildClassifications({ ...run, configuration })
  });
}

export function createAuditEngine({ connector, checkpointStore = null } = {}) {
  assertConnector(connector);

  async function save(run) {
    if (!checkpointStore?.save) return run;
    await checkpointStore.save(run);
    const warning = checkpointStore.persistenceWarning;
    if (warning && !run.diagnostics.warnings.includes(warning)) {
      run = addAuditWarning(run, warning);
      await checkpointStore.save(run);
    }
    return run;
  }

  async function emit(run, onProgress, signal) {
    run = await save(run);
    if (typeof onProgress === "function") onProgress(clone(run.progress), clone(run));
    if (run.status !== "complete") throwIfAborted(signal);
    return run;
  }

  function collectorProgress(run, onProgress) {
    return detail => {
      if (typeof onProgress !== "function") return;
      onProgress({ ...clone(run.progress), collector: clone(detail) }, clone(run));
    };
  }

  async function runAudit({
    configuration = {},
    resumeRun = null,
    signal = null,
    onProgress = null
  } = {}) {
    requireCapability(connector, "account");

    if (resumeRun) {
      const validation = validateAuditRun(resumeRun);
      if (!validation.valid) throw new TypeError(`Cannot resume invalid audit run: ${validation.errors.join(" ")}`);
      if (resumeRun.status === "complete" || resumeRun.progress.phase === "complete") {
        throw new Error("This audit is already complete.");
      }
      if (resumeRun.source.type !== connector.sourceType) {
        throw new Error("Saved audit belongs to a different source.");
      }
      const ids = new Set(resumeRun.posts.map(postId));
      if (ids.has("") || ids.size !== resumeRun.posts.length ||
          resumeRun.progress.completedItemIds.some(id => !ids.has(String(id)))) {
        throw new Error("Saved audit contains inconsistent post IDs.");
      }
    }

    // Verify the session before touching a saved checkpoint. Failed account
    // checks must leave the original audit available to its owner.
    throwIfAborted(signal);
    const account = await connector.getAccountContext({ signal });
    throwIfAborted(signal);
    if (!account?.id) throw new Error("Connector did not return an account id.");
    if (resumeRun && String(resumeRun.source.accountId) !== String(account.id)) {
      throw new Error("Saved audit belongs to a different account and cannot be resumed in this session.");
    }

    // A resumed run must use exactly the channels and limits already scanned.
    if (!resumeRun) connector.beginAudit?.();
    const settings = normalizeAuditSettings(resumeRun ? resumeRun.configuration : configuration);
    const source = {
      type: connector.sourceType,
      accountId: String(account.id),
      accountUsername: account.username ?? resumeRun?.source.accountUsername ?? null,
      connectorVersion: connector.version
    };
    let run = resumeRun
      ? patchAuditRun(clone(resumeRun), { source, configuration: settings, status: "running" })
      : createAuditRun({ source, configuration: settings });

    try {
      if (!phaseAlreadyCompleted(run, "followers")) {
        if (connector.supports("followers")) {
          run = updateAuditProgress(run, { phase: "followers", percent: 2, message: "Loading followers" });
          run = await emit(run, onProgress, signal);
          const followers = await connector.listFollowers({
            account,
            signal,
            onProgress: collectorProgress(run, onProgress)
          });
          run = patchAuditRun(run, {
            relationships: { ...run.relationships, followers: uniqueList(followers, userId, "followers") }
          });
        } else {
          run = addAuditWarning(run, "This connector does not provide follower identities.");
        }
        run = updateAuditProgress(run, { phase: "following", percent: 20, message: "Followers complete" });
        run = await emit(run, onProgress, signal);
      }

      if (!phaseAlreadyCompleted(run, "following")) {
        if (connector.supports("following")) {
          const following = await connector.listFollowing({
            account,
            signal,
            onProgress: collectorProgress(run, onProgress)
          });
          run = patchAuditRun(run, {
            relationships: { ...run.relationships, following: uniqueList(following, userId, "following") }
          });
        } else {
          run = addAuditWarning(run, "This connector does not provide following identities.");
        }
        run = updateAuditProgress(run, { phase: "posts", percent: 30, message: "Relationships complete" });
        run = await emit(run, onProgress, signal);
      }

      if (!phaseAlreadyCompleted(run, "posts")) {
        requireCapability(connector, "posts");
        const posts = await connector.listPosts({
          account,
          limit: settings.postLimit,
          signal,
          onProgress: collectorProgress(run, onProgress)
        });
        run = patchAuditRun(run, { posts: uniqueList(posts, postId, "posts") });
        run = updateAuditProgress(run, {
          phase: "engagement",
          completedItems: 0,
          completedItemIds: [],
          totalItems: run.posts.length,
          percent: 35,
          message: `${run.posts.length} posts ready`
        });
        run = await emit(run, onProgress, signal);
      }

      const { likes: includeLikes, comments: includeComments } = settings;
      const collectLikes = Boolean(includeLikes && connector.supports("like_identities"));
      const collectComments = Boolean(includeComments && connector.supports("comment_identities"));

      if (!phaseAlreadyCompleted(run, "engagement")) {
        const wantsIdentityEngagement = collectLikes || collectComments;

        if (wantsIdentityEngagement) {
          if (typeof connector.collectPostEngagement !== "function") {
            throw new Error(`Connector ${connector.id} advertises engagement identities but does not implement collectPostEngagement().`);
          }

          const completedIds = new Set((run.progress?.completedItemIds ?? []).map(String));
          const total = run.posts.length;
          if (resumeRun) {
            // Only checkpointed posts are authoritative. Drop any partially
            // collected events for a post that must be replayed.
            const completed = event => completedIds.has(String(event.postId));
            run = patchAuditRun(run, {
              observations: {
                likes: uniqueBy(run.observations.likes.filter(completed), likeObservationKey),
                comments: uniqueBy(run.observations.comments.filter(completed), commentObservationKey)
              }
            });
          }

          for (let index = 0; index < run.posts.length; index += 1) {
            const currentPost = run.posts[index];
            const id = postId(currentPost);
            if (!id || completedIds.has(id)) continue;
            throwIfAborted(signal);

            const engagement = await connector.collectPostEngagement({
              account,
              post: clone(currentPost),
              includeLikes: collectLikes,
              includeComments: collectComments,
              refreshPostCounts: settings.refreshPostCounts,
              signal,
              onProgress: collectorProgress(run, onProgress)
            });

            throwIfAborted(signal);
            if (postId(engagement?.post) && postId(engagement.post) !== id) {
              throw new Error("Engagement response belongs to a different post.");
            }
            const likes = collectLikes
              ? uniqueBy(normalizeLikeObservations(currentPost, engagement?.likes), likeObservationKey) : [];
            const comments = collectComments
              ? uniqueBy(normalizeCommentObservations(currentPost, engagement?.comments), commentObservationKey) : [];
            const updatedPost = {
              ...currentPost,
              ...(engagement?.post ?? {}),
              id,
              coverage: { ...engagement?.coverage }
            };
            // A missing channel, failed page or authorless payload cannot
            // contribute evidence for an inactivity classification.
            for (const [channel, enabled, events] of [["likes", collectLikes, likes], ["comments", collectComments, comments]]) {
              if (!enabled) continue;
              const unit = updatedPost.coverage[channel];
              if (!unit || !Array.isArray(engagement?.[channel]) || events.length !== engagement[channel].length) {
                updatedPost.coverage[channel] = makeCoverageUnit({
                  modality: channel, expected: unit?.expected, returned: events.length, known: false
                });
              }
            }

            run = patchAuditRun(run, {
              posts: replacePost(run.posts, updatedPost),
              observations: {
                likes: run.observations.likes.concat(likes),
                comments: run.observations.comments.concat(comments)
              }
            });

            completedIds.add(id);
            const completedItems = completedIds.size;
            const localPercent = total ? completedItems / total : 1;
            run = updateAuditProgress(run, {
              phase: "engagement",
              completedItems,
              completedItemIds: [...completedIds],
              totalItems: total,
              percent: 35 + localPercent * 60,
              message: `Scanned ${completedItems} / ${total} posts`
            });
            run = await emit(run, onProgress, signal);
            // Zero-count posts can finish without a network or storage wait.
            if (completedItems % 20 === 0) await new Promise(resolve => setTimeout(resolve, 0));
            throwIfAborted(signal);
          }
        } else {
          run = addAuditWarning(run, "No like or comment identities were scanned. Inactivity is uncertain.");
        }

        run = updateAuditProgress(run, {
          phase: "scoring",
          completedItems: run.posts.length,
          completedItemIds: run.posts.map(postId).filter(Boolean),
          totalItems: run.posts.length,
          percent: 96,
          message: "Calculating audit metrics"
        });
        run = await emit(run, onProgress, signal);
      }

      const requestedModalities = [];
      if (includeLikes) requestedModalities.push("likes");
      if (includeComments) requestedModalities.push("comments");
      const enabledModalities = [];
      if (collectLikes) enabledModalities.push("likes");
      if (collectComments) enabledModalities.push("comments");
      const missingModalities = requestedModalities.filter(modality => !enabledModalities.includes(modality));

      let coverage = enabledModalities.length
        ? summarizeAuditCoverage(run.posts, { enabledModalities })
        : {
            overallPercent: null,
            confidence: {
              level: "low",
              percent: null,
              reasons: ["This connector did not provide identity-level coverage data."]
            },
            diagnostics: []
          };

      if (missingModalities.length) {
        coverage = {
          ...coverage,
          missingModalities,
          confidence: {
            level: "low",
            percent: Number.isFinite(coverage.overallPercent) ? coverage.overallPercent : null,
            reasons: [
              ...(coverage.confidence?.reasons ?? []),
              `Requested identity modality unavailable from this connector: ${missingModalities.join(", ")}.`
            ]
          }
        };
      }

      const followerCount = countOrNull(account.followerCount)
        ?? (connector.supports("followers") ? run.relationships.followers.length : null);
      const metrics = calculateProfileEngagementMetrics(run.posts, followerCount);

      run = patchAuditRun(run, {
        coverage,
        metrics,
        classifications: connector.supports("followers") ? buildClassifications({ ...run, coverage }) : []
      });

      if (typeof connector.getDiagnostics === "function") {
        const diagnostics = await connector.getDiagnostics();
        run = patchAuditRun(run, {
          diagnostics: {
            ...run.diagnostics,
            ...clone(diagnostics),
            warnings: [
              ...(run.diagnostics?.warnings ?? []),
              ...(diagnostics?.warnings ?? [])
            ],
            errors: [
              ...(run.diagnostics?.errors ?? []),
              ...(diagnostics?.errors ?? [])
            ]
          }
        });
      }

      connector.assertSession?.(run.source.accountId);
      throwIfAborted(signal);
      run = updateAuditProgress(run, {
        phase: "complete",
        completedItems: run.posts.length,
        completedItemIds: run.posts.map(postId).filter(Boolean),
        totalItems: run.posts.length,
        percent: 100,
        message: "Audit complete"
      });
      run = await emit(run, onProgress, signal);
      return run;
    } catch (error) {
      if (signal?.aborted || error?.name === "AbortError") {
        const reason = signal?.reason?.message ?? signal?.reason;
        run = patchAuditRun(run, { status: /^paused?$/i.test(reason) ? "paused" : "cancelled" });
      } else {
        run = addAuditError(run, error?.message ?? String(error));
      }
      await save(run);
      throw error;
    }
  }

  return Object.freeze({ runAudit });
}

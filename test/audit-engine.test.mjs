import test from "node:test";
import assert from "node:assert/strict";
import { createAuditEngine } from "../src/core/audit-engine.mjs";
import { createAuditRun, patchAuditRun, updateAuditProgress } from "../src/core/audit-schema.mjs";
import { makeCoverageUnit } from "../src/core/coverage.mjs";
import { defineConnector } from "../src/connectors/contract.mjs";
import { MemoryCheckpointStore } from "../src/storage/checkpoint-store.mjs";

function makeConnector(calls = {}) {
  const users = {
    one: { id: "u1", username: "one", fullName: "One" },
    two: { id: "u2", username: "two", fullName: "Two" },
    other: { id: "u3", username: "other", fullName: "Other" }
  };

  const posts = [
    { id: "p1", timestamp: 2, likeCount: 2, commentCount: 1, coverage: {} },
    { id: "p2", timestamp: 1, likeCount: 1, commentCount: 0, coverage: {} }
  ];

  return defineConnector({
    id: "mock-browser",
    version: "4.0.0-test",
    sourceType: "browser",
    capabilities: [
      "account",
      "followers",
      "following",
      "posts",
      "like_identities",
      "comment_identities"
    ],
    methods: {
      async getAccountContext() {
        calls.account = (calls.account ?? 0) + 1;
        return { id: "acct", username: "owner", followerCount: 2 };
      },
      async listFollowers() {
        calls.followers = (calls.followers ?? 0) + 1;
        return [users.one, users.two];
      },
      async listFollowing() {
        calls.following = (calls.following ?? 0) + 1;
        return [users.one];
      },
      async listPosts() {
        calls.posts = (calls.posts ?? 0) + 1;
        return posts;
      },
      async collectPostEngagement({ post }) {
        calls.engagement = [...(calls.engagement ?? []), post.id];
        if (post.id === "p1") {
          return {
            likes: [users.one, users.other],
            comments: [{ id: "c1", user: users.one, text: "hello" }],
            coverage: {
              likes: makeCoverageUnit({ expected: 2, returned: 2, modality: "likes" }),
              comments: makeCoverageUnit({ expected: 1, returned: 1, modality: "comments" })
            }
          };
        }

        return {
          likes: [users.one],
          comments: [],
          coverage: {
            likes: makeCoverageUnit({ expected: 1, returned: 1, modality: "likes" }),
            comments: makeCoverageUnit({ expected: 0, returned: 0, modality: "comments" })
          }
        };
      }
    }
  });
}

test("audit engine produces a complete, checkpointed, source-agnostic audit", async () => {
  const calls = {};
  const connector = makeConnector(calls);
  const store = new MemoryCheckpointStore();
  const engine = createAuditEngine({ connector, checkpointStore: store });
  const progressEvents = [];

  const run = await engine.runAudit({
    configuration: {
      likes: true,
      comments: true,
      lowParticipationPercent: 10,
      lowEngagedPosts: 1
    },
    onProgress(progress) {
      progressEvents.push(progress);
    }
  });

  assert.equal(run.status, "complete");
  assert.equal(run.progress.percent, 100);
  assert.equal(run.relationships.followers.length, 2);
  assert.equal(run.relationships.following.length, 1);
  assert.equal(run.posts.length, 2);
  assert.equal(run.observations.likes.length, 3);
  assert.equal(run.observations.comments.length, 1);
  assert.equal(run.coverage.confidence.level, "high");
  assert.equal(run.metrics.followerCount, 2);

  const one = run.classifications.find(row => row.account.id === "u1");
  const two = run.classifications.find(row => row.account.id === "u2");
  assert.equal(one.key, "active");
  assert.equal(one.relationship.mutual, true);
  assert.equal(two.key, "inactive_high_confidence");
  assert.equal(two.relationship.mutual, false);

  assert.deepEqual(calls.engagement, ["p1", "p2"]);
  assert.ok(progressEvents.some(event => event.phase === "engagement" && event.completedItems === 1));

  const stored = await store.get(run.id);
  assert.equal(stored.status, "complete");
});

test("audit engine resumes from completed post ids instead of rescanning completed posts", async () => {
  const calls = {};
  const connector = makeConnector(calls);
  const store = new MemoryCheckpointStore();
  const engine = createAuditEngine({ connector, checkpointStore: store });

  let partial = createAuditRun({
    id: "resume-run",
    source: {
      type: "browser",
      accountId: "acct",
      accountUsername: "owner",
      connectorVersion: "4.0.0-test"
    },
    configuration: { likes: true, comments: true }
  });

  partial = patchAuditRun(partial, {
    relationships: {
      followers: [
        { id: "u1", username: "one", fullName: "One" },
        { id: "u2", username: "two", fullName: "Two" }
      ],
      following: [{ id: "u1", username: "one", fullName: "One" }]
    },
    posts: [
      {
        id: "p1",
        timestamp: 2,
        likeCount: 2,
        commentCount: 1,
        coverage: {
          likes: makeCoverageUnit({ expected: 2, returned: 2, modality: "likes" }),
          comments: makeCoverageUnit({ expected: 1, returned: 1, modality: "comments" })
        }
      },
      { id: "p2", timestamp: 1, likeCount: 1, commentCount: 0, coverage: {} }
    ],
    observations: {
      likes: [
        { postId: "p1", userId: "u1", username: "one" },
        { postId: "p1", userId: "u3", username: "other" }
      ],
      comments: [
        { id: "c1", postId: "p1", userId: "u1", username: "one", text: "hello", isReply: false }
      ]
    }
  });

  partial = updateAuditProgress(partial, {
    phase: "engagement",
    completedItems: 1,
    completedItemIds: ["p1"],
    totalItems: 2,
    percent: 65,
    message: "Scanned 1 / 2 posts"
  });

  const run = await engine.runAudit({ resumeRun: partial });

  assert.equal(run.status, "complete");
  assert.deepEqual(calls.engagement, ["p2"]);
  assert.equal(calls.followers ?? 0, 0);
  assert.equal(calls.following ?? 0, 0);
  assert.equal(calls.posts ?? 0, 0);
  assert.deepEqual(new Set(run.progress.completedItemIds), new Set(["p1", "p2"]));
  assert.equal(run.observations.likes.length, 3);
});

test("pausing and replaying respects the checkpoint's settings and excludes uncommitted observations", async () => {
  const calls = {};
  const base = makeConnector(calls);
  const options = [];
  const connector = {
    ...base,
    async getAccountContext() { return { id: "acct", followerCount: null }; },
    async collectPostEngagement(input) {
      options.push([input.includeLikes, input.includeComments, input.refreshPostCounts]);
      return base.collectPostEngagement(input);
    }
  };
  const store = new MemoryCheckpointStore();
  const engine = createAuditEngine({ connector, checkpointStore: store });
  const controller = new AbortController();
  await assert.rejects(engine.runAudit({
    signal: controller.signal,
    configuration: { likes: true, comments: false, refreshPostCounts: false, lowEngagedPosts: 0 },
    onProgress(progress) {
      if (progress.phase === "engagement" && progress.completedItems === 1) {
        controller.abort(new DOMException("Paused", "AbortError"));
      }
    }
  }), { name: "AbortError" });
  const saved = await store.getLatest();
  assert.equal(saved.status, "paused");
  assert.deepEqual(saved.progress.completedItemIds, ["p1"]);
  saved.observations.likes.push({ postId: "p2", userId: "u2" });
  const resumed = await engine.runAudit({
    resumeRun: saved,
    configuration: { comments: true, refreshPostCounts: true, lowEngagedPosts: 5 }
  });
  assert.equal(resumed.id, saved.id);
  assert.equal(resumed.status, "complete");
  assert.equal(resumed.metrics.followerCount, 2);
  assert.equal(resumed.configuration.lowEngagedPosts, 0);
  assert.deepEqual(calls.engagement, ["p1", "p2"]);
  assert.deepEqual(options, [[true, false, false], [true, false, false]]);
  assert.equal(resumed.observations.comments.length, 0);
  assert.equal(resumed.classifications[1].key, "inactive_uncertain");
  assert.equal(resumed.classifications[1].observed.likes, 0);
  assert.equal(resumed.coverage.confidence.level, "low");
});

test("aborting during the last request leaves a resumable checkpoint and never completes", async () => {
  const base = makeConnector();
  const controller = new AbortController();
  const connector = {
    ...base,
    async collectPostEngagement(input) {
      const result = await base.collectPostEngagement(input);
      if (input.post.id === "p2") controller.abort();
      return result;
    }
  };
  const store = new MemoryCheckpointStore();
  const engine = createAuditEngine({ connector, checkpointStore: store });
  await assert.rejects(engine.runAudit({ signal: controller.signal }), { name: "AbortError" });
  const saved = await store.getLatest();
  assert.equal(saved.status, "cancelled");
  assert.deepEqual(saved.progress.completedItemIds, ["p1"]);
  assert.equal(saved.completedAt, null);
  assert.deepEqual(saved.diagnostics.errors, []);
});

test("account and source errors cannot overwrite or relabel a saved audit", async () => {
  const store = new MemoryCheckpointStore();
  const saved = await store.save(createAuditRun({ source: { accountId: "other", type: "browser" } }));
  const connector = makeConnector();
  const engine = createAuditEngine({ connector, checkpointStore: store });
  await assert.rejects(engine.runAudit({ resumeRun: saved }), /different account/);
  await assert.rejects(engine.runAudit({
    resumeRun: { ...saved, source: { type: "other", accountId: "acct" } }
  }), /different source/);
  const offline = createAuditEngine({
    connector: { ...connector, async getAccountContext() { throw new Error("Log in"); } }, checkpointStore: store
  });
  await assert.rejects(offline.runAudit({ resumeRun: saved }), /Log in/);
  assert.deepEqual(await store.get(saved.id), saved);
});

test("partial and malformed replies keep positive evidence without inventing people or full coverage", async () => {
  const base = makeConnector();
  const connector = {
    ...base,
    async listFollowers() { return [{ id: "u1" }, { id: "u2" }, { id: "u1" }]; },
    async listPosts() { return [{ id: "p" }, { id: "p" }]; },
    async collectPostEngagement() {
      return {
        likes: [{ id: "u1" }, { id: "u1" }],
        comments: [
          { id: "orphan" },
          { userId: "u1", text: "a" }, { userId: "u1", text: "b" }, { userId: "u1", text: "a" }
        ],
        coverage: {
          likes: makeCoverageUnit({ expected: 2, returned: 2 }),
          comments: makeCoverageUnit({ expected: 4, returned: 4 })
        }
      };
    }
  };
  const run = await createAuditEngine({ connector }).runAudit();
  assert.equal(run.posts.length, 1);
  assert.equal(run.relationships.followers.length, 2);
  assert.equal(run.coverage.unknownPosts, 1);
  assert.equal(run.observations.comments.length, 2);
  assert.equal(run.observations.likes.length, 1);
  assert.equal(run.classifications[0].observed.weightedScore, 4);
  assert.equal(run.classifications[1].key, "inactive_uncertain");
});

test("relationship failures cannot silently become an empty list", async () => {
  const connector = { ...makeConnector(), async listFollowers() { return null; } };
  const store = new MemoryCheckpointStore();
  const engine = createAuditEngine({ connector, checkpointStore: store });
  await assert.rejects(engine.runAudit(), /invalid followers list/);
  const failed = await store.getLatest();
  assert.equal(failed.status, "failed");
  assert.equal(failed.progress.phase, "followers");
  assert.deepEqual(failed.classifications, []);
});

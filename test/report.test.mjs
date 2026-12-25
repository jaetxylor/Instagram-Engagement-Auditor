import test from "node:test";
import assert from "node:assert/strict";
import { compareReports, demoReports, parseReport } from "../report.mjs";
import { createAuditEngine } from "../src/core/audit-engine.mjs";
import { defineConnector } from "../src/connectors/contract.mjs";
import { makeCoverageUnit } from "../src/core/coverage.mjs";
import { buildAuditExport, serializeAuditJson } from "../src/reporting/json.mjs";

function fixture() {
  return {
    meta: {
      tool: "Instagram Engagement Auditor", version: "3.1.0", accountId: "500",
      exportedAt: "2026-10-24T06:00:00.000Z",
      settings: { likes: true, comments: true, postLimit: 12, lowPct: 10, lowPosts: 1, minDelay: 1000 }
    },
    relationships: { followers: 2, following: 3, mutuals: 1 },
    followers: [
      {
        id: "9007199254740993", username: "river.one", fullName: "River", mutual: true,
        likes: 1, comments: 2, engagedPosts: 2, participation: 100, score: 7, statusKey: "active",
        last: "2026-10-20T02:00:00.000Z", pic: "https://example.invalid/avatar"
      },
      { id: "7", username: "two", fullName: "", mutual: false, statusKey: "uncertain", likes: 0, last: "" }
    ],
    currentView: [],
    posts: [
      { pk: "99_500", code: "recent-post", date: "2026-10-20T02:00:00.000Z", likeCount: 1, commentCount: 2 },
      { pk: "80", date: "2026-10-12T02:00:00.000Z", likesHidden: true, likeCount: 0, commentCount: null }
    ],
    profileMetrics: { profileER: 150, avgLikes: 1, avgComments: 2 },
    coverage: {
      overall: 100, level: "low",
      diagnostics: [{ post: { pk: "80" }, combined: null }, { post: { pk: "99_500" }, combined: 100 }]
    }
  };
}

const parse = raw => parseReport(JSON.stringify(raw));

async function mobileAudit(configuration = {}) {
  const user = { id: "9007199254740993", username: "renamed", fullName: "River", profilePicture: "https://example.invalid/avatar" };
  const connector = defineConnector({
    id: "fixture", version: "4.0.0", sourceType: "browser",
    capabilities: ["account", "followers", "following", "posts", "like_identities", "comment_identities"],
    methods: {
      async getAccountContext() { return { id: "500", followerCount: 4 }; },
      async listFollowers() { return [user, { id: "8", username: "new_follower" }]; },
      async listFollowing() { return [user]; },
      async listPosts() {
        return [
          { id: "new_500", shortcode: "latest", timestamp: 1767225600, likeCount: 2, commentCount: 2 },
          { id: "old", timestamp: 1735689600, likesHidden: true, likeCount: null, commentCount: 0 }
        ];
      },
      async collectPostEngagement({ post }) {
        const likes = post.likesHidden ? [] : [user, { id: "9", username: "outsider" }];
        const comments = post.commentCount ? [{ id: "a", user, text: "Private text" }, { id: "b", user }] : [];
        return {
          likes, comments,
          coverage: {
            likes: makeCoverageUnit({ expected: post.likeCount, returned: likes.length }),
            comments: makeCoverageUnit({ expected: post.commentCount, returned: comments.length })
          }
        };
      }
    }
  });
  const run = await createAuditEngine({ connector }).runAudit({ configuration });
  run.completedAt = "2026-11-01T07:00:00.000Z";
  return run;
}

test("V4 engine export preserves profile ER, post dates, hidden totals, coverage and full follower rows", async () => {
  const run = await mobileAudit({ postLimit: 12 });
  const options = { exportedAt: "2026-11-05T01:00:00.000Z" };
  const text = serializeAuditJson(run, options);
  assert.deepEqual(JSON.parse(text), buildAuditExport(run, options));
  const report = parseReport(text);
  assert.equal(report.version, "4.0.0");
  assert.equal(report.completedAt, run.completedAt);
  assert.equal(report.exportedAt, options.exportedAt);
  assert.deepEqual(report.settings, { likes: true, comments: true, postLimit: 12, lowPct: 10, lowPosts: 1 });
  assert.deepEqual(report.posts.map(p => [p.pk, p.er, p.coverage]), [["old", null, null], ["new_500", 100, 100]]);
  assert.deepEqual([report.erFollowers, report.profileER, report.avgLikes, report.avgComments], [4, 100, 2, 2]);
  assert.equal(report.unknownPosts, 1);
  assert.equal(report.followers.length, 2);
  assert.equal(report.followers[0].statusKey, "low");
  assert.equal(report.followers[0].last, "2026-01-01T00:00:00.000Z");
  assert.equal(report.followers[0].comments, 2);
  assert.equal(report.followers[0].score, 4);
  assert.equal(report.followers[1].statusKey, "uncertain");
  assert.doesNotMatch(JSON.stringify(report), /https:|Private text|outsider/);
});

test("V4 single-channel scans keep unscanned follower counts unknown and preserve displayed totals", async () => {
  const report = parseReport(serializeAuditJson(await mobileAudit({ likes: false })));
  assert.equal(report.followers[0].likes, null);
  assert.equal(report.followers[0].comments, 2);
  assert.equal(report.posts[1].likeCount, 2);
  assert.equal(report.confidence, "low");
});

test("mixed V4 and V3 comparisons use precise IDs, guard account ownership and respect scan chronology", async () => {
  const raw = buildAuditExport(await mobileAudit());
  const current = parse(raw);
  const previous = parse(fixture());
  const diff = compareReports(current, previous);
  assert.equal(diff.retained, 1);
  assert.deepEqual(diff.added.map(row => row.id), ["8"]);
  assert.deepEqual(diff.removed.map(row => row.id), ["7"]);
  assert.equal(diff.delta.profileER, -50);
  assert.throws(() => compareReports(previous, current), /before/);
  raw.meta.exportedAt = "2026-12-01T07:00:00.000Z";
  assert.throws(() => compareReports(parse(raw), current), /same audit/);
  raw.audit.id = "another-scan";
  raw.audit.completedAt = "2026-09-01T07:00:00.000Z";
  assert.equal(compareReports(previous, parse(raw)).retained, 1);
  previous.accountId = "123";
  assert.throws(() => compareReports(current, previous, { confirmSameAccount: true }), /different accounts/);
  previous.accountId = null;
  assert.throws(() => compareReports(current, previous), { code: "CONFIRM_ACCOUNT" });
});

test("incomplete, inconsistent and unsupported V4 runs fail before replacing a comparison", async () => {
  const run = await mobileAudit();
  for (const mutate of [
    r => { r.exportSchemaVersion++; }, r => { r.audit.schemaVersion++; },
    r => { r.audit.status = "running"; }, r => { r.audit.source.accountId = null; },
    r => { r.audit.relationships.followers[1].id = "99"; }, r => { r.audit.classifications.pop(); },
    r => { r.audit.classifications[1].account.id = r.audit.classifications[0].account.id; },
    r => { r.audit.classifications[1].relationship.mutual = true; },
    r => { r.audit.classifications[0].key = "__proto__"; }, r => { r.audit.classifications[0].observed.postsEngaged = 3; },
    r => { r.audit.coverage.diagnostics[0].postId = "missing"; }, r => { r.audit.coverage.overallPercent = -1; },
    r => { r.audit.posts[0].timestamp = 9999999999999999; }, r => { r.audit.posts[0].shortcode = "https://example.invalid"; }
  ]) {
    const raw = buildAuditExport(run);
    mutate(raw);
    assert.throws(() => parse(raw), /report|audit|export/i);
  }
});

test("parses V3.1 full roster and chronological chart, preserving unknowns and ER above 100%", () => {
  const report = parse(fixture());
  assert.equal(report.followers.length, 2);
  assert.equal(report.followers[0].id, "9007199254740993");
  assert.equal(report.followers[1].likes, 0);
  assert.equal(report.followers[1].comments, null);
  assert.equal(report.followers[1].last, null);
  assert.equal(report.posts[0].likeCount, null);
  assert.deepEqual(report.posts.map(post => [post.er, post.coverage]), [[null, null], [150, 100]]);
  assert.equal(report.confidence, "low");
  assert.equal(report.unknownPosts, 1);
  assert.equal(report.profileER, 150);
  assert.deepEqual(report.settings, { likes: true, comments: true, postLimit: 12, lowPct: 10, lowPosts: 1 });
  assert.ok(!("pic" in report.followers[0]));
});

test("a V3.0 report can omit settings, ID, metrics, and diagnostics", () => {
  const raw = fixture();
  raw.meta.version = "3.0.0";
  delete raw.meta.settings;
  delete raw.meta.accountId;
  delete raw.coverage.diagnostics;
  raw.profileMetrics = null;
  raw.followers = [];
  raw.relationships = { followers: 0, following: 0, mutuals: 0 };
  const report = parse(raw);
  for (const value of [report.settings, report.accountId, report.unknownPosts, report.profileER, report.posts[1].er]) {
    assert.equal(value, null);
  }
});

test("malformed imports, duplicate IDs and inconsistent rosters cannot yield comparisons", () => {
  assert.throws(() => parseReport("invalid"), /JSON/);
  for (const mutate of [
    r => { r.meta.version = "4.0.0"; }, r => { r.meta.exportedAt = "today"; },
    r => { r.followers[1].id = r.followers[0].id; }, r => { r.relationships.followers++; },
    r => { r.followers[0].mutual = "false"; }, r => { r.followers[0].id = 9007199254740992; },
    r => { r.posts[0].likeCount = "0"; }, r => { r.posts[0].code = "https://example.invalid/"; },
    r => { r.posts[1].pk = r.posts[0].pk; }, r => { r.coverage.overall = 101; },
    r => { r.followers[0].statusKey = "__proto__"; }, r => { r.meta.settings.likes = "true"; }
  ]) {
    const raw = fixture();
    mutate(raw);
    assert.throws(() => parse(raw), /report|audit|export/i);
  }
});

test("compares stable IDs across renames and returns percentage point changes without imputing zero", () => {
  const before = fixture();
  before.meta.exportedAt = "2026-10-23T06:00:00.000Z";
  before.followers[0].username = "old_name";
  before.followers[1].id = "8";
  before.profileMetrics.avgComments = null;
  before.profileMetrics.profileER = 125;
  before.coverage.overall = 85;
  const diff = compareReports(parse(fixture()), parse(before));
  assert.equal(diff.retained, 1);
  assert.deepEqual(diff.added.map(row => row.id), ["7"]);
  assert.deepEqual(diff.removed.map(row => row.id), ["8"]);
  assert.deepEqual(diff.delta, { followers: 0, following: 0, mutuals: 0, avgLikes: 0, avgComments: null, profileER: 25, coverage: 15 });
});

test("refuses mixed, reversed and identical reports and requires confirmation for old exports", () => {
  const { current, previous } = demoReports();
  assert.throws(() => compareReports(previous, current), /before/);
  assert.throws(() => compareReports(current, current), /before/);
  previous.accountId = "501";
  assert.throws(() => compareReports(current, previous, { confirmSameAccount: true }), /different accounts/);
  previous.accountId = null;
  assert.throws(() => compareReports(current, previous), { code: "CONFIRM_ACCOUNT" });
  assert.equal(compareReports(current, previous, { confirmSameAccount: true }).delta.followers, 69);
});

test("demo data is reproducible, internally consistent and independent per call", () => {
  const { current, previous } = demoReports();
  const diff = compareReports(current, previous);
  assert.deepEqual([diff.added.length, diff.removed.length, diff.retained], [90, 21, 1158]);
  assert.ok(diff.delta.profileER > 0);
  assert.ok(diff.added.some(row => row.statusKey === "active"));
  for (const report of [current, previous]) {
    assert.equal(report.mutuals, report.followers.filter(row => row.mutual).length);
    assert.ok(report.posts.every((row, index, arr) => !index || row.date > arr[index - 1].date));
    assert.ok(report.followers.every(row => row.engagedPosts === row.likes + row.comments));
    assert.equal(new Set(report.followers.map(row => row.statusKey)).size, 3);
  }
  const fresh = demoReports();
  assert.deepEqual(fresh.current, current);
  assert.notEqual(fresh.current.followers[0], current.followers[0]);
});

import test from "node:test";
import assert from "node:assert/strict";
import { compareReports, demoReports, parseReport } from "../report.mjs";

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

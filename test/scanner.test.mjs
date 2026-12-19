import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

// Exercise the shipped snippet without a browser, a session or any network access.
// Expose its private helpers in the test VM and skip the UI mount.
const source = readFileSync(new URL("../instagram-engagement-auditor.js", import.meta.url), "utf8");
const script = source.replace(/^[ \t]*build\(\);/m, `
  Object.assign(window, {
    S, user, post, profile, computeMetrics, coverage, computeCoverage, rows, initStats,
    csvEscape, relationship, collectInteractions, scanPost, StopError, SessionError
  });
  return;`);
assert.notEqual(script, source, "Could not locate the scanner entry point");

function scanner(fetch = () => assert.fail("Unexpected request")) {
  const window = {};
  const element = { style: {}, classList: { add() {}, toggle() {} }, appendChild() {}, remove() {} };
  runInNewContext(script, {
    window, location: { hostname: "www.instagram.com" },
    document: { cookie: "ds_user_id=1", createElement: () => element },
    localStorage: { getItem: () => null },
    fetch, URLSearchParams, AbortController, setTimeout, clearTimeout
  });
  window.S.shadow = { querySelector: () => element, querySelectorAll: () => [] };
  window.S.me = { id: "1" };
  window.S.settings.minDelay = window.S.settings.maxDelay = 0;
  return window;
}

test("unknown profile and post counts stay distinct from observed zeroes", () => {
  const { profile, user, post } = scanner();
  const missing = profile(user({ pk: 2 }));
  assert.equal(missing.profileAvailable, false);
  assert.equal(missing.profileFollowers, null);
  assert.equal(missing.profileFollowing, null);
  assert.equal(post({ like_count: null }).likeCount, null);
  const known = profile(user({ pk: 3, follower_count: 0, following_count: 1 }));
  assert.equal(known.profileAvailable, true);
  assert.equal(known.moreFollowing, true);
});

test("profile ER selects the 12 newest usable posts before taking the median", () => {
  const { S, post, computeMetrics } = scanner();
  for (let id = 1; id <= 100; id++) S.followers.set(String(id), {});
  S.posts = Array.from({ length: 14 }, (_, i) => post({
    pk: i, taken_at: i + 1, like_count: i, comment_count: 0, like_and_view_counts_disabled: i === 13
  }));
  const metrics = computeMetrics();
  assert.equal(metrics.usableRecent, 12);
  assert.equal(metrics.profileER, 6.5);
});

test("unknown posts count against confidence and cannot prove inactivity", () => {
  const { S, coverage, computeCoverage, initStats, rows, user } = scanner();
  S.followers.set("2", user({ pk: 2 }));
  initStats();
  S.posts = Array.from({ length: 10 }, () => ({
    coverage: { likes: coverage(8, 8), comments: coverage(2, 2) }
  }));
  assert.equal(computeCoverage().level, "high");
  S.posts[0].coverage.comments = coverage(2, 0, false);
  assert.notEqual(computeCoverage().level, "high");
  for (const p of S.posts.slice(1, 9)) p.coverage.comments = coverage(null, 0);
  const summary = computeCoverage();
  assert.equal(summary.unknownPosts, 9);
  assert.equal(summary.highPct, 10);
  assert.equal(rows("uncertain").length, 1);
  S.settings.comments = false;
  assert.equal(computeCoverage().level, "low");
});

test("nonfollowers retain observed activity across relationship and ratio views", async () => {
  const { S, post, user, collectInteractions, rows } = scanner(path => Response.json(
    path.includes("/likers/") ? { users: [{ pk: 2 }] } : {
      comments: [{ pk: 1, user: { pk: 1 } }, { pk: 2, user: { pk: 2 } }]
    }
  ));
  const u = user({ pk: 2, username: "visitor", follower_count: 1, following_count: 2 });
  S.following.set(u.id, u);
  const p = post({ pk: 9 });
  S.posts = [p];
  await collectInteractions(p, "likes");
  await collectInteractions(p, "comments");
  assert.equal(S.other.has("1"), false, "owner replies are not external engagement");
  for (const tab of ["other", "nonfollowers", "ratioHigher"]) {
    const [row] = rows(tab);
    assert.equal(row.id, u.id);
    assert.equal(row.likes, 1);
    assert.equal(row.comments, 1);
    assert.equal(row.engagedPosts, 1);
    assert.equal(row.participation, 100);
  }
});

test("comments without an author ID do not count as returned identities", async () => {
  const { collectInteractions, post } = scanner(() => Response.json({
    comments: [{ pk: 1, user: { pk: 2 } }, { pk: 2, user: {} }]
  }));
  const p = post({ pk: 10, comment_count: 2 });
  const result = await collectInteractions(p, "comments");
  assert.equal(result.returned, 1);
  assert.equal(result.pct, 50);
});

test("a repeated cursor preserves positive observations but marks coverage unknown", async () => {
  let requests = 0;
  const { S, collectInteractions, post } = scanner(() => {
    requests++;
    return Response.json({ users: [{ pk: 2 }], next_max_id: "repeated" });
  });
  const result = await collectInteractions(post({ pk: 10, like_count: 3 }), "likes");
  assert.equal(requests, 2);
  assert.equal(result.known, false);
  assert.equal(S.other.get("2").likes, 1);
});

test("CSV neutralizes formulas in text and preserves signed numeric deltas", () => {
  const { csvEscape } = scanner();
  for (const text of ["=1+1", "+123", "-456", "@SUM(A1)", "  =A1"]) {
    assert.equal(csvEscape(text), "'" + text);
  }
  assert.equal(csvEscape(-10), "-10");
  assert.equal(csvEscape('Alex, "JD"'), '"Alex, ""JD"""');
});

test("a login page, API failure or missing users list cannot become an empty follower list", async () => {
  for (const body of ["<html>Login</html>", '{"status":"fail","users":[]}', "{}"]) {
    const { relationship } = scanner(() => new Response(body));
    await assert.rejects(relationship("followers", "1"));
  }
  const { relationship } = scanner(() => Response.json({ users: [] }));
  assert.equal((await relationship("followers", "1")).size, 0);
});

test("a changed account stops before another request can mix two sessions", async () => {
  const { S, relationship, SessionError } = scanner();
  S.me.id = "2";
  await assert.rejects(relationship("followers", "2"), SessionError);
  assert.equal(S.requests, 0);
});

test("zero totals skip both interaction requests", async () => {
  const { S, collectInteractions, post } = scanner();
  const p = post({ pk: 10, like_count: 0, comment_count: 0 });
  for (const channel of ["likes", "comments"]) {
    const result = await collectInteractions(p, channel);
    assert.equal(result.known, true);
    assert.equal(result.returned, 0);
  }
  assert.equal(S.requests, 0);
});

test("a rate limit stops the post scan before retries or the next channel", async () => {
  let requests = 0;
  const { S, scanPost, post, SessionError } = scanner(() => {
    requests++;
    return Response.json({ message: "Rate limited" }, { status: 429 });
  });
  S.settings.refreshCounts = false;
  await assert.rejects(scanPost(post({ pk: 10, like_count: 1 }), 0, 1), SessionError);
  assert.equal(requests, 1);
});

test("stopping during the final request cancels the scan without retrying", async () => {
  const { S, scanPost, post, StopError } = scanner(() => {
    S.cancelled = true;
    S.controller.abort();
    throw new DOMException("Stopped", "AbortError");
  });
  S.settings.refreshCounts = false;
  await assert.rejects(scanPost(post({ pk: 10, like_count: 1 }), 0, 1), StopError);
  assert.equal(S.requests, 1);
  assert.equal(S.controller, null);
});

test("a zero-event audit cannot support a high-confidence inactivity claim", () => {
  const { S, coverage, computeCoverage } = scanner();
  S.posts = [{ coverage: { likes:coverage(0, 0), comments:coverage(0, 0) } }];
  const result = computeCoverage();
  assert.equal(result.overall, null);
  assert.equal(result.level, "low");
});

test("complete coverage of likes alone does not establish overall inactivity", () => {
  const { S, coverage, computeCoverage } = scanner();
  S.settings.comments = false;
  S.posts = [{ coverage: { likes:coverage(12, 12), comments:null } }];
  const result = computeCoverage();
  assert.equal(result.overall, 100);
  assert.equal(result.level, "low");
});

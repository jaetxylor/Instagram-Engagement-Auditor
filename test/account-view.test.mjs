import test from "node:test";
import assert from "node:assert/strict";
import { customSettings, ratioCandidates, selectAccounts } from "../src/ui/account-view.mjs";
import { accountHtml, postHtml, resultsScreen } from "../src/ui/scanner-content.mjs";

const rows = [
  ["Ada", "active", true, false, 1, 5],
  ["Bert", "inactive_high_confidence", true, true, 0, null],
  ["Cal", "inactive_likely", true, true, 0, Infinity],
  ["Dev", "inactive_uncertain", true, true, 0, 0],
  ["Ed", "low_observed_engagement", true, true, 1, null],
  ["Fae", "not_following_back", false, true, 1, 0.5],
  ["Gio", "other_engager", false, false, 1, null],
  ["Han", "not_following_back", false, true, 0, null]
].map(([username, key, followsYou, youFollow, postsEngaged, ratio], i) => ({
  id: String(i),
  username,
  key,
  relationship: { followsYou, youFollow, mutual: followsYou && youFollow },
  observed: { postsEngaged },
  followRatio: { followingToFollowers: ratio, moreFollowingThanFollowers: ratio > 1 }
}));

const names = accounts => accounts.map(row => row.username);
const group = (activeFilter, options) => selectAccounts(rows, { activeFilter, sort: "username", ...options });

test("relationship groups overlap classifications and preserve observed nonfollowers", () => {
  assert.deepEqual(names(group("followers")), ["Ada", "Bert", "Cal", "Dev", "Ed"]);
  assert.deepEqual(names(group("inactive")), ["Bert", "Cal"]);
  assert.deepEqual(names(group("uncertain")), ["Dev"]);
  assert.deepEqual(names(group("low")), ["Ed"]);
  assert.deepEqual(names(group("followerOnly")), ["Ada"]);
  assert.deepEqual(names(group("otherEngagers")), ["Fae", "Gio"]);
  assert.deepEqual(names(group("nonfollowers")), ["Fae", "Han"]);
  assert.deepEqual(names(group("ratioHigher")), ["Cal"]);
  assert.deepEqual(names(group("followers", { query: "@a", mutualOnly: true })), ["Cal"]);
});

test("ratio scopes respect filtered results and only include followed accounts", () => {
  const filtered = group("otherEngagers");
  const scope = key => names(ratioCandidates(rows, filtered, key));
  assert.deepEqual(scope("current"), ["Fae"]);
  assert.deepEqual(scope("high"), ["Bert"]);
  assert.deepEqual(scope("likely"), ["Cal"]);
  assert.deepEqual(scope("inactive"), ["Bert", "Cal", "Dev", "Ed"]);
  assert.deepEqual(scope("nonfollowers"), ["Fae", "Han"]);
  assert.deepEqual(scope("allFollowing"), ["Bert", "Cal", "Dev", "Ed", "Fae", "Han"]);
  assert.deepEqual(scope("invalid"), []);
});

test("missing counts stay after measured ratios in both directions", () => {
  const sorted = descending => names(group("all", { sort: "ratio", descending }));
  assert.deepEqual(sorted(false), ["Dev", "Fae", "Ada", "Cal", "Bert", "Ed", "Gio", "Han"]);
  assert.deepEqual(sorted(true), ["Cal", "Ada", "Fae", "Dev", "Bert", "Ed", "Gio", "Han"]);
});

test("custom settings distinguish deliberate zeros from missing and invalid limits", () => {
  const settings = { postLimit: 0, lowParticipationPercent: 0, lowEngagedPosts: 0, likes: true, comments: false, refreshPostCounts: false };
  assert.deepEqual(customSettings(settings), settings);
  for (const postLimit of [-1, 501, NaN, 1.5]) {
    assert.throws(() => customSettings({ ...settings, postLimit }), /post limit/);
  }
  assert.throws(() => customSettings({ ...settings, likes: false }), /likes/);
  assert.throws(() => customSettings({ ...settings, lowParticipationPercent: 101 }), /participation/);
  assert.throws(() => customSettings({ ...settings, lowEngagedPosts: -1 }), /engaged post/);
});

test("account cards and coverage never interpret profile text as HTML or show unknown totals as zero", () => {
  const account = accountHtml({ ...rows[0], username: "<img>", fullName: "<script>hello</script>" }, true);
  assert.doesNotMatch(account, /<img|<script|href=/);
  assert.match(account, /&lt;script&gt;/);
  const post = postHtml({ shortcode: "bad/slug", coverage: { likes: { expected: null, returned: 2, percent: null } } }, {}, { comments: false });
  assert.doesNotMatch(post, /href=/);
  assert.match(post, /2 \/ — · —/);
  assert.match(post, /Skipped/);
});

test("a complete report shows only controls supported by the browser and runtime", () => {
  const run = { source: {}, posts: [], configuration: {} };
  const minimal = resultsScreen(run, false, false);
  assert.doesNotMatch(minimal, /share-json|reclassify|@your account/i);
  assert.match(minimal, /export-json/);
  const full = resultsScreen(run, true, true);
  assert.match(full, /share-json/);
  assert.match(full, /reclassify/);
});

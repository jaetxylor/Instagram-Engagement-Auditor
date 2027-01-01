import test from "node:test";
import assert from "node:assert/strict";
import { createInstagramBrowserConnector, __test } from "../src/connectors/instagram-browser.mjs";

function createMockClient() {
  const paths = [];
  return {
    paths,
    async requestJson(path) {
      paths.push(String(path));

      if (String(path).includes("/followers/")) {
        if (String(path).includes("max_id=next-followers")) {
          return { users: [{ pk: "u2", username: "two", full_name: "Two" }] };
        }
        return {
          users: [{ pk: "u1", username: "one", full_name: "One" }],
          next_max_id: "next-followers"
        };
      }

      if (String(path).includes("/following/")) {
        return { users: [{ pk: "u1", username: "one", full_name: "One" }] };
      }

      if (String(path).startsWith("/api/v1/feed/user/")) {
        return {
          items: [
            { pk: "p1", code: "ABC", taken_at: 100, like_count: 2, comment_count: 2 }
          ],
          more_available: false
        };
      }

      if (String(path).includes("/media/p1/info/")) {
        return {
          items: [
            {
              pk: "p1",
              code: "ABC",
              taken_at: 100,
              like_count: 2,
              comment_count: 2,
              comments_disabled: false,
              like_and_view_counts_disabled: false
            }
          ]
        };
      }

      if (String(path).includes("/media/p1/likers/")) {
        return {
          users: [
            { pk: "u1", username: "one", full_name: "One" },
            { pk: "u3", username: "three", full_name: "Three" }
          ]
        };
      }

      if (String(path).includes("/media/p1/comments/")) {
        return {
          comments: [
            {
              pk: "c1",
              text: "root",
              created_at: 101,
              user: { pk: "u1", username: "one", full_name: "One" },
              preview_child_comments: [
                {
                  pk: "c2",
                  text: "reply",
                  created_at: 102,
                  user: { pk: "u2", username: "two", full_name: "Two" }
                }
              ]
            }
          ]
        };
      }

      if (String(path).includes("/users/u1/info/")) {
        return { user: { pk: "u1", username: "one", follower_count: 50, following_count: 75 } };
      }

      throw new Error(`Unexpected request: ${path}`);
    },
    getDiagnostics() {
      return { requestCount: paths.length, retries: 0, consecutiveFailures: 0 };
    }
  };
}

test("browser connector reads session identity without requesting current-user edit metadata", async () => {
  const connector = createInstagramBrowserConnector({
    client: createMockClient(),
    documentRef: { cookie: "ds_user_id=123; csrftoken=csrf-value" }
  });

  const account = await connector.getAccountContext();
  assert.deepEqual(account, { id: "123", username: null, followerCount: null });
});

test("browser connector paginates and normalizes relationship lists", async () => {
  const client = createMockClient();
  const connector = createInstagramBrowserConnector({
    client,
    documentRef: { cookie: "ds_user_id=123; csrftoken=csrf-value" }
  });
  const account = await connector.getAccountContext();

  const followers = await connector.listFollowers({ account });
  const following = await connector.listFollowing({ account });

  assert.deepEqual(followers.map(user => user.id), ["u1", "u2"]);
  assert.deepEqual(following.map(user => user.id), ["u1"]);
  assert.equal(followers[0].fullName, "One");
  assert.ok(client.paths.some(path => path.includes("max_id=next-followers")));
});

test("browser connector returns posts plus separated comment/reply diagnostics", async () => {
  const connector = createInstagramBrowserConnector({
    client: createMockClient(),
    documentRef: { cookie: "ds_user_id=123; csrftoken=csrf-value" }
  });
  const account = await connector.getAccountContext();
  const posts = await connector.listPosts({ account });
  const result = await connector.collectPostEngagement({
    post: posts[0],
    includeLikes: true,
    includeComments: true
  });

  assert.equal(result.post.id, "p1");
  assert.equal(result.likes.length, 2);
  assert.equal(result.comments.length, 2);
  assert.equal(result.comments.filter(comment => comment.isReply).length, 1);
  assert.equal(result.coverage.likes.percent, 100);
  assert.equal(result.coverage.comments.percent, 100);
  assert.equal(result.coverage.comments.rootCommentsReturned, 1);
  assert.equal(result.coverage.comments.repliesReturned, 1);
  assert.equal(result.coverage.comments.uniqueCommentersReturned, 2);
});

test("browser connector exposes optional profile follower/following counts", async () => {
  const connector = createInstagramBrowserConnector({
    client: createMockClient(),
    documentRef: { cookie: "ds_user_id=123; csrftoken=csrf-value" }
  });

  const counts = await connector.getProfileCounts({ id: "u1", username: "one" });
  assert.deepEqual(counts, { followers: 50, following: 75 });
});

test("normalizers accept common Instagram response count shapes", () => {
  const user = __test.normalizeUser({
    pk: "u9",
    username: "nine",
    edge_followed_by: { count: 9 },
    edge_follow: { count: 12 }
  });

  assert.equal(user.id, "u9");
  assert.equal(user.followerCount, 9);
  assert.equal(user.followingCount, 12);
});

function scriptedConnector(...responses) {
  const documentRef = { cookie: "csrftoken=csrf;ds_user_id=123" };
  const calls = [];
  const connector = createInstagramBrowserConnector({
    documentRef,
    client: {
      async requestJson(path, options) {
        calls.push({ path, options });
        const data = responses.shift();
        if (data instanceof Error) throw data;
        if (typeof data === "function") return data(documentRef);
        if (data === undefined) throw new Error(`Unexpected request: ${path}`);
        return data;
      }
    }
  });
  return { connector, documentRef, calls };
}

test("connector only permits same-origin GETs in the active Instagram session", async () => {
  const { connector, documentRef, calls } = scriptedConnector({ users: [] });
  documentRef.location = new URL("https://www.instagram.com/");
  const account = await connector.getAccountContext();
  assert.equal(calls.length, 0);
  await assert.rejects(connector.listFollowing({ account: { id: "456" } }), /account changed/);
  await connector.listFollowing({ account });
  assert.equal(calls.length, 1);
  const { options, path } = calls[0];
  assert.equal(options.method, "GET");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.mode, "same-origin");
  assert.equal(options.headers["x-csrftoken"], "csrf");
  assert.ok(path.startsWith("/api/v1/friendships/123/following/"));
  documentRef.location = new URL("https://instagram.com.example.org/");
  await assert.rejects(connector.listFollowing({ account }), { name: "SessionError" });
  documentRef.location = new URL("https://www.instagram.com/");
  documentRef.cookie = "ds_user_id=%";
  await assert.rejects(connector.getAccountContext(), { name: "SessionError" });
  documentRef.cookie = "ds_user_id=456";
  await assert.rejects(connector.getAccountContext(), /account changed/);
  assert.equal(calls.length, 1);
});

test("incomplete relationships and feeds fail instead of reporting an empty or complete list", async () => {
  for (const data of [
    {}, { users: "invalid" }, { users: [{ pk: {} }] },
    { users: [], next_max_id: "next" }, { users: [{ pk: "a" }], has_more: true }
  ]) {
    await assert.rejects(scriptedConnector(data).connector.listFollowers(), /Invalid|Incomplete/);
  }
  for (const data of [{ items: [{}] }, { items: [], more_available: true }, { items: null }]) {
    await assert.rejects(scriptedConnector(data).connector.listPosts(), /Invalid|Incomplete/);
  }
  const page = cursor => ({ users: [{ pk: "one" }], next_max_id_v2: cursor });
  const { connector, calls } = scriptedConnector(page("a"), page("b"), page("a"));
  await assert.rejects(connector.listFollowing(), /Incomplete following/);
  assert.equal(calls.length, 3);
});

test("feeds follow optional cursors, deduplicate posts and honor a user limit before fetching more", async () => {
  const { connector, calls } = scriptedConnector(
    { items: [{ pk: "p1" }], next_max_id_v2: "next" },
    { items: [{ pk: "p1" }, { pk: "p2" }], more_available: true }
  );
  assert.deepEqual((await connector.listPosts({ limit: 2 })).map(p => p.id), ["p1", "p2"]);
  assert.equal(calls.length, 2);
  assert.match(calls[1].path, /max_id=next/);
});

test("blank, hidden and invalid counts stay unknown and refresh preserves fields omitted by Instagram", async () => {
  for (const invalid of [null, undefined, " ", -1, true, false, [], {}, "NaN", "1.4"]) {
    assert.equal(__test.normalizePost({ like_count: invalid }).likeCount, null);
    assert.equal(__test.parseProfileCounts({ follower_count: invalid, following_count: 10 }), null);
  }
  const post = __test.normalizePost({
    pk: "p1", code: "abc", taken_at: 123, like_count: 12, like_and_view_counts_disabled: true,
    comment_count: null, comments_disabled: true
  });
  const { connector, calls } = scriptedConnector(
    { items: [{ like_count: 20 }] },
    { users: [{ pk: "a" }] }
  );
  const result = await connector.collectPostEngagement({ post });
  assert.deepEqual(result.post, post);
  assert.deepEqual(result.likes.map(u => u.id), ["a"]);
  assert.equal(result.coverage.likes.expected, null);
  assert.equal(result.coverage.comments.percent, null);
  assert.equal(calls.length, 2);
});

test("zero counts avoid requests, and refresh can be disabled for an individual scan", async () => {
  const { connector, calls } = scriptedConnector();
  const post = __test.normalizePost({ pk: "p", like_count: "0", comment_count: 0, comments_disabled: true });
  const result = await connector.collectPostEngagement({ post, refreshPostCounts: false });
  assert.equal(calls.length, 0);
  assert.equal(result.coverage.likes.percent, 100);
  assert.equal(result.coverage.comments.percent, 100);
});

test("partial interaction pages preserve observations but cannot certify complete coverage", async () => {
  const { connector, calls } = scriptedConnector(
    { users: [{ pk: "a" }, { pk: "a" }, {}], next_max_id: "more" },
    { users: [{ pk: "b" }], next_max_id: "more" },
    { comments: [{ pk: "c", user: { pk: "a" } }], next_min_id: "more" },
    new Error("offline")
  );
  const result = await connector.collectPostEngagement({
    post: { id: "p", likeCount: 2, commentCount: 1 }, refreshPostCounts: false
  });
  assert.deepEqual(result.likes.map(u => u.id), ["a", "b"]);
  assert.deepEqual(result.comments.map(c => c.id), ["c"]);
  assert.equal(result.coverage.likes.known, false);
  assert.equal(result.coverage.comments.known, false);
  assert.equal(result.coverage.comments.returned, 1);
  assert.equal((await connector.getDiagnostics()).warnings.length, 2);
  assert.equal(calls.length, 4);
});

test("comments omit missing authors, retain identified replies and switch cursor directions without duplicates", async () => {
  const child = { pk: "reply", user: { pk: "a" } };
  const root = { pk: "root", user: { pk: "b" } };
  const { connector, calls } = scriptedConnector(
    { comments: [{ pk: "missing", preview_child_comments: [child, {}] }], next_min_id_v2: "older" },
    { comments: [root, child], next_max_id: "newer" },
    { comments: [root] }
  );
  const result = await connector.collectPostEngagement({
    post: { id: "p", commentCount: 3 }, includeLikes: false, refreshPostCounts: false
  });
  assert.match(calls[1].path, /min_id=older/);
  assert.match(calls[2].path, /max_id=newer/);
  assert.doesNotMatch(calls[2].path, /min_id/);
  assert.equal(result.comments.length, 2);
  assert.equal(result.comments[0].parentCommentId, "missing");
  assert.equal(result.coverage.comments.repliesReturned, 1);
  assert.equal(result.coverage.comments.uniqueCommentersReturned, 2);
  assert.equal(result.coverage.comments.missing, 1);
});

test("a changed session during a request stops refresh and profile fallbacks", async () => {
  const change = doc => { doc.cookie = "ds_user_id=changed"; return {}; };
  for (const operation of [
    c => c.collectPostEngagement({ post: { id: "p" } }),
    c => c.getProfileCounts({ id: "a", username: "a" })
  ]) {
    const { connector, calls } = scriptedConnector(change);
    await assert.rejects(operation(connector), /account changed/);
    assert.equal(calls.length, 1);
  }
});

test("rate limits, login challenges, and HTML stop Instagram reads immediately, even on refresh", async () => {
  for (const [status, body] of [
    [429, {}], [401, {}], [403, {}], [200, "<html>Log in</html>"],
    [200, { status: "fail", error_type: "feedback_required" }],
    [200, { message: "Please wait a few minutes" }],
    [200, { message: "login_required" }], [200, { challenge: {} }],
    [503, { error_title: "checkpoint_required" }]
  ]) {
    let attempts = 0;
    const connector = createInstagramBrowserConnector({
      documentRef: { cookie: "ds_user_id=123" },
      requestClientOptions: {
        fetchImpl: async () => {
          attempts += 1;
          return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
        },
        sleep: async () => {}
      }
    });
    await assert.rejects(connector.getProfileCounts({ id: "a", username: "a" }), { name: "SessionError" });
    assert.equal(attempts, 1);
    await assert.rejects(connector.collectPostEngagement({ post: { id: "p" } }), { name: "SessionError" });
    assert.equal(attempts, 2);
  }
});

test("a session change during pacing prevents the next request, including a retry", async () => {
  for (const status of [200, 503]) {
    let attempts = 0;
    const documentRef = { cookie: "ds_user_id=123" };
    const connector = createInstagramBrowserConnector({
      documentRef,
      requestClientOptions: {
        fetchImpl: async () => {
          attempts += 1;
          return new Response(JSON.stringify({ users: [{ pk: "a" }], next_max_id: "more" }), { status });
        },
        sleep: async () => { documentRef.cookie = "ds_user_id=456"; }
      }
    });
    await assert.rejects(connector.listFollowers(), /account changed/);
    assert.equal(attempts, 1);
  }
});

test("profile fallback accepts nested counts and rejects a reassigned username", async () => {
  const profile = id => ({ data: { user: { id, edge_followed_by: { count: "0" }, edge_follow: { count: 19 } } } });
  const { connector, calls } = scriptedConnector({}, profile("a"), {}, profile("b"));
  assert.deepEqual(await connector.getProfileCounts({ id: "a", username: "name" }), { followers: 0, following: 19 });
  assert.match(calls[1].path, /web_profile_info/);
  await assert.rejects(connector.getProfileCounts({ id: "a", username: "name" }), /unavailable/);
});

test("a mismatched count refresh cannot replace the post and warnings stay local to this audit", async () => {
  const { connector, calls } = scriptedConnector({ items: [{ pk: "other", like_count: 4 }] });
  connector.beginAudit();
  const post = { id: "p", likeCount: 0, commentCount: 0 };
  const result = await connector.collectPostEngagement({ post });
  assert.deepEqual(result.post, post);
  assert.equal(calls.length, 1);
  assert.match((await connector.getDiagnostics()).warnings[0], /did not match/);
  connector.beginAudit();
  assert.deepEqual((await connector.getDiagnostics()).warnings, []);

  const regular = createInstagramBrowserConnector({
    client: createMockClient(), documentRef: { cookie: "ds_user_id=123" }
  });
  await regular.listFollowers();
  regular.beginAudit();
  await regular.listFollowing();
  assert.equal((await regular.getDiagnostics()).requestCount, 1);
});

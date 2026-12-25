// Test-only WKContentWorld script. No production files are modified or sent to Instagram.
(async () => {
  const check = (condition, reason) => { if (!condition) throw new Error(reason); };
  const report = message => window.webkit.messageHandlers.audit.postMessage(message);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const friend = { pk: "21", username: "fixture_friend", full_name: "Audit fixture" };
  const other = { pk: "22", username: "fixture_other", full_name: "Another fixture" };
  const post = { pk: "31", code: "demo", taken_at: Math.floor(Date.now() / 1000), like_count: 1, comment_count: 1 };
  const replies = new Map([
    ["/api/v1/friendships/11/followers/", { users: [friend] }],
    ["/api/v1/friendships/11/following/", { users: [friend, other] }],
    ["/api/v1/feed/user/11/", { items: [post] }],
    ["/api/v1/media/31/info/", { items: [post] }],
    ["/api/v1/media/31/likers/", { users: [friend] }],
    ["/api/v1/media/31/comments/", { comments: [{ pk: "41", user: friend, text: "Fixture" }] }]
  ]);
  Object.defineProperty(document, "cookie", { get: () => "ds_user_id=11" });
  const reads = new Set();
  window.fetch = async (input, init = {}) => {
    const url = new URL(input, location.href);
    if ((init.method || "GET") !== "GET" || url.origin !== location.origin || !replies.has(url.pathname)) {
      report("FAIL Unexpected request " + url.pathname);
      throw new Error("Unexpected request");
    }
    reads.add(url.pathname);
    return Response.json(replies.get(url.pathname));
  };

  check(location.origin === "https://www.instagram.com" && window.top === window, "Unexpected fixture origin " + location.origin);
  const launch = globalThis.__IGA_EXTENSION_BRIDGE__.launch();
  check(launch.open && launch.ok, launch.error || "Launch failed");
  const shadow = document.getElementById("ig-engagement-auditor-v4").shadowRoot;
  const find = selector => shadow.querySelector(selector);
  async function until(predicate, name) {
    const deadline = Date.now() + 40000;
    while (!predicate()) {
      check(!find(".error"), find(".error")?.textContent);
      check(Date.now() < deadline, "Timed out waiting for " + name);
      await sleep(100);
    }
  }
  function checkWidth() {
    const view = find(".app");
    check(view.clientWidth > 0 && view.scrollWidth <= view.clientWidth + 1, "Overlay overflows horizontally");
    check(document.documentElement.scrollWidth <= innerWidth + 1, "Page overflows horizontally");
  }
  async function requestTap(name, selector) {
    await until(() => find(selector), name);
    const target = find(selector);
    target.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    await sleep(300);
    checkWidth();
    const box = target.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    check(target.contains(shadow.elementFromPoint(x, y)), name + " is obstructed");
    report([name, x / innerWidth, y / innerHeight].join(" "));
  }

  await requestTap("Start", '[data-action=start][data-preset=quick]');
  await until(() => find("#results .account"), "results");
  const app = globalThis.__IG_ENGAGEMENT_AUDITOR_V4__.app;
  const run = app.getCurrentRun();
  check(run.status === "complete" && run.posts.length === 1, "Scan did not finish");
  check(run.observations.likes.length === 1 && run.observations.comments.length === 1, "Missing engagement");
  check(reads.size === replies.size && app.getFilteredRows().length === 2, "Missing scan data");

  await requestTap("Filter", '[data-action=filter][data-filter=nonfollowers]');
  await until(() => app.getFilteredRows().length === 1, "filtered result");
  check(find("#results .account").textContent.includes(other.username), "Incorrect non-follower");
  checkWidth();
  report("PASS " + innerWidth + "x" + innerHeight + " · 2 accounts · 1 like · 1 comment");
})().catch(error => window.webkit.messageHandlers.audit.postMessage("FAIL " + error.message));

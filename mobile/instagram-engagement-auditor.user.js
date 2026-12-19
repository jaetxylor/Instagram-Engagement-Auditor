// ==UserScript==
// @name         Instagram Engagement Auditor
// @namespace    https://github.com/jaetxylor/Instagram-Engagement-Auditor
// @version      3.1.1
// @description  Open a read-only engagement audit on your own Instagram account.
// @author       jaetxylor
// @match        https://www.instagram.com/*
// @match        https://instagram.com/*
// @match        https://m.instagram.com/*
// @noframes
// @run-at       document-idle
// @inject-into  content
// @grant        none
// ==/UserScript==

// Generated from mobile/launcher.js and instagram-engagement-auditor.js.
// All scanner code is bundled here. No remote dependencies or background scans.
(() => {
  "use strict";

  const origins = ["https://www.instagram.com", "https://instagram.com", "https://m.instagram.com"];
  if (window.top !== window || !origins.includes(location.origin)) return;
  const id = "iga-mobile-launcher";
  if (document.getElementById(id)) return;

  const host = document.createElement("div");
  host.id = id;
  host.style.cssText = "position:fixed;z-index:2147483646;right:calc(12px + env(safe-area-inset-right,0px));bottom:calc(74px + env(safe-area-inset-bottom,0px))";
  const root = host.attachShadow({ mode:"open" });
  const styles = `
    .launcher{display:flex;align-items:center;border-radius:24px;background:#5534c8;color:white;
      box-shadow:0 3px 16px #17045042;border:1px solid #ffffff70;overflow:hidden}
    button{border:none;background:transparent;display:flex;align-items:center;justify-content:center;gap:7px;
      font:600 15px/1.2 system-ui,sans-serif;color:white;padding:0 14px;cursor:pointer;min-height:44px;min-width:44px;touch-action:manipulation}
    button:focus-visible{outline:2px solid white;outline-offset:-4px;border-radius:24px}
    button:active{background:#ffffff30}
    #dismiss{border-left:1px solid #ffffff4d;font-size:21px;padding:0;font-weight:400}
  `;
  root.innerHTML = `<div class="launcher">
    <button type="button" id="launch" aria-label="Open auditor">
      <svg width="17" height="17" viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path d="M3 15V9M9 15V3M15 15V6" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      </svg>Audit
    </button>
    <button type="button" id="dismiss" aria-label="Hide auditor until reload">×</button>
  </div>`;
  if ("adoptedStyleSheets" in root && typeof CSSStyleSheet.prototype.replaceSync === "function") {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles);
    root.adoptedStyleSheets = [sheet];
  } else {
    const style = document.createElement("style");
    style.textContent = styles;
    root.prepend(style);
  }
  document.documentElement.append(host);

  const launch = root.getElementById("launch");
  root.getElementById("dismiss").onclick = () => host.remove();
  launch.onclick = event => {
    if (!event.isTrusted || host.hidden) return;
    // Mount only after the tap. Start is a separate, explicit action.
    openScanner();
    const scanner = window.__IG_ENGAGEMENT_AUDITOR__;
    if (!scanner?.host?.isConnected) return;
    host.hidden = true;

    // Let an in-flight read settle, then hold the next read until the user
    // returns and explicitly resumes. A tab discarded by the OS loses state.
    function handleVisibility() {
      if (document.hidden) {
        if (scanner.running && !scanner.paused) scanner.shadow.getElementById("pause").click();
        if (scanner.ratioRunning && !scanner.ratioPaused) scanner.shadow.getElementById("ratioPause").click();
      } else if (scanner.paused || scanner.ratioPaused) {
        const button = scanner.shadow.getElementById(scanner.ratioRunning ? "ratioPause" : "pause");
        button.scrollIntoView({block:"center"});
        button.focus({preventScroll:true});
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    const restore = () => {
      if (scanner.host.isConnected) return;
      observer.disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
      if (scanner.running || scanner.ratioRunning) scanner.destroy();
      host.hidden = false;
      launch.focus({preventScroll:true});
    };
    const observer = new MutationObserver(restore);
    observer.observe(document.documentElement, {childList:true});
  };

  function openScanner() {
(() => {
  "use strict";

  /*
   * Instagram Engagement Auditor V3
   * Copyright 2026 @jaetxylor
   * Licensed under Apache-2.0.
   *
   * Read-only browser-session auditor. It does not follow/unfollow, like,
   * comment, DM, or send your Instagram session data to an external server.
   * Instagram's private web endpoints are undocumented and may change.
   */

  const VERSION = "3.1.1";
  const PAGE_SIZE = 50;
  const APP_ID = "936619743392459";
  const CACHE_KEY = "iga_v3_profile_count_cache";
  const PHASES = [
    ["followers", "Followers", 0, 15],
    ["following", "Following", 15, 25],
    ["posts", "Posts", 25, 35],
    ["engagement", "Engagement", 35, 96],
    ["scoring", "Scoring", 96, 100]
  ];

  if (!/(^|\.)instagram\.com$/i.test(location.hostname)) {
    alert("Open instagram.com while logged in, then run Instagram Engagement Auditor.");
    return;
  }

  try { window.__IG_ENGAGEMENT_AUDITOR__?.destroy?.(); } catch {}

  const S = {
    host: null,
    shadow: null,
    running: false,
    paused: false,
    cancelled: false,
    ratioRunning: false,
    ratioPaused: false,
    ratioCancelled: false,
    requests: 0,
    me: null,
    followers: new Map(),
    following: new Map(),
    posts: [],
    stats: new Map(),
    other: new Map(),
    enrichment: new Map(),
    warnings: [],
    coverage: null,
    metrics: null,
    tab: "all",
    page: 0,
    postPage: 0,
    controller: null,
    cache: null,
    sortKey: "participation",
    sortDir: "desc",
    settings: {
      postLimit: 12,
      likes: true,
      comments: true,
      refreshCounts: true,
      lowPct: 10,
      lowPosts: 1,
      minDelay: 850,
      maxDelay: 1700,
      longPauseEvery: 14,
      longPauseMin: 6500,
      longPauseMax: 11500
    }
  };

  window.__IG_ENGAGEMENT_AUDITOR__ = S;

  const rand = (a, b) => Math.floor(a + Math.random() * (Math.max(a, b) - a + 1));
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const num = (v, fallback = null) => {
    if (typeof v !== "number" && !(typeof v === "string" && v.trim())) return fallback;
    return Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : fallback;
  };
  const key = u => {
    const id = u?.pk ?? u?.id ?? u?.pk_id;
    return typeof id === "string" || typeof id === "number" ? String(id).trim() : "";
  };
  const iso = ts => {
    const date = new Date(num(ts, 0) * 1000);
    return date.getTime() > 0 ? date.toISOString() : "";
  };
  const pct = (v, d = 1) => Number.isFinite(v) ? `${v.toFixed(d)}%` : "—";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));
  const cookie = name => {
    const p = document.cookie.split("; ").find(x => x.startsWith(`${name}=`));
    return p ? decodeURIComponent(p.slice(name.length + 1)) : null;
  };
  const median = values => {
    const a = values.filter(Number.isFinite).slice().sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  const average = values => {
    const a = values.filter(Number.isFinite);
    return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  };
  const quantile = (a, p) => {
    if (!a.length) return null;
    const i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (i - lo);
  };
  const iqrFilter = values => {
    const a = values.filter(Number.isFinite).slice().sort((x, y) => x - y);
    if (a.length < 4) return { kept: a, removed: [] };
    const q1 = quantile(a, .25), q3 = quantile(a, .75), i = q3 - q1;
    const lo = q1 - 1.5 * i, hi = q3 + 1.5 * i;
    const kept = a.filter(v => v >= lo && v <= hi);
    return { kept: kept.length ? kept : a, removed: a.filter(v => v < lo || v > hi) };
  };

  class StopError extends Error {}
  class SessionError extends Error {}
  const isTerminalError = e => e instanceof StopError || e instanceof SessionError;

  // There is only one active operation, including during pacing and retry delays.
  async function waitForScan(ms) {
    const controller = S.controller = new AbortController();
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, ms);
        controller.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new StopError("Stopped"));
        }, { once: true });
      });
    } finally {
      S.controller = null;
    }
  }

  async function checkpoint(ratio) {
    while (ratio ? S.ratioPaused : S.paused) {
      if (ratio ? S.ratioCancelled : S.cancelled) throw new StopError("Stopped");
      await waitForScan(250);
    }
    if (ratio ? S.ratioCancelled : S.cancelled) throw new StopError("Stopped");
  }

  const coreCheckpoint = () => checkpoint(false);
  const ratioCheckpoint = () => checkpoint(true);

  async function pace(check) {
    await check();
    if (S.requests) await waitForScan(rand(S.settings.minDelay, S.settings.maxDelay));
    if (S.requests && S.requests % S.settings.longPauseEvery === 0) {
      const ms = rand(S.settings.longPauseMin, S.settings.longPauseMax);
      toast(`Cooling down for ${Math.round(ms / 1000)}s…`, "warn");
      await waitForScan(ms);
    }
  }

  function checkSession() {
    if (S.me && cookie("ds_user_id") !== S.me.id) {
      throw new SessionError("The signed-in account changed. Start a new audit.");
    }
  }

  async function readResponse(path) {
    checkSession();
    const csrf = cookie("csrftoken");
    const headers = { accept: "*/*", "x-ig-app-id": APP_ID, "x-requested-with": "XMLHttpRequest" };
    if (csrf) headers["x-csrftoken"] = csrf;
    const controller = S.controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      S.requests++;
      renderRequestCount();
      const res = await fetch(path, { credentials: "same-origin", mode: "same-origin", headers, signal: controller.signal });
      const text = await res.text();
      checkSession();
      return { res, text };
    } catch (e) {
      if (S.cancelled || S.ratioCancelled) throw new StopError("Stopped");
      if (controller.signal.aborted) throw new Error("Instagram request timed out.");
      throw e;
    } finally {
      clearTimeout(timer);
      S.controller = null;
    }
  }

  function parseResponse(res, text) {
    let data;
    try { data = JSON.parse(text); } catch {}
    const reason = [data?.message, data?.error_type, data?.error_title].join(" ");
    if (res.status === 429 || /rate[ _-]?limit|please wait a few minutes|feedback_required/i.test(reason)) {
      throw new SessionError("Instagram limited requests. The scan stopped. Try again later.");
    }
    if (res.status === 401 || res.status === 403 || data?.challenge ||
        /login_required|checkpoint_required|challenge_required/i.test(reason) ||
        (res.ok && /^\s*</.test(text))) {
      throw new SessionError("Instagram requires attention. Check your session before restarting the audit.");
    }
    if (!res.ok || data?.status === "fail") throw new Error(`Instagram rejected the request (HTTP ${res.status}).`);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid response from Instagram.");
    return data;
  }

  async function getJSON(path, { retries = 2, ratio = false } = {}) {
    const check = ratio ? ratioCheckpoint : coreCheckpoint;
    await pace(check);
    for (let attempt = 0; ; attempt++) {
      await check();
      let response;
      try {
        response = await readResponse(path);
      } catch (e) {
        if (isTerminalError(e) || attempt >= retries) throw e;
      }
      await check();
      if (response && (response.res.status < 500 || attempt >= retries)) {
        return parseResponse(response.res, response.text);
      }
      await waitForScan(rand(2500, 5500));
    }
  }

  function user(u) {
    return {
      id: key(u),
      username: String(u?.username ?? ""),
      fullName: String(u?.full_name ?? ""),
      isPrivate: !!u?.is_private,
      isVerified: !!u?.is_verified,
      pic: u?.profile_pic_url || u?.profile_pic_url_hd || "",
      profileFollowers: num(u?.follower_count ?? u?.followers_count, null),
      profileFollowing: num(u?.following_count ?? u?.follows_count, null)
    };
  }

  function post(p) {
    return {
      pk: String(p?.pk ?? p?.id ?? ""),
      code: p?.code || "",
      date: iso(p?.taken_at),
      timestamp: num(p?.taken_at, 0),
      likeCount: p?.like_and_view_counts_disabled ? null : num(p?.like_count, null),
      commentCount: num(p?.comment_count, null),
      likesHidden: !!p?.like_and_view_counts_disabled,
      commentsDisabled: !!p?.comments_disabled,
      coverage: { likes: null, comments: null }
    };
  }

  function phase(name, detail, local = null) {
    const p = PHASES.find(x => x[0] === name);
    if (!p) return;
    const [_, label, start, end] = p;
    const overall = local == null ? start + (end - start) * .12 : start + (end - start) * clamp(local / 100, 0, 1);
    const i = PHASES.findIndex(x => x[0] === name) + 1;
    $("#phase").textContent = `Phase ${i}/5 · ${label}`;
    $("#phaseDetail").textContent = detail + (local == null ? " · total pages unknown" : "");
    $("#globalPct").textContent = `${Math.round(overall)}%`;
    $("#globalBar span").style.width = `${overall}%`;
    $$(".phase").forEach(x => x.classList.toggle("active", x.dataset.phase === name));
  }

  function phaseDone(name, detail) {
    const p = PHASES.find(x => x[0] === name);
    if (!p) return;
    const el = $(`.phase[data-phase="${name}"]`);
    if (el) el.classList.add("done");
    phase(name, detail, 100);
  }

  // Surface an incomplete list rather than silently treating it as the whole audience.
  async function* pages(path, params, field, label, limit) {
    const cursors = new Set();
    const query = new URLSearchParams(params);
    for (let page = 0; page < limit; page++) {
      const data = await getJSON(`${path}?${query}`);
      const batch = data[field];
      if (!Array.isArray(batch)) throw new Error(`Invalid ${label} response. Expected a list of ${field}.`);
      yield batch;

      const min = field === "comments" && (data.next_min_id ?? data.next_min_id_v2);
      const next = min || (data.next_max_id ?? data.next_max_id_v2);
      if (field === "items" && data.more_available === false) return;
      if (!next && !data.more_available && !data.has_more && !data.has_more_comments) return;
      if (!next || !batch.length || cursors.has(String(next))) {
        throw new Error(`Incomplete ${label} list. Instagram did not provide a new page.`);
      }
      cursors.add(String(next));
      query.delete(min ? "max_id" : "min_id");
      query.set(min ? "min_id" : "max_id", next);
    }
    throw new Error(`Incomplete ${label} list. Reached the page limit.`);
  }

  async function relationship(kind, id) {
    const out = new Map();
    const path = `/api/v1/friendships/${encodeURIComponent(id)}/${kind}/`;
    const params = { count: "50", search_surface: "follow_list_page" };
    for await (const batch of pages(path, params, "users", kind, 5000)) {
      for (const raw of batch) {
        const u = user(raw);
        if (!u.id) throw new Error(`Incomplete ${kind} list. An account ID was missing.`);
        out.set(u.id, u);
      }
      liveCounts(kind, out.size);
      phase(kind, `Loaded ${out.size.toLocaleString()} ${kind}`);
    }
    return out;
  }

  async function loadPosts(id, limit) {
    const out = [], seen = new Set();
    const path = `/api/v1/feed/user/${encodeURIComponent(id)}/`;
    for await (const batch of pages(path, { count: "12" }, "items", "posts", 5000)) {
      for (const raw of batch) {
        const p = post(raw);
        if (!p.pk) throw new Error("Incomplete post list. A post ID was missing.");
        if (!seen.has(p.pk)) { seen.add(p.pk); out.push(p); }
        if (limit && out.length >= limit) break;
      }
      liveCounts("posts", out.length);
      phase("posts", `Loaded ${out.length.toLocaleString()} posts`);
      if (limit && out.length >= limit) break;
    }
    return out;
  }

  async function refreshCounts(p) {
    if (!S.settings.refreshCounts) return;
    try {
      const d = await getJSON(`/api/v1/media/${encodeURIComponent(p.pk)}/info/`, { retries: 0 });
      const x = Array.isArray(d.items) ? d.items[0] : null;
      if (!x || typeof x !== "object") throw new Error("Missing post information.");
      p.likesHidden = !!(x.like_and_view_counts_disabled ?? p.likesHidden);
      if (p.likesHidden) p.likeCount = null;
      else if ("like_count" in x) p.likeCount = num(x.like_count);
      if ("comment_count" in x) p.commentCount = num(x.comment_count);
      p.commentsDisabled = !!(x.comments_disabled ?? p.commentsDisabled);
    } catch (e) {
      if (isTerminalError(e)) throw e;
      S.warnings.push(`Could not refresh displayed counts for ${p.code || p.pk}: ${e.message}`);
    }
  }

  function coverage(expected, returned, known = true) {
    if (!known || !Number.isFinite(expected)) return { known: false, expected, returned, pct: null };
    const p = expected === 0 ? 100 : clamp((returned / expected) * 100, 0, 100);
    return { known: true, expected, returned, pct: p, missing: Math.max(0, expected - returned) };
  }

  async function collectInteractions(p, channel) {
    const likes = channel === "likes";
    const expected = likes ? p.likeCount : p.commentCount;
    if (expected === 0) return coverage(0, 0);
    if (!likes && p.commentsDisabled && expected === null) return coverage(null, 0, false);
    const path = `/api/v1/media/${encodeURIComponent(p.pk)}/${likes ? "likers" : "comments"}/`;
    const params = likes ? { count: "200" } : { can_support_threading: "true", permalink_enabled: "false" };
    const seen = new Set();
    const record = raw => {
      const u = user(likes ? raw : raw?.user);
      if (!u.id) return;
      const id = likes ? u.id : String(raw.pk ?? raw.id ?? `${u.id}:${raw.created_at ?? ""}:${raw.text ?? ""}`);
      if (seen.has(id)) return;
      seen.add(id);
      touch(statFor(u), p, likes ? "like" : "comment");
    };
    try {
      for await (const batch of pages(path, params, likes ? "users" : "comments", channel, 1000)) {
        for (const item of batch) {
          record(item);
          if (!likes && Array.isArray(item?.preview_child_comments)) item.preview_child_comments.forEach(record);
        }
      }
    } catch (e) {
      if (isTerminalError(e)) throw e;
      // Keep observations from earlier pages, but do not certify a partial response.
      S.warnings.push(`Could not finish ${channel} for ${p.code || p.pk}: ${e.message}`);
      return coverage(expected, seen.size, false);
    }
    return coverage(expected, seen.size, likes ? !p.likesHidden : !p.commentsDisabled);
  }

  function initStats() {
    S.stats.clear();
    S.other.clear();
    for (const [id, u] of S.followers) {
      S.stats.set(id, {
        ...u,
        followsYou: true,
        youFollow: S.following.has(id),
        mutual: S.following.has(id),
        likes: 0,
        comments: 0,
        liked: new Set(),
        commented: new Set(),
        engaged: new Set(),
        last: ""
      });
    }
  }

  function statFor(u) {
    if (u.id === S.me?.id) return null;
    if (S.stats.has(u.id)) return S.stats.get(u.id);
    if (!u.id || S.followers.has(u.id)) return null;
    if (!S.other.has(u.id)) {
      S.other.set(u.id, {
        ...u,
        followsYou: false,
        youFollow: S.following.has(u.id),
        mutual: false,
        likes: 0,
        comments: 0,
        liked: new Set(),
        commented: new Set(),
        engaged: new Set(),
        last: ""
      });
    }
    return S.other.get(u.id);
  }

  function touch(st, p, type) {
    if (!st) return;
    if (type === "like") { st.likes++; st.liked.add(p.pk); }
    else { st.comments++; st.commented.add(p.pk); }
    st.engaged.add(p.pk);
    if (!st.last || p.date > st.last) st.last = p.date;
  }

  async function scanPost(p, i, total) {
    phase("engagement", `Scanning post ${i + 1}/${total}${p.code ? ` · ${p.code}` : ""}`, Math.round(i / total * 100));
    await refreshCounts(p);
    if (S.settings.likes) p.coverage.likes = await collectInteractions(p, "likes");
    if (S.settings.comments) p.coverage.comments = await collectInteractions(p, "comments");
    await coreCheckpoint();
    phase("engagement", `Completed post ${i + 1}/${total}`, Math.round((i + 1) / total * 100));
    // Empty posts can finish without a network wait. Yield to Stop and Pause.
    if ((i + 1) % 20 === 0) await waitForScan(0);
    if (!i || i + 1 === total || Date.now() - S.lastSummaryAt >= 500) {
      S.lastSummaryAt = Date.now();
      computeCoverage();
      renderSummary();
      renderMetrics();
    }
  }

  function computeCoverage() {
    const channels = ["likes", "comments"].filter(k => S.settings[k]);
    let expected = 0, returned = 0, high = 0, evaluable = 0, incomplete = 0;
    const diagnostics = S.posts.map(post => {
      const valid = channels.map(k => post.coverage[k]).filter(r => r?.known && Number.isFinite(r.pct));
      for (const r of valid) {
        expected += r.expected;
        returned += Math.min(r.expected, r.returned);
      }
      const combined = valid.length && valid.length === channels.length ? average(valid.map(r => r.pct)) : null;
      if (combined != null) {
        evaluable++;
        if (combined >= 90) high++;
        if (combined < 100) incomplete++;
      }
      return { post, combined };
    });
    // The ratio describes known totals only. Unknown posts still count against
    // confidence, and a single-channel scan cannot establish overall inactivity.
    const overall = expected > 0 ? clamp(returned / expected * 100, 0, 100) : null;
    const highPct = S.posts.length ? high / S.posts.length * 100 : null;
    const unknownPosts = S.posts.length - evaluable;
    let level = "low";
    if (channels.length === 2 && overall >= 80 && highPct >= 70) {
      level = !unknownPosts && overall >= 95 && highPct >= 90 ? "high" : "medium";
    }
    S.coverage = { expected, returned, overall, high, evaluable, highPct, incomplete, unknownPosts, level, diagnostics };
    return S.coverage;
  }

  function confidence() {
    const c = S.coverage || computeCoverage();
    return c.level === "high" ? { level:"high", label:"High confidence", pct:c.overall } :
      c.level === "medium" ? { level:"medium", label:"Medium confidence", pct:c.overall } :
      { level:"low", label:"Low confidence", pct:c.overall };
  }

  function computeMetrics() {
    const followers = S.followers.size;
    if (!followers || !S.posts.length) return S.metrics = null;
    const sorted = S.posts.slice().sort((a,b) => b.timestamp - a.timestamp);
    const er = p => Number.isFinite(p.likeCount) && Number.isFinite(p.commentCount) ? (p.likeCount + p.commentCount) / followers * 100 : null;
    const usable = sorted.filter(p => Number.isFinite(p.likeCount) && Number.isFinite(p.commentCount));
    const recent = usable.slice(0, 12), recentER = recent.map(er), f = iqrFilter(recentER);
    const totalInteractions = usable.reduce((n,p) => n + p.likeCount + p.commentCount, 0);
    S.metrics = {
      profileER: median(f.kept),
      all: usable.length ? totalInteractions / (followers * usable.length) * 100 : null,
      avgLikes: average(recent.map(p => p.likeCount)),
      avgComments: average(recent.map(p => p.commentCount)),
      outliers: f.removed.length,
      recent: recent.length,
      usableRecent: recentER.length
    };
    return S.metrics;
  }

  function cacheLoad() {
    if (S.cache) return S.cache;
    S.cache = Object.create(null);
    try {
      const saved = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
      for (const [id, entry] of Object.entries(saved)) {
        if (entry?.id === id && Number.isFinite(entry.followers) && Number.isFinite(entry.following)
            && Number.isFinite(entry.fetchedAt) && Date.now() - entry.fetchedAt <= 7 * 86400000) {
          S.cache[id] = entry;
        }
      }
    } catch { /* Browser storage may be disabled. */ }
    return S.cache;
  }

  function cacheGet(u) { return cacheLoad()[u.id] || null; }
  function cachePut(r) { cacheLoad()[r.id] = r; S.cacheDirty = true; }
  function flushCache() {
    if (!S.cacheDirty) return;
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(S.cache)); }
    catch { S.warnings.push("Profile counts are available for this session only. Browser storage is unavailable."); }
    S.cacheDirty = false;
  }

  function parseCounts(d) {
    for (const u of [d?.user, d?.data?.user, d?.data, d].filter(Boolean)) {
      const followers = num(u?.follower_count ?? u?.followers_count ?? u?.edge_followed_by?.count, null);
      const following = num(u?.following_count ?? u?.follows_count ?? u?.edge_follow?.count, null);
      if (Number.isFinite(followers) && Number.isFinite(following)) return { followers, following };
    }
    return null;
  }

  async function enrich(u) {
    if (S.enrichment.has(u.id)) return S.enrichment.get(u.id);
    const cached = cacheGet(u);
    if (cached) { S.enrichment.set(u.id, cached); return cached; }
    if (Number.isFinite(u.profileFollowers) && Number.isFinite(u.profileFollowing)) {
      const r = { id:u.id, username:u.username, followers:u.profileFollowers, following:u.profileFollowing, fetchedAt:Date.now(), source:"relationship" };
      S.enrichment.set(u.id, r); cachePut(r); return r;
    }
    const paths = [`/api/v1/users/${encodeURIComponent(u.id)}/info/`, `/api/v1/users/web_profile_info/?username=${encodeURIComponent(u.username)}`];
    let last;
    for (const path of paths) {
      try {
        const d = await getJSON(path, { retries:1, ratio:true });
        const c = parseCounts(d);
        if (c) {
          const r = { id:u.id, username:u.username, ...c, fetchedAt:Date.now(), source:path.includes("web_profile") ? "web_profile_info" : "user_info" };
          S.enrichment.set(u.id, r); cachePut(r); return r;
        }
      } catch (e) { if (isTerminalError(e)) throw e; last = e; }
    }
    throw last || new Error("Profile counts unavailable");
  }

  function profile(row) {
    const source = S.following.get(row.id);
    const r = S.enrichment.get(row.id) || cacheGet(row) || {
      followers: source?.profileFollowers, following: source?.profileFollowing
    };
    const followers = num(r?.followers ?? row.profileFollowers, null);
    const following = num(r?.following ?? row.profileFollowing, null);
    const ok = Number.isFinite(followers) && Number.isFinite(following);
    return {
      ...row,
      username: row.username || source?.username || "",
      fullName: row.fullName || source?.fullName || "",
      profileFollowers: followers,
      profileFollowing: following,
      profileAvailable: ok,
      followingToFollowers: ok && followers > 0 ? following / followers : null,
      deltaFollowing: ok ? following - followers : null,
      moreFollowing: ok ? following > followers : false
    };
  }

  function row(st) {
    const total = Math.max(1, S.posts.length), engaged = st.engaged.size;
    const participation = engaged / total * 100;
    const c = confidence();
    const none = st.likes === 0 && st.comments === 0;
    const low = !none && (participation < S.settings.lowPct || engaged <= S.settings.lowPosts);
    let statusKey, status;
    if (none && c.level === "high") [statusKey,status] = ["inactiveHigh","High-confidence inactive"];
    else if (none && c.level === "medium") [statusKey,status] = ["inactiveLikely","Likely inactive"];
    else if (none) [statusKey,status] = ["uncertain","Uncertain · no observed engagement"];
    else if (low) [statusKey,status] = ["low","Low observed engagement"];
    else [statusKey,status] = ["active","Active"];
    return profile({
      id:st.id, username:st.username, fullName:st.fullName, pic:st.pic,
      followsYou:st.followsYou, youFollow:st.youFollow, mutual:st.mutual,
      likes:st.likes, comments:st.comments, likedPosts:st.liked.size, commentedPosts:st.commented.size,
      engagedPosts:engaged, participation, score:st.liked.size + st.commented.size * 3,
      last:st.last, confidence:c.label, confidenceLevel:c.level, confidencePct:c.pct,
      statusKey, status, profileFollowers:st.profileFollowers, profileFollowing:st.profileFollowing
    });
  }

  function allFollowerRows() { return [...S.stats.values()].map(row); }

  function followingRow(u) {
    const st = S.stats.get(u.id) || S.other.get(u.id);
    if (st) return row(st);
    return profile({
      ...u, followsYou:false, youFollow:true, mutual:false,
      likes:0, comments:0, likedPosts:0, commentedPosts:0, engagedPosts:0, participation:0, score:0, last:"",
      confidence:"N/A", confidenceLevel:"na", confidencePct:null, status:"Does not follow you", statusKey:"relationship"
    });
  }

  function rows(tab = S.tab) {
    if (tab === "nonfollowers") return [...S.following.values()].filter(u => !S.followers.has(u.id)).map(followingRow);
    if (tab === "other") return [...S.other.values()].map(row);
    if (tab === "ratioHigher") return [...S.following.values()].map(followingRow).filter(x => x.moreFollowing);
    const followers = allFollowerRows();
    if (tab === "all") return followers;
    if (tab === "fans") return followers.filter(x => !x.youFollow);
    return followers.filter(x => x.statusKey === tab);
  }

  function filteredRows() {
    let out = rows();
    const q = ($("#search")?.value || "").trim().replace(/^@/, "").toLowerCase();
    const mutual = !!$("#mutualOnly")?.checked;
    if (q) out = out.filter(x => x.username.toLowerCase().includes(q) || x.fullName.toLowerCase().includes(q));
    if (mutual) out = out.filter(x => x.mutual);
    out.sort((a,b) => {
      const av = a[S.sortKey], bv = b[S.sortKey];
      if (av == null || bv == null) return (av == null) - (bv == null);
      const n = typeof av === "number" && typeof bv === "number" ? av - bv : String(av ?? "").localeCompare(String(bv ?? ""));
      return S.sortDir === "asc" ? n : -n;
    });
    return out;
  }

  function ratioCandidates(scope) {
    let base;
    if (scope === "allFollowing") return [...S.following.values()];
    else if (scope === "current") base = filteredRows();
    else base = rows(scope);
    const seen = new Set(), out = [];
    for (const r of base) {
      if (!S.following.has(r.id) || seen.has(r.id)) continue;
      seen.add(r.id); out.push(S.following.get(r.id) || r);
    }
    return out;
  }

  async function runRatio() {
    if (S.running || S.ratioRunning || !S.following.size) return toast("Finish the core audit first.", "warn");
    const scope = $("#ratioScope").value;
    const list = ratioCandidates(scope);
    if (!list.length) return toast("No followed accounts in this scope.", "warn");
    S.ratioRunning = true; S.ratioCancelled = false; S.ratioPaused = false;
    controls();
    let failed = 0, cached = 0, done = 0;
    $("#ratioBar span").style.width = "0%";
    $("#ratioPct").textContent = "0%";
    $("#ratioStatus").textContent = "Checking profiles…";
    try {
      for (const u of list) {
        await ratioCheckpoint();
        if (S.enrichment.has(u.id) || cacheGet(u) || (Number.isFinite(u.profileFollowers) && Number.isFinite(u.profileFollowing))) cached++;
        try { await enrich(u); }
        catch (e) { if (isTerminalError(e)) throw e; failed++; }
        await ratioCheckpoint();
        done++;
        const p = done / list.length * 100;
        $("#ratioBar span").style.width = `${p}%`;
        $("#ratioPct").textContent = `${Math.round(p)}%`;
        $("#ratioStatus").textContent = `${done.toLocaleString()} / ${list.length.toLocaleString()} profiles · ${failed} failed · ${cached} reused`;
        if (done % 50 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      await ratioCheckpoint();
      toast(`Ratio analysis finished. ${done - failed} profiles checked, ${failed} unavailable.`, failed ? "warn" : "ok");
    } catch (e) {
      const reason = e instanceof StopError ? "Stopped" : e.message;
      $("#ratioStatus").textContent = `${reason} · ${done} / ${list.length} profiles checked`;
      if (!(e instanceof StopError)) S.warnings.push(reason);
      toast($("#ratioStatus").textContent, "warn");
    } finally {
      flushCache();
      S.ratioRunning = false; S.ratioPaused = false; S.ratioCancelled = false;
      controls(); renderAll();
    }
  }

  function ratioControls() {
    $("#ratioRun").disabled = S.ratioRunning || S.running;
    $("#ratioPause").disabled = !S.ratioRunning;
    $("#ratioStop").disabled = !S.ratioRunning;
    $("#ratioScope").disabled = S.ratioRunning;
    $("#clearCache").disabled = S.ratioRunning;
    if (!S.ratioPaused) $("#ratioPause").textContent = "Pause";
  }

  function readSettings() {
    S.settings.postLimit = Math.max(0, Number($("#postLimit").value || 0));
    S.settings.likes = $("#scanLikes").checked;
    S.settings.comments = $("#scanComments").checked;
    S.settings.refreshCounts = $("#refreshCounts").checked;
    S.settings.lowPct = clamp(Number($("#lowPct").value || 10),0,100);
    S.settings.lowPosts = clamp(Math.floor(Number($("#lowPosts").value || 1)), 0, Number.MAX_SAFE_INTEGER);
  }

  async function run() {
    if (S.running || S.ratioRunning) return;
    if (!$("#scanLikes").checked && !$("#scanComments").checked) return toast("Enable Likes, Comments, or both.", "warn");
    readSettings();
    reset(); S.running = true; controls();
    try {
      const id = cookie("ds_user_id");
      if (!id) throw new Error("No Instagram session user ID found. Log in and refresh Instagram.");
      S.me = { id:String(id) };
      phase("followers","Starting follower scan…");
      S.followers = await relationship("followers", id); phaseDone("followers",`${S.followers.size.toLocaleString()} followers loaded`);
      phase("following","Starting following scan…");
      S.following = await relationship("following", id); phaseDone("following",`${S.following.size.toLocaleString()} following loaded`);
      phase("posts","Loading posts…");
      S.posts = await loadPosts(id, S.settings.postLimit);
      if (!S.posts.length) throw new Error("No posts were returned for this account.");
      phaseDone("posts",`${S.posts.length} posts loaded`);
      initStats(); computeCoverage(); computeMetrics(); renderSummary(); renderMetrics();
      phase("engagement",`Preparing ${S.posts.length} posts…`,0);
      for (let i=0;i<S.posts.length;i++) await scanPost(S.posts[i],i,S.posts.length);
      await coreCheckpoint();
      phaseDone("engagement",`${S.posts.length} posts scanned`);
      phase("scoring","Calculating confidence and metrics…",30);
      computeCoverage(); computeMetrics();
      phase("scoring","Rendering final audit…",75);
      phaseDone("scoring","Audit complete");
      S.running = false; controls(); $("#results").classList.remove("hidden"); $("#ratioCard").classList.remove("hidden"); renderAll();
      if (window.matchMedia("(max-width:1050px), (pointer:coarse)").matches) {
        $(".hero").scrollIntoView({ block:"start" });
      }
      toast("Audit complete.","ok",5000);
    } catch (e) {
      S.running = false; controls();
      $("#phase").textContent = e instanceof StopError ? "Audit stopped" : "Audit interrupted";
      $("#phaseDetail").textContent = e instanceof StopError ? "Start a new audit when ready." : e.message;
      if (!(e instanceof StopError)) { S.warnings.push(e.message); renderWarnings(); toast(e.message,"err",8000); }
      else toast("Scan stopped.","warn");
    }
  }

  function reset() {
    S.cancelled=false; S.paused=false; S.requests=0; S.followers=new Map(); S.following=new Map(); S.posts=[]; S.stats=new Map(); S.other=new Map(); S.warnings=[]; S.coverage=null; S.metrics=null;
    S.enrichment.clear(); S.cache = null; S.me = null;
    S.tab = "all"; S.page = S.postPage = 0; S.sortKey = "participation"; S.sortDir = "desc";
    $("#search").value = ""; $("#mutualOnly").checked = false;
    $("#ratioBar span").style.width = "0%"; $("#ratioPct").textContent = "0%";
    $("#ratioStatus").textContent = "Choose a scope, then analyze.";
    $("#coverageBody").replaceChildren(); $("#tbody").replaceChildren();
    $("#coverageNote").textContent = "Waiting for scan data.";
    $("#postPager").hidden = true;
    renderMetrics(); renderWarnings();
    $$(".phase").forEach(x=>x.classList.remove("active","done"));
    $("#globalBar span").style.width="0%"; $("#globalPct").textContent="0%"; $("#phase").textContent="Phase 1/5 · Followers"; $("#phaseDetail").textContent="Ready";
    $("#results").classList.add("hidden"); $("#ratioCard").classList.add("hidden"); renderSummary(); renderRequestCount();
  }

  function controls() {
    $("#start").disabled = S.running || S.ratioRunning;
    $("#pause").textContent = S.paused ? "Resume" : "Pause";
    $("#pause").disabled = !S.running;
    $("#stop").disabled = !S.running;
    $$('[data-lock]').forEach(x => x.disabled = S.running || S.ratioRunning);
    ratioControls();
  }

  function liveCounts(kind,n) {
    if (kind === "followers") $("#followers").textContent=n.toLocaleString();
    if (kind === "following") $("#following").textContent=n.toLocaleString();
    if (kind === "posts") $("#posts").textContent=n.toLocaleString();
  }

  function renderRequestCount() { if ($("#requests")) $("#requests").textContent=S.requests.toLocaleString(); }

  function renderSummary() {
    $("#followers").textContent=S.followers.size.toLocaleString(); $("#following").textContent=S.following.size.toLocaleString(); $("#posts").textContent=S.posts.length.toLocaleString();
    $("#mutuals").textContent=(S.followers.size&&S.following.size?[...S.followers.keys()].filter(id=>S.following.has(id)).length:0).toLocaleString();
    const counts = { inactiveHigh: 0, uncertain: 0 };
    if (!S.running) for (const st of S.stats.values()) {
      if (st.likes || st.comments) continue;
      if (S.coverage?.level === "high") counts.inactiveHigh++;
      else if (S.coverage?.level === "low") counts.uncertain++;
    }
    $("#inactive").textContent = S.running ? "—" : counts.inactiveHigh.toLocaleString();
    $("#uncertain").textContent = S.running ? "—" : counts.uncertain.toLocaleString();
    $("#coverage").textContent = pct(S.coverage?.overall);
  }

  function renderMetrics() {
    computeMetrics(); const m=S.metrics;
    $("#profileER").textContent=Number.isFinite(m?.profileER)?pct(m.profileER,2):"—";
    $("#allER").textContent=Number.isFinite(m?.all)?pct(m.all,2):"—";
    $("#avgLikes").textContent=Number.isFinite(m?.avgLikes)?Math.round(m.avgLikes).toLocaleString():"—";
    $("#avgComments").textContent=Number.isFinite(m?.avgComments)?m.avgComments.toFixed(1):"—";
    $("#outliers").textContent=m?`${m.outliers} removed`:"—";
    $("#metricNote").textContent=m?`${m.usableRecent} usable recent posts · transparent 1.5×IQR outlier filter`:"Waiting for post data.";
  }

  function renderTabs() {
    const counts = { all:S.stats.size, other:S.other.size, fans:0, nonfollowers:0, ratioHigher:0 };
    for (const st of S.stats.values()) {
      const k = row(st).statusKey;
      counts[k] = (counts[k] || 0) + 1;
      if (!st.youFollow) counts.fans++;
    }
    for (const u of S.following.values()) {
      if (!S.followers.has(u.id)) counts.nonfollowers++;
      if (followingRow(u).moreFollowing) counts.ratioHigher++;
    }
    for (const b of $$(".tab")) {
      const active = S.tab === b.dataset.tab;
      b.classList.toggle("active", active);
      b.setAttribute("aria-pressed", String(active));
      b.querySelector("b").textContent = (counts[b.dataset.tab] || 0).toLocaleString();
    }
  }

  function pageOf(list, key, selector) {
    const pager = $(selector);
    const last = Math.max(0, Math.ceil(list.length / PAGE_SIZE) - 1);
    S[key] = clamp(S[key], 0, last);
    const start = S[key] * PAGE_SIZE;
    pager.hidden = last === 0;
    pager.querySelector("span").textContent = `Page ${S[key] + 1} of ${last + 1}`;
    pager.querySelector("[data-step='-1']").disabled = S[key] === 0;
    pager.querySelector("[data-step='1']").disabled = S[key] === last;
    return list.slice(start, start + PAGE_SIZE);
  }

  function renderTable() {
    const body = $("#tbody"), list = filteredRows();
    $("#resultCount").textContent = `${list.length.toLocaleString()} accounts`;
    $("#copy").disabled = $("#csv").disabled = !list.length;
    const out = pageOf(list, "page", "#accountPager");
    for (const th of $$("th[data-sort]")) {
      const active = S.sortKey === th.dataset.sort;
      th.setAttribute("aria-sort", active ? (S.sortDir === "asc" ? "ascending" : "descending") : "none");
    }
    body.replaceChildren();
    if (!out.length) body.innerHTML = '<tr><td colspan="14">No matches. Try another group or clear your filters.</td></tr>';

    const headings = body.closest("table").querySelectorAll("th");
    for(const r of out){
      const tr=document.createElement("tr");
      tr.innerHTML=`
        <td class="person">${r.pic?`<img alt="" loading="lazy" src="${esc(r.pic)}">`:`<i>${esc((r.username||"?")[0].toUpperCase())}</i>`}<div><a href="/${encodeURIComponent(r.username)}/" target="_blank" rel="noopener noreferrer">@${esc(r.username)}</a><small>${esc(r.fullName)}</small></div></td>
        <td>${r.mutual?"Mutual":r.followsYou?"Follower":"Not following"}</td>
        <td class="n">${r.likes}</td><td class="n">${r.comments}</td><td class="n">${r.engagedPosts}/${S.posts.length}</td><td class="n">${pct(r.participation)}</td>
        <td class="n">${r.score}</td><td>${r.last?new Date(r.last).toLocaleDateString():"—"}</td>
        <td class="n">${Number.isFinite(r.profileFollowers)?r.profileFollowers.toLocaleString():"—"}</td><td class="n">${Number.isFinite(r.profileFollowing)?r.profileFollowing.toLocaleString():"—"}</td>
        <td class="n">${Number.isFinite(r.followingToFollowers)?r.followingToFollowers.toFixed(2)+"×":(r.profileAvailable&&r.profileFollowers===0&&r.profileFollowing>0?"∞":"—")}</td>
        <td class="n">${Number.isFinite(r.deltaFollowing)?(r.deltaFollowing>0?"+":"")+r.deltaFollowing.toLocaleString():"—"}</td>
        <td>${esc(r.confidence)}${Number.isFinite(r.confidencePct)?` · ${r.confidencePct.toFixed(0)}%`:""}</td><td>${esc(r.status)}</td>`;
      headings.forEach((th, i) => { tr.cells[i].dataset.label = th.textContent; });
      body.appendChild(tr);
    }
  }

  function renderCoverage() {
    const c=S.coverage||computeCoverage(), body=$("#coverageBody"); body.innerHTML="";
    const headings = body.closest("table").querySelectorAll("th");
    pageOf(c.diagnostics, "postPage", "#postPager").forEach((d,i)=>{
      const p=d.post,l=p.coverage.likes,m=p.coverage.comments,tr=document.createElement("tr");
      tr.innerHTML=`<td>${S.postPage * PAGE_SIZE + i + 1}</td><td>${p.code?`<a target="_blank" rel="noopener noreferrer" href="/p/${encodeURIComponent(p.code)}/">${esc(p.code)}</a>`:esc(p.pk)}</td><td>${p.date?new Date(p.date).toLocaleDateString():"—"}</td><td class="n">${Number.isFinite(p.likeCount)?p.likeCount.toLocaleString():"—"}</td><td class="n">${l?.returned??"—"}</td><td class="n">${pct(l?.pct)}</td><td class="n">${Number.isFinite(p.commentCount)?p.commentCount.toLocaleString():"—"}</td><td class="n">${m?.returned??"—"}</td><td class="n">${pct(m?.pct)}</td><td class="n">${pct(d.combined)}</td>`;
      headings.forEach((th, i) => { tr.cells[i].dataset.label = th.textContent; });
      body.appendChild(tr);
    });
    $("#coverageNote").textContent=`Known totals covered ${pct(c.overall)} · ${c.high}/${S.posts.length} posts at ≥90% · ${c.unknownPosts} unknown · ${c.level} confidence`;
  }

  function renderWarnings() {
    const box=$("#warnings"), list=$("#warningList"), w=[...S.warnings];
    if (S.coverage?.unknownPosts) w.push(`${S.coverage.unknownPosts} posts have unknown coverage. Their missing totals are excluded from the percentage and lower confidence.`);
    if (S.coverage && (!S.settings.likes || !S.settings.comments)) w.push("One interaction type was skipped. Unobserved accounts remain uncertain.");
    if(S.coverage?.incomplete) w.push(`${S.coverage.incomplete} post(s) have incomplete identity coverage. Missing identities are not treated as proof of inactivity.`);
    if(S.coverage?.level==="low") w.push("Identity coverage confidence is LOW. Treat the Uncertain tab as unknown rather than inactive.");
    box.classList.toggle("hidden",!w.length); list.innerHTML=w.map(x=>`<li>${esc(x)}</li>`).join("");
  }

  function renderRatioStats() {
    const enriched=[...S.following.values()].map(followingRow).filter(x=>x.profileAvailable);
    $("#ratioAnalyzed").textContent=enriched.length.toLocaleString(); $("#ratioHigher").textContent=enriched.filter(x=>x.moreFollowing).length.toLocaleString();
    const scope=$("#ratioScope")?.value||"current", list=S.following.size?ratioCandidates(scope):[];
    $("#ratioEstimate").textContent=S.following.size?`${list.length.toLocaleString()} followed accounts in scope. Cached counts are reused for 7 days.`:"Run the core audit first.";
  }

  function renderAll() {
    computeCoverage();
    renderSummary();
    renderMetrics();
    renderTabs();
    renderTable();
    renderCoverage();
    renderWarnings();
    renderRatioStats();
  }

  function csvEscape(v) {
    let s = String(v ?? "");
    if (typeof v === "string" && /^\s*[=+@-]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function download(name,text,type){ const b=new Blob([text],{type}),u=URL.createObjectURL(b),a=document.createElement("a");a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),1000); }

  function exportCSV(){
    const h=["id","username","full_name","follows_you","you_follow","mutual","observed_likes","observed_comments","engaged_posts","observed_participation_pct","score","last_observed","profile_followers","profile_following","following_to_followers_ratio","following_minus_followers","data_confidence","classification"];
    const lines=filteredRows().map(r=>[r.id,r.username,r.fullName,r.followsYou,r.youFollow,r.mutual,r.likes,r.comments,r.engagedPosts,r.participation.toFixed(2),r.score,r.last,r.profileFollowers??"",r.profileFollowing??"",Number.isFinite(r.followingToFollowers)?r.followingToFollowers.toFixed(4):"",r.deltaFollowing??"",r.confidence,r.status].map(csvEscape).join(","));
    download(`instagram-engagement-audit-v3-${S.tab}.csv`,[h.join(","),...lines].join("\n"),"text/csv;charset=utf-8");
  }

  function jsonReport() {
    const { postLimit, likes, comments, refreshCounts, lowPct, lowPosts } = S.settings;
    const payload={
      meta:{tool:"Instagram Engagement Auditor",version:VERSION,accountId:S.me.id,settings:{postLimit,likes,comments,refreshCounts,lowPct,lowPosts},creator:"@jaetxylor",exportedAt:new Date().toISOString(),requests:S.requests,methodology:{engagementRate:"Profile engagement-rate estimate: per-post (likes+comments)/followers*100; up to 12 recent usable posts; transparent 1.5xIQR outlier filter; median of remaining values.",inactivity:"Zero observed interactions are classified according to identity-response coverage confidence.",profileRatio:"Optional enrichment compares profile following with profile followers for accounts you follow."}},
      profileMetrics:S.metrics,coverage:S.coverage,relationships:{followers:S.followers.size,following:S.following.size,mutuals:[...S.followers.keys()].filter(id=>S.following.has(id)).length},posts:S.posts,followers:allFollowerRows(),followingHigherThanFollowers:rows("ratioHigher"),currentView:filteredRows(),warnings:S.warnings
    };
    const stamp = payload.meta.exportedAt.slice(0,19).replace(/:/g, "-");
    return { name: `instagram-engagement-audit-v3-${stamp}Z.json`, text: JSON.stringify(payload) };
  }

  function exportJSON() {
    const { name, text } = jsonReport();
    download(name, text, "application/json;charset=utf-8");
  }

  function canShareReport() {
    try {
      return Boolean(navigator.share && navigator.canShare?.({
        files: [new File(["{}"], "audit.json", {type:"application/json"})]
      }));
    } catch { return false; }
  }

  // Invoke the system sheet synchronously with the user's tap. A cancelled
  // share is private and must never trigger a fallback download or a retry.
  async function shareReport() {
    try {
      const { name, text } = jsonReport();
      const files = [new File([text], name, { type:"application/json" })];
      if (!navigator.canShare({ files })) throw new Error("File sharing unavailable");
      await navigator.share({ files });
    } catch (error) {
      if (error.name !== "AbortError") toast("Cannot share this file. Use Export JSON to download it.", "warn");
    }
  }

  async function copyNames() {
    try {
      await navigator.clipboard.writeText(filteredRows().map(x => x.username).join("\n"));
      toast("Usernames copied.", "ok");
    } catch { toast("Clipboard unavailable. Use Export CSV to save your results.", "warn"); }
  }

  function toast(msg,type="info",duration=3500){ const d=document.createElement("div");d.className=`toast ${type}`;d.textContent=msg;$("#toasts").appendChild(d);setTimeout(()=>d.remove(),duration); }
  function $(q){ return S.shadow?.querySelector(q)||null; }
  function $$(q){ return [...(S.shadow?.querySelectorAll(q)||[])]; }

  function build(){
    const pager = id => `<div class="pager" id="${id}" hidden><button class="btn" data-step="-1">Previous</button><span aria-live="polite"></span><button class="btn" data-step="1">Next</button></div>`;
    S.host=document.createElement("div");S.host.style.cssText="position:fixed;inset:0;z-index:2147483647";document.documentElement.appendChild(S.host);S.shadow=S.host.attachShadow({mode:"open"});
    const styles = `
      *{box-sizing:border-box}
      button,input,select{font:inherit}
      button{cursor:pointer}
      .app{position:fixed;inset:0;overflow:auto;background:#0b0d11;color:#f5f7fb;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
      .shell{max-width:1550px;margin:auto;padding:18px}
      .top{position:sticky;top:0;z-index:20;margin:-18px -18px 18px;padding:12px 18px;display:flex;justify-content:space-between;align-items:center;background:#0b0d11e8;border-bottom:1px solid #ffffff18;backdrop-filter:blur(14px)}
      h1,h2{margin:0}
      .sub,small{color:#8d96a4}
      .credit a,a{color:#d4b5ff}
      .grid{display:grid;grid-template-columns:284px minmax(0,1fr);gap:16px}
      .card{background:#14171dcc;border:1px solid #ffffff16;border-radius:14px;overflow:hidden}
      .pad{padding:15px}
      .side{position:sticky;top:84px;align-self:start;max-height:calc(100dvh - 100px);overflow:auto}
      .field{display:grid;gap:5px;margin:11px 0}
      .field label{font-size:12px;font-weight:700}
      .row{display:flex;gap:10px;align-items:center}
      .check{display:flex;align-items:center;gap:6px}
      input,select{background:#0e1116;color:#fff;border:1px solid #ffffff1c;border-radius:8px;padding:8px}
      input[type=checkbox]{accent-color:#d946ef}
      .btn{background:#1a1e26;color:#fff;border:1px solid #ffffff20;border-radius:9px;padding:8px 11px;font-weight:700}
      .btn.primary{background:linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045);border:0}
      .btn:disabled{opacity:.4;cursor:not-allowed}
      .actions{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:12px}
      .actions .primary{grid-column:1/-1}
      .main{display:grid;min-width:0;grid-template-columns:minmax(0,1fr);gap:16px}
      .hero,.analytics,.ratio{padding:16px}
      .stats,.metrics{display:grid;grid-template-columns:repeat(7,1fr);gap:8px;margin-top:14px}
      .stats div,.metrics div{padding:10px;background:#0e1116;border:1px solid #ffffff12;border-radius:10px}
      .stats span,.metrics span{display:block;color:#808997;font-size:10px;text-transform:uppercase}
      .stats strong,.metrics strong{font-size:20px}
      .phases{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:14px}
      .phase{padding:8px;border:1px solid #ffffff12;border-radius:8px;color:#77808e}
      .phase.active{color:#fff;border-color:#d946ef66}
      .phase.done{color:#91e3a8;border-color:#43d27544}
      .bar{height:8px;background:#080a0e;border-radius:99px;overflow:hidden;margin-top:10px}
      .bar span{display:block;height:100%;width:0;background:linear-gradient(90deg,#833ab4,#fd1d1d,#fcb045);transition:.2s}
      .status{display:flex;justify-content:space-between;color:#8d96a4;font-size:12px;margin-top:7px}
      .method,.note{margin-top:10px;padding:9px;background:#0e1116;border:1px solid #ffffff12;border-radius:8px;color:#8d96a4;font-size:11px}
      .tabs,.toolbar{display:flex;gap:6px;flex-wrap:wrap;padding:11px;border-bottom:1px solid #ffffff12}
      .tab{border:1px solid #ffffff16;background:#0e1116;color:#a8b0bb;border-radius:999px;padding:6px 9px;font-size:11px}
      .tab.active{color:#fff;background:#d946ef18;border-color:#d946ef66}
      .toolbar input[type=text]{flex:1;min-width:220px}
      .table{overflow:auto;max-height:62vh}
      table{width:100%;min-width:1350px;border-collapse:collapse}
      th,td{padding:9px 10px;border-bottom:1px solid #ffffff10;white-space:nowrap}
      th{position:sticky;top:0;background:#11151b;color:#8992a0;font-size:10px;text-transform:uppercase;cursor:pointer}
      .n{text-align:right}
      th[data-sort=username],.person{min-width:215px}
      .person{display:flex;align-items:center;gap:8px}
      .person img,.person i{flex:none;width:32px;height:32px;border-radius:50%;object-fit:cover;background:#252a34;display:grid;place-items:center}
      .person div{display:grid}
      .person a{color:#fff;font-weight:700;text-decoration:none}
      .warnings{padding:12px;background:#facc1510;color:#dccb7a}
      .hidden{display:none!important}
      .ratioGrid{display:grid;grid-template-columns:1fr auto auto auto;gap:8px;align-items:end}
      .toast{padding:10px 12px;border:1px solid #ffffff22;border-radius:9px;background:#1a1e26}
      .toast.ok{border-color:#43d27555}
      .toast.warn{border-color:#facc1555}
      .toast.err{border-color:#ff565655}
      #toasts{pointer-events:none;position:fixed;right:16px;bottom:16px;display:grid;gap:7px;z-index:50;width:min(400px,calc(100vw - 32px))}
      .app{overscroll-behavior:contain;scroll-padding-top:90px;color-scheme:dark}
      .metrics{grid-template-columns:repeat(auto-fit,minmax(min(130px,100%),1fr))}
      .stats{grid-template-columns:repeat(auto-fit,minmax(min(115px,100%),1fr))}
      .row,.top,.status{flex-wrap:wrap;gap:8px}.top h1{font-size:clamp(17px,3vw,23px)}
      .btn.primary,.bar span{background:linear-gradient(105deg,#7440dc,#bc267a)}
      .stats span,.metrics span,.phase,.sub,small,.note,.method,th,.status{color:#acb4c4}
      .method,.note,.tab{font-size:12px}.btn,.tab{min-height:38px}
      summary{padding:8px 0;color:#d4b5ff;cursor:pointer;font-weight:600}
      .pager:not([hidden]){display:flex;align-items:center;justify-content:center;gap:10px;padding:10px}
      .table{overscroll-behavior-x:contain}.table th:not([data-sort]){cursor:default}
      th[aria-sort=descending]::after{content:" ↓"}th[aria-sort=ascending]::after{content:" ↑"}
      .person{position:sticky;left:0;background:#14171d}.person div{max-width:160px}
      .person a,.person small{overflow:hidden;text-overflow:ellipsis}
      th{z-index:2}th[data-sort=username]{left:0;z-index:3}
      .warnings{overflow-wrap:anywhere;max-height:14em;overflow:auto}
      .field,.row,.toolbar,.ratioGrid{min-width:0}input,select{max-width:100%;min-width:0}
      .toolbar input[type=text]{min-width:min(100%,200px)}
      .btn[hidden]{display:none!important}
      #json{background:#633aaf}
      @media(max-width:1050px),(pointer:coarse){
        .app{
          --safe-top:env(safe-area-inset-top,0px);
          --safe-bottom:env(safe-area-inset-bottom,0px);
          padding:0 env(safe-area-inset-right) var(--safe-bottom) env(safe-area-inset-left);
          scroll-padding-top:calc(78px + var(--safe-top));overflow-wrap:anywhere;
        }
        .shell{padding:12px}.top{margin:-12px -12px 12px;padding:calc(10px + var(--safe-top)) 12px 10px;flex-wrap:nowrap}
        .top h1{font-size:18px}.top .sub{font-size:12px}
        .grid,.main{grid-template-columns:minmax(0,1fr);gap:12px}
        .side{position:static;max-height:none;display:grid;grid-template-columns:1fr 1fr;gap:8px 16px;align-items:center}
        .side h2,.side details,.side .actions,.side .note{grid-column:1/-1}
        .side .field,.side .actions,.side .note,.ratioGrid .field{margin:0}
        .side .row{justify-content:space-around}
        .side>.field:first-of-type{grid-template-columns:auto minmax(0,1fr);align-items:center;gap:12px}
        .side .refresh{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center}
        .side .check{font-size:14px;font-weight:500}
        .side summary{border-top:1px solid #ffffff16;padding:11px 0}
        .side details .field{margin:8px 0}
        .btn,.check,select,input:not([type=checkbox]),.tab,summary,th{min-height:44px;touch-action:manipulation}
        input,select{font-size:16px}input[type=checkbox]{width:18px;height:18px;margin:0}
        .side #pause:disabled,.side #stop:disabled{display:none}
        .side:has(#stop:enabled){position:sticky;top:calc(70px + var(--safe-top));z-index:10;background:#14171d}
        .side:has(#stop:enabled)>:not(.actions),.side:has(#stop:enabled) #start{display:none}
        #pause:enabled,#ratioPause:enabled{background:#432879}
        #stop:enabled,#ratioStop:enabled{background:#522230}
        .hero{display:flex;flex-direction:column;order:-2}
        .stats{order:1;grid-template-columns:repeat(4,minmax(0,1fr))}
        .stats div:last-child{grid-column:span 2}
        .main:has(#results.hidden)>:not(.hero){display:none}
        #results{display:flex;flex-direction:column;order:-1}
        #results .toolbar{order:-1;align-items:center}
        #results .toolbar button{flex:1 1 auto}
        .tabs{flex-wrap:nowrap;overflow-x:auto;overscroll-behavior-x:contain}
        .tab{flex:none;font-size:13px;padding:6px 12px}
        .tab b{margin-left:4px}.tab.active{background:#432879;border-color:#9570ec}
        .ratioGrid{margin-top:10px}#clearCache{margin-top:10px}
        #toasts .toast:not(:last-child){display:none}
        #toasts{left:50%;transform:translateX(-50%);right:auto;bottom:calc(12px + var(--safe-bottom));width:min(400px,75vw)}
        .table{max-height:65vh;max-height:65dvh;min-height:0}
        table,thead,tbody{display:block;min-width:0}
        thead{display:none}
        #results thead{display:block;position:sticky;top:0;z-index:3;background:#101218}
        #results thead tr{display:flex;align-items:center;overflow-x:auto;overscroll-behavior-x:contain}
        #results thead tr::before{content:"Sort";flex:none;padding:0 12px;font-weight:700}
        th[data-sort]{display:flex;align-items:center;position:static;min-width:0;flex:none;font-size:12px;text-transform:none;background:none}
        th[aria-sort]:not([aria-sort=none]){color:#d4b5ff;background:#302443}
        tbody tr{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;padding:12px;border-bottom:1px solid #ffffff20}
        tbody tr:nth-child(even){background:#ffffff04}
        td{white-space:normal;border:0;padding:0;min-width:0}
        td::before{content:attr(data-label);display:block;color:#acb4c4;font-size:11px}
        td.n{text-align:left;font-weight:600}td.n::before{font-weight:400}
        td.person{position:static;background:none;min-width:0;grid-column:1/-3}
        td.person::before{display:none}.person div{min-width:0;max-width:none}
        .person a,.person small{overflow:visible}
        .person a{display:flex;align-items:center;min-height:44px}
        .person small{margin-top:-7px}
        #tbody td:nth-child(2){grid-column:span 2;text-align:right}
        #tbody td:nth-child(n+13){grid-column:span 3}
        #tbody td[colspan]{grid-column:1/-1}
        #coverageBody td:nth-child(n+2):nth-child(-n+3){grid-column:span 2}
        #coverageBody td:last-child{grid-row:1;grid-column:-2/-1}
        #coverageBody a{display:inline-block;min-height:44px}
      }
      @media(max-width:650px){
        .shell{padding:8px}.top{margin:-8px -8px 8px}.grid,.main{gap:8px}
        .top .sub,.top h1 span{display:none}.top h1{font-size:17px}
        .hero,.analytics,.ratio,.pad{padding:12px}h2{font-size:17px}
        .side{grid-template-columns:minmax(0,1fr);gap:4px}
        .side .row{justify-content:flex-start;gap:20px}
        .side .refresh{display:grid;gap:0}
        .side .refresh small{padding-bottom:6px}
        .phases{gap:4px;margin-top:8px}.phase{height:5px;padding:0;background:#343944;border:0}
        .phase b{display:none}.phase.active{background:#a573ff}.phase.done{background:#74d3a1}
        .status,.sub{font-size:13px}.stats,.metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
        .stats div,.metrics div{padding:8px}.stats strong,.metrics strong{font-size:17px}
        .ratioGrid{grid-template-columns:repeat(2,minmax(0,1fr))}
        .ratioGrid .field,#ratioRun{grid-column:1/-1}
        #results .toolbar input[type=text]{flex-basis:100%}
        #resultCount{margin-left:auto}
        #results .toolbar .btn{flex:1 1 45%;padding:8px 5px;font-size:13px}
        #toasts{width:calc(100vw - 32px)}
        tbody tr{grid-template-columns:repeat(3,minmax(0,1fr));gap:9px 6px}
        td.person{grid-column:1/-2}
        #tbody td:nth-child(2){grid-column:span 1}
        #tbody td:nth-child(13){grid-column:span 2}
        #coverageBody td:last-child{grid-row:2}
        .pager:not([hidden]){font-size:13px;gap:6px}
      }
    `;
    S.shadow.innerHTML=`<main class="app"><div class="shell">
      <header class="top"><div><h1><span>Instagram </span>Engagement Auditor<span> V3</span></h1><div class="sub credit">Read-only audit · Created by <a href="/jaetxylor/" target="_blank" rel="noopener noreferrer">@jaetxylor</a></div></div><div><span class="sub">Requests: <b id="requests">0</b></span>
      <button class="btn" id="close">Close</button></div></header>
      <div class="grid">
      <aside class="card pad side">
      <h2>Scan settings</h2>
      <div class="field"><label for="postLimit">Posts to scan</label><select id="postLimit" data-lock><option value="0">All returned posts</option><option value="12" selected>Latest 12</option><option value="24">Latest 24</option><option value="50">Latest 50</option><option value="100">Latest 100</option></select></div><div class="row"><label class="check"><input id="scanLikes" type="checkbox" checked data-lock> Likes</label><label class="check"><input id="scanComments" type="checkbox" checked data-lock> Comments</label></div>
      <div class="field refresh"><label class="check"><input id="refreshCounts" type="checkbox" checked data-lock> Refresh post totals</label><small>Checks displayed counts with one extra read per post.</small></div>
      <details><summary>Low activity thresholds</summary>
      <div class="field"><label for="lowPct">Low participation below (%)</label><input id="lowPct" type="number" value="10" min="0" max="100" data-lock></div>
      <div class="field"><label for="lowPosts">OR engaged posts ≤</label><input id="lowPosts" type="number" value="1" min="0" data-lock></div></details>
      <div class="actions"><button class="btn primary" id="start">Start read-only audit</button>
      <button class="btn" id="pause" disabled>Pause</button>
      <button class="btn" id="stop" disabled>Stop</button></div>
      <div class="note">Read-only. Keep this tab open and your device awake until the scan finishes.</div></aside>
      <section class="main">
      <div class="card hero">
      <h2>Engagement audit</h2>
      <div class="stats"><div><span>Followers</span><strong id="followers">0</strong></div><div><span>Following</span><strong id="following">0</strong></div><div><span>Mutuals</span><strong id="mutuals">0</strong></div><div><span>Posts</span><strong id="posts">0</strong></div><div><span>High-conf inactive</span><strong id="inactive">0</strong></div><div><span>Uncertain</span><strong id="uncertain">0</strong></div><div><span>Coverage · known</span><strong id="coverage">—</strong></div></div>
      <div class="phases">${PHASES.map(p=>`<div class="phase" data-phase="${p[0]}"><b>${p[1]}</b></div>`).join("")}</div>
      <div class="bar" id="globalBar"><span></span></div>
      <div class="status"><b id="phase">Phase 1/5 · Followers</b><span id="globalPct">0%</span></div><div class="sub" role="status" id="phaseDetail">Ready</div></div>
      <div class="card analytics">
      <h2>Profile engagement rate</h2>
      <div class="metrics"><div><span>Profile engagement rate</span><strong id="profileER">—</strong></div><div><span>All scanned avg ER</span><strong id="allER">—</strong></div><div><span>Avg likes · recent 12</span><strong id="avgLikes">—</strong></div><div><span>Avg comments · recent 12</span><strong id="avgComments">—</strong></div><div><span>Outliers</span><strong id="outliers">—</strong></div></div>
      <div class="method">ER per post = (likes + comments) ÷ followers × 100. Uses up to 12 recent usable posts. Reports the median after 1.5×IQR outlier removal.<div id="metricNote"></div></div></div>
      <div class="card ratio hidden" id="ratioCard">
      <h2>Follow-ratio analysis</h2>
      <div class="ratioGrid">
      <div class="field"><label for="ratioScope">Scope</label><select id="ratioScope"><option value="current">Current results/filter</option><option value="inactiveHigh">High-confidence inactive</option><option value="inactiveLikely">Likely inactive</option><option value="uncertain">Uncertain</option><option value="low">Low observed engagement</option><option value="nonfollowers">Not following back</option><option value="allFollowing">All accounts you follow</option></select></div>
      <button class="btn" id="ratioRun">Analyze ratios</button>
      <button class="btn" id="ratioPause" disabled>Pause</button>
      <button class="btn" id="ratioStop" disabled>Stop</button></div>
      <div class="metrics"><div><span>Profiles analyzed</span><strong id="ratioAnalyzed">0</strong></div><div><span>Following &gt; Followers</span><strong id="ratioHigher">0</strong></div></div>
      <div class="bar" id="ratioBar"><span></span></div>
      <div class="status"><span id="ratioStatus">Choose a scope, then analyze.</span><span id="ratioPct">0%</span></div>
      <div class="note" id="ratioEstimate">Run the core audit first.</div>
      <button class="btn" id="clearCache">Clear 7-day ratio cache</button></div>
      <div class="card hidden" id="results"><div class="warnings hidden" id="warnings"><b>Audit notes</b><ul id="warningList"></ul></div>
      <div class="tabs">${[["all","All followers"],["inactiveHigh","High-conf inactive"],["inactiveLikely","Likely inactive"],["uncertain","Uncertain"],["low","Low observed"],["active","Active"],["nonfollowers","Not following back"],["fans","You don't follow"],["other","Other engagers"],["ratioHigher","Following > Followers"]].map(([k,l])=>`<button class="tab" data-tab="${k}">${l} <b>0</b></button>`).join("")}</div>
      <div class="toolbar"><input id="search" type="text" aria-label="Search accounts" placeholder="Search accounts"><label class="check"><input id="mutualOnly" type="checkbox"> Mutuals only</label><span id="resultCount" class="sub">0 accounts</span>
      <button class="btn" id="copy">Copy usernames</button>
      <button class="btn" id="csv">Export CSV</button>
      <button class="btn" id="json">Export JSON</button>
      <button class="btn" id="share" hidden>Share JSON</button></div>
      <div class="table">
      <table><thead><tr><th data-sort="username">Account</th><th data-sort="mutual">Relationship</th><th data-sort="likes">Likes</th><th data-sort="comments">Comments</th><th data-sort="engagedPosts">Posts engaged</th><th data-sort="participation">Participation</th><th data-sort="score">Score</th><th data-sort="last">Last observed</th><th data-sort="profileFollowers">Profile followers</th><th data-sort="profileFollowing">Profile following</th><th data-sort="followingToFollowers">Following/followers</th><th data-sort="deltaFollowing">Δ following</th><th data-sort="confidence">Confidence</th><th data-sort="status">Classification</th></tr></thead>
      <tbody id="tbody"></tbody></table></div>${pager("accountPager")}</div>
      <div class="card">
      <div class="toolbar"><div><b>Per-post identity coverage</b><div class="sub" id="coverageNote">Waiting for scan data.</div></div></div>
      <div class="table">
      <table><thead><tr><th>#</th><th>Post</th><th>Date</th><th>Displayed likes</th><th>Returned likers</th><th>Like coverage</th><th>Displayed comments</th><th>Returned comments</th><th>Comment coverage</th><th>Combined</th></tr></thead>
      <tbody id="coverageBody"></tbody></table></div>${pager("postPager")}</div></section></div></div><div id="toasts" role="status"></div></main>`;

    if ("adoptedStyleSheets" in S.shadow && typeof CSSStyleSheet.prototype.replaceSync === "function") {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(styles);
      S.shadow.adoptedStyleSheets = [sheet];
    } else {
      const style = document.createElement("style");
      style.textContent = styles;
      S.shadow.prepend(style);
    }
    $("#start").onclick = event => { if (event.isTrusted) run(); };
    $("#pause").onclick = () => { S.paused = !S.paused; controls(); };
    $("#stop").onclick = () => { S.cancelled = true; S.paused = false; S.controller?.abort(); };
    $("#close").onclick = destroy;
    function updateView() {
      S.page = 0;
      $("#tbody").closest(".table").scrollTop = 0;
      renderTable();
      renderRatioStats();
    }
    $("#search").oninput = $("#mutualOnly").onchange = updateView;
    $("#copy").onclick = copyNames;
    $("#csv").onclick = exportCSV;
    $("#json").onclick = exportJSON;
    $("#share").hidden = !canShareReport();
    $("#share").onclick = event => { if (event.isTrusted) shareReport(); };
    $("#ratioRun").onclick = event => { if (event.isTrusted) runRatio(); };
    $("#ratioPause").onclick = () => {
      S.ratioPaused = !S.ratioPaused;
      $("#ratioPause").textContent = S.ratioPaused ? "Resume" : "Pause";
    };
    $("#ratioStop").onclick = () => { S.ratioCancelled = true; S.ratioPaused = false; S.controller?.abort(); };
    $("#ratioScope").onchange = renderRatioStats;
    $("#clearCache").onclick = () => {
      S.enrichment.clear(); S.cache = Object.create(null);
      try { localStorage.removeItem(CACHE_KEY); toast("Ratio cache cleared."); }
      catch { toast("Cleared this session. Browser storage is unavailable.", "warn"); }
      renderAll();
    };
    for (const b of $$(".tab")) b.onclick = () => { S.tab = b.dataset.tab; renderTabs(); updateView(); };
    for (const th of $$("th[data-sort]")) {
      th.tabIndex = 0;
      th.onkeydown = e => {
        if (e.key === " " || e.key === "Enter") { e.preventDefault(); th.click(); }
      };
      th.onclick = () => {
        const k = th.dataset.sort;
        if (S.sortKey === k) S.sortDir = S.sortDir === "asc" ? "desc" : "asc";
        else { S.sortKey = k; S.sortDir = ["username", "confidence", "status"].includes(k) ? "asc" : "desc"; }
        updateView();
      };
    }
    for (const [selector, key, render] of [["#accountPager", "page", renderTable], ["#postPager", "postPage", renderCoverage]]) {
      for (const b of $$(selector + " button")) b.onclick = () => {
        S[key] += Number(b.dataset.step);
        render();
        $(selector).previousElementSibling.scrollTop = 0;
      };
    }
    $("#lowPct").onchange = $("#lowPosts").onchange = () => {
      S.settings.lowPct = clamp(Number($("#lowPct").value || 10), 0, 100);
      S.settings.lowPosts = clamp(Math.floor(Number($("#lowPosts").value || 1)), 0, Number.MAX_SAFE_INTEGER);
      if (!$("#results").classList.contains("hidden")) { S.page = 0; renderAll(); }
    };
  }

  function destroy() {
    S.cancelled = S.ratioCancelled = true;
    S.controller?.abort();
    S.host?.remove();
    try { delete window.__IG_ENGAGEMENT_AUDITOR__; } catch {}
  }

  S.destroy=destroy;
  build(); reset(); controls(); renderMetrics(); toast("Instagram Engagement Auditor V3 loaded. Review settings, then start the read-only audit.");
})();
  }
})();

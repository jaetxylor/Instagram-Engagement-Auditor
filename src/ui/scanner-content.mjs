import { getScanPreset } from "../product/scan-presets.mjs";
import { buildAuditOverview } from "../product/view-model.mjs";
import { FILTERS, SORTS, RATIO_SCOPES } from "./account-view.mjs";

export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

export function num(value) {
  return Number.isFinite(value) ? value.toLocaleString() : "—";
}

function pct(value, digits = 1) {
  return Number.isFinite(value) ? `${value.toFixed(digits)}%` : "—";
}

function dateLabel(timestamp) {
  if (!timestamp) return "—";
  const date = new Date(typeof timestamp === "number" ? timestamp * 1000 : timestamp);
  return Number.isNaN(+date) ? "—" : date.toLocaleDateString();
}

function stat(label, value) {
  return `<div class="stat"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
}

function options(items) {
  return items.map(([key, label]) => `<option value="${key}">${esc(label)}</option>`).join("");
}

function presetHtml(id, title) {
  const preset = getScanPreset(id);
  const quick = id === "quick";
  return `<article class="preset ${quick ? "recommended" : ""}">
    <span class="eyebrow">${title}</span><h2>${esc(preset.label)}</h2>
    <p>${quick ? "Start with your latest 12 posts." : "Scan all available posts. This can take longer and make many more requests."}</p>
    <button class="${quick ? "primary" : ""}" data-action="start" data-preset="${id}">Start ${esc(preset.label.toLowerCase())}</button>
  </article>`;
}

export function startScreen() {
  return `<section class="panel hero">
    <span class="eyebrow">Read-only · On this device</span>
    <h1>Who engages with your posts?</h1>
    <p>Compare followers and following with the likes and comments Instagram shows you. Keep this tab open and your screen awake. Switching tabs pauses the scan.</p>
    <div class="presets">
      ${presetHtml("quick", "Recommended")}
      ${presetHtml("deep", "Full history")}
      <article class="preset">
        <span class="eyebrow">Your settings</span><h2>Custom audit</h2>
        <p>Choose the post limit, interaction types and low engagement thresholds.</p>
        <button data-action="custom">Configure</button>
      </article>
    </div>
    <p>Saved progress and profile counts use this browser’s storage. Clear local history to remove them.</p>
  </section>`;
}

function thresholds(config) {
  return `<div class="fields">
    <label>Participation below (%)<input id="custom-low-pct" type="number" inputmode="decimal" min="0" max="100" step="any" value="${esc(config.lowParticipationPercent ?? 10)}"></label>
    <label>Or posts engaged at most<input id="custom-low-posts" type="number" inputmode="numeric" min="0" value="${esc(config.lowEngagedPosts ?? 1)}"></label>
  </div>`;
}

export function customScreen() {
  const config = getScanPreset("custom").configuration;
  return `<section class="panel">
    <span class="eyebrow">Custom audit</span><h1>Scan settings</h1>
    <p>Choose up to 500 recent posts or enter 0 for all available posts.</p>
    <div class="fields">
      <label>Post limit<input id="custom-post-limit" type="number" inputmode="numeric" min="0" max="500" value="${config.postLimit}"></label>
      <div>Interactions<div class="actions">
        <label class="check"><input id="custom-likes" type="checkbox" checked> Likes</label>
        <label class="check"><input id="custom-comments" type="checkbox" checked> Comments</label>
      </div></div>
    </div>
    <label class="check"><input id="custom-refresh" type="checkbox" checked> Refresh post totals</label>
    <small>Checking displayed counts adds one request per post.</small>
    <h3>Low engagement thresholds</h3>
    ${thresholds(config)}
    <div class="actions">
      <button class="primary" data-action="start-custom">Start custom audit</button>
      <button data-action="back">Back</button>
    </div>
  </section>`;
}

function progressBar(percent, label) {
  const value = Math.max(0, Math.min(100, Math.round(percent || 0)));
  return `<progress aria-label="${esc(label)}" max="100" value="${value}"></progress>
    <div class="split"><span>${esc(label)}</span><strong>${value}%</strong></div>`;
}

export function auditProgress(run, progress = run?.progress ?? {}) {
  const { phase = "Preparing", message, completedItems, totalItems, collector } = progress;
  const label = collector ? `Page ${num(collector.page)} · ${num(collector.loaded)} loaded`
    : totalItems > 0 ? `${num(completedItems)} / ${num(totalItems)} posts` : "Overall progress";
  return `<span class="eyebrow">${esc(phase)}</span>
    <h2>${esc(message || "Preparing your audit…")}</h2>
    ${progressBar(progress.percent, label)}
    <div class="stats">
      ${stat("Followers", num(run?.relationships?.followers?.length))}
      ${stat("Following", num(run?.relationships?.following?.length))}
      ${stat("Posts", num(run?.posts?.length))}
      ${stat("Requests / retries", `${num(run?.diagnostics?.requestCount)} / ${num(run?.diagnostics?.retries)}`)}
    </div>`;
}

export function resumeScreen(run, reason) {
  return `<section class="panel">
    <h1>${esc(reason || "Saved audit found")}</h1>
    <p>Resume from the last checkpoint. The current page or post may need to be read again.</p>
    ${auditProgress(run)}
    <div class="actions">
      <button class="primary" data-action="resume">Resume audit</button>
      <button data-action="discard">Start over</button>
    </div>
  </section>`;
}

function engagementSummary(run, engagement, allowReclassify) {
  return `<details>
    <summary>Engagement rates and thresholds</summary>
    <div class="stats">
      ${stat("All posts · average", pct(engagement.allPostsAverageEngagementRate, 2))}
      ${stat("Recent likes · average", num(engagement.averageLikesRecent))}
      ${stat("Recent comments · average", num(engagement.averageCommentsRecent))}
      ${stat("Outliers removed", num(engagement.outliersRemoved))}
    </div>
    <p>Each rate divides likes and comments by followers. The profile rate uses the median of up to 12 recent usable posts after removing outliers with the 1.5 × IQR rule. This audit used ${num(run.metrics?.recentPosts)} recent posts.</p>
    ${allowReclassify ? `<h3>Low engagement thresholds</h3>
      ${thresholds(run.configuration)}
      <button data-action="reclassify" data-lock>Update without rescanning</button>` : ""}
  </details>`;
}

export function resultsScreen(run, share, allowReclassify) {
  const { account, relationships, posts, classifications, auditQuality, diagnostics, engagement } = buildAuditOverview(run);
  return `<section class="panel hero">
    <div class="split">
      <div><span class="eyebrow">Audit complete</span><h2>${account.username ? "@" + esc(account.username) : "Your account"}</h2></div>
      <button data-action="quality">${esc(auditQuality.confidenceLevel)} confidence · ${pct(auditQuality.identityCoveragePercent)} coverage</button>
    </div>
    <p>${num(posts)} posts · ${num(diagnostics.requestCount)} requests · ${num(diagnostics.retries)} retries</p>
    <div class="stats">
      ${stat("Followers", num(relationships.followers))}
      ${stat("Following", num(relationships.following))}
      ${stat("Mutuals", num(relationships.mutuals))}
      ${stat("Profile engagement", pct(engagement.profileEngagementRate, 2))}
      ${stat("Inactive · high", num(classifications.inactiveHighConfidence))}
      ${stat("Likely inactive", num(classifications.inactiveLikely))}
      ${stat("Uncertain", num(classifications.inactiveUncertain))}
      ${stat("Not following back", num(relationships.notFollowingBack))}
    </div>
    ${auditQuality.confidenceLevel !== "high" || diagnostics.warnings.length || diagnostics.errors.length
      ? `<p class="warning">Missing identities can hide real engagement. Check per-post coverage and audit notes before interpreting inactivity.</p>` : ""}
    ${engagementSummary(run, engagement, allowReclassify)}
    <div class="actions">
      <button class="primary" data-action="accounts">View accounts</button>
      <button data-action="show-inactive">View inactive</button>
      <button data-action="show-nonfollowers">Not following back</button>
      <button data-action="scroll-ratio">Analyze follow ratios</button>
      <button data-action="quality">Per-post coverage</button>
    </div>
    <div class="actions">
      <button data-action="export-json" data-lock>Export full JSON</button>
      ${share ? '<button data-action="share-json" data-lock>Share JSON</button>' : ""}
    </div>
    <small>Full JSON includes usernames and comment text across all filters. Share only with people you trust.</small>
  </section>
  <section class="panel" id="ratio">
    <span class="eyebrow">Optional</span><h2>Follow-ratio analysis</h2>
    <p>Compare following and follower counts for accounts you follow. Counts are cached locally for seven days.</p>
    <div class="actions">
      <select id="ratio-scope" aria-label="Accounts to analyze" data-lock>${options(RATIO_SCOPES)}</select>
      <button class="primary" data-action="ratio" data-lock>Analyze ratios</button>
      <button data-action="clear-ratio-cache" data-lock>Clear cache</button>
    </div>
    <small id="ratio-estimate"></small>
    <div id="ratio-progress" role="status"></div>
    <div id="ratio-controls" class="actions"></div>
  </section>
  <section class="panel" id="results">
    <div class="split"><h2>Accounts</h2><span class="count" role="status"></span></div>
    <div class="filters">${FILTERS.map(([id, label]) => `<button class="pill" data-action="filter" data-filter="${id}">${esc(label)} <b></b></button>`).join("")}</div>
    <div class="toolbar">
      <input type="search" id="search" aria-label="Search accounts" placeholder="Search username or name" autocapitalize="none" autocomplete="off" spellcheck="false">
      <div class="sort"><select id="sort" aria-label="Sort by">${options(SORTS)}</select>
        <button data-action="direction" aria-label="Reverse sort order">↑</button></div>
      <label class="check"><input id="mutual-only" type="checkbox"> Mutuals only</label>
    </div>
    <div class="actions">
      <button data-action="export-csv" data-lock>Export filtered CSV</button>
      <button data-action="copy-usernames">Copy usernames</button>
    </div>
    <div class="account-list"></div>
    <button data-action="more">Load more</button>
  </section>
  ${qualityPanel(run, auditQuality, diagnostics)}`;
}

export function ratioProgress({ completed, total, failed, cached, embedded }, message) {
  return `<h3>${esc(message)}</h3>${progressBar(total ? completed / total * 100 : 0,
    `${num(completed)} / ${num(total)} profiles · ${num(failed)} failed · ${num(cached + embedded)} reused`)}`;
}

export function ratioSummary(summary) {
  return `<h3>Ratio analysis complete</h3><div class="stats">
    ${stat("Analyzed", num(summary.total))}
    ${stat("Counts available", num(summary.available))}
    ${stat("Following > followers", num(summary.moreFollowingThanFollowers))}
    ${stat("Cache hits", num(summary.cached))}
    ${stat("Failures", num(summary.failed))}
  </div><button data-action="show-ratios">View accounts following more</button>`;
}

function relation({ mutual, youFollow, followsYou }) {
  if (mutual) return "Mutual";
  if (youFollow) return "You follow";
  return followsYou ? "Follows you" : "Outside network";
}

export function accountHtml(row, expanded) {
  const { id, username, fullName, relationship, followRatio, observed } = row;
  const ratio = followRatio?.followingToFollowers;
  const ratioLabel = ratio === Infinity ? "∞" : Number.isFinite(ratio) ? `${ratio.toFixed(2)}×` : "—";
  const link = /^[a-z0-9_.]{1,30}$/i.test(username) && !/^\.{1,2}$/.test(username)
    ? `<a href="https://www.instagram.com/${esc(username)}/" target="_blank" rel="noopener noreferrer">@${esc(username)}</a>`
    : `<b>@${esc(username || "unknown")}</b>`;
  return `<article class="account">
    <div class="account-main">
      <div class="identity">
        <span class="avatar" aria-hidden="true">${esc((username || "?").slice(0, 1).toUpperCase())}</span>
        <div>${link}<small>${esc(fullName || relation(relationship))}</small></div>
      </div>
      <span class="chip ${esc(row.tone)}">${esc(row.label)}</span>
      <div class="numbers">
        ${stat("Participation", pct(observed?.participationPercent))}
        ${stat("Follow ratio", ratioLabel)}
      </div>
      <button data-action="expand" data-id="${esc(id)}" aria-expanded="${expanded}" aria-label="Details for @${esc(username)}">${expanded ? "−" : "+"}</button>
    </div>
    ${expanded ? detailHtml(row) : ""}
  </article>`;
}

export function detailHtml(row) {
  const { observed, confidence, followRatio } = row;
  return `<div class="account-detail">
    <div class="stats">
      ${stat("Relationship", relation(row.relationship))}
      ${stat("Likes", num(observed?.likes))}
      ${stat("Comments", num(observed?.comments))}
      ${stat("Posts commented on", num(observed?.commentedPosts))}
      ${stat("Posts engaged", `${num(observed?.postsEngaged)} / ${num(observed?.totalPosts)}`)}
      ${stat("Weighted score", num(observed?.weightedScore))}
      ${stat("Last observed", dateLabel(observed?.last))}
      ${stat("Confidence", confidence ? `${confidence.level} · ${pct(confidence.percent)}` : "—")}
      ${stat("Followers", num(row.followerCount))}
      ${stat("Following", num(row.followingCount))}
      ${stat("Following − followers", num(followRatio?.followingMinusFollowers))}
    </div>
    ${confidence?.reasons?.length ? `<p>${esc(confidence.reasons.join(" "))}</p>` : ""}
  </div>`;
}

function qualityPanel(run, quality, diagnostics) {
  const { warnings, errors } = diagnostics;
  const notes = [...quality.confidenceReasons, ...warnings, ...errors];
  return `<section id="quality" class="panel">
    <span class="eyebrow">Audit quality</span><h2>Per-post identity coverage</h2>
    <p>Coverage compares the identities Instagram returned with the totals it displayed. Unknown counts are excluded from the percentage and lower confidence.</p>
    <div class="stats">
      ${stat("Coverage · known", pct(quality.identityCoveragePercent))}
      ${stat("At least 90%", `${num(run.coverage?.highCoveragePosts)} / ${num(run.posts.length)} posts`)}
      ${stat("Incomplete posts", num(quality.incompletePosts))}
      ${stat("Unknown coverage", num(run.coverage?.unknownPosts))}
    </div>
    <h3>Audit notes · ${num(warnings.length)} warnings · ${num(errors.length)} errors</h3>
    <ul>${notes.map(note => `<li>${esc(note?.message ?? note)}</li>`).join("")}</ul>
    <p>Each interaction shows the number returned, the displayed total and coverage.</p>
    <div id="coverage-list"></div>
    <div class="actions" id="post-pages">
      <button data-action="prev-posts">Previous posts</button>
      <span role="status"></span>
      <button data-action="next-posts">Next posts</button>
    </div>
  </section>`;
}

export function postHtml(post, diagnostic, config) {
  function coverage(key, total) {
    if (config?.[key] === false) return "Skipped";
    const unit = post.coverage?.[key];
    return `${num(unit?.returned)} / ${num(unit?.expected ?? total)} · ${pct(unit?.percent)}`;
  }
  const code = post.shortcode || post.code;
  const label = code || post.id;
  const link = code && /^[a-z0-9_-]+$/i.test(code)
    ? `<a href="https://www.instagram.com/p/${esc(code)}/" target="_blank" rel="noopener noreferrer">${esc(code)}</a>`
    : esc(label);
  return `<article class="post">
    <div>${link}<small>${dateLabel(post.timestamp ?? post.takenAt)}</small></div>
    ${stat("Combined", pct(diagnostic?.percent))}
    ${stat("Likes", coverage("likes", post.likeCount))}
    ${stat("Comments", coverage("comments", post.commentCount))}
  </article>`;
}

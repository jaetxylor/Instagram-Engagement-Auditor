import { buildAccountRows } from "../product/view-model.mjs";
import { resolveScanConfiguration } from "../product/scan-presets.mjs";
import { enrichProfileCounts } from "../product/profile-enrichment.mjs";
import { accountRowsToCsv } from "../reporting/csv.mjs";
import { serializeAuditJson } from "../reporting/json.mjs";
import { createProfileCountCache } from "../storage/profile-count-cache.mjs";
import { FILTERS, SORTS, customSettings, selectAccounts, ratioCandidates } from "./account-view.mjs";
import { SCANNER_CSS } from "./scanner-styles.mjs";
import {
  accountHtml, auditProgress, customScreen, detailHtml, esc, num, postHtml,
  ratioProgress, ratioSummary, resultsScreen, resumeScreen, startScreen
} from "./scanner-content.mjs";

const PAGE_SIZE = 100;
const POSTS_PER_PAGE = 25;

export function createBrowserAuditorAppV4({
  runtime, documentRef = globalThis.document, windowRef = globalThis.window,
  mountTarget = documentRef?.documentElement, profileCache = null, onClose
} = {}) {
  if (!runtime) throw new TypeError("A browser audit runtime is required.");
  if (!documentRef || !windowRef || !mountTarget) throw new Error("A browser document is required.");

  const cache = profileCache ?? createProfileCountCache({ windowRef });
  const host = documentRef.createElement("div");
  host.id = "ig-engagement-auditor-v4";
  const shadow = host.attachShadow({ mode: "open" });
  const find = selector => shadow.querySelector(selector);
  const app = documentRef.createElement("dialog");
  app.className = "app";
  app.setAttribute("aria-label", "Instagram Engagement Auditor");
  const state = {
    run: null, saved: null, rows: [], filtered: [], expanded: new Set(),
    controller: null, ratio: null, saving: false, hiddenPause: false, destroyed: false
  };
  let toastTimer;

  function toast(message, error = false) {
    if (state.destroyed) return;
    const el = find(".toast");
    el.classList.toggle("error", error);
    el.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.textContent = ""; }, error ? 6000 : 3000);
  }

  // Only replace full screens at phase transitions. Input, filter and progress
  // changes leave the dialog, scroll position and keyboard focus intact.
  function screen(content, mode) {
    if (state.destroyed) return;
    state.mode = mode;
    find("main").innerHTML = content;
    find("[data-action=new-audit]").hidden = mode !== "results";
    find("[data-action=clear-history]").hidden = mode === "running" || mode === "loading";
    find("#confirm").hidden = true;
    find("#storage").textContent = runtime.checkpointStore?.persistenceWarning || "";
    find("#storage").hidden = !find("#storage").textContent;
    app.scrollTop = 0;
  }

  function home() {
    state.run = state.saved = state.ratio = null;
    state.rows = state.filtered = [];
    state.expanded.clear();
    screen(startScreen(), "start");
  }

  function showError(error) {
    screen(`<section class="panel" role="alert">
      <span class="eyebrow">Audit interrupted</span>
      <h2>${esc(error?.message || error)}</h2>
      <p>Check your Instagram session before continuing. Your last saved checkpoint may be available.</p>
      <button data-action="retry-home">Check saved progress</button>
      <button data-action="back">Return to start</button>
    </section>`, "error");
  }

  async function checkSaved() {
    screen('<section class="panel" role="status">Checking saved audits…</section>', "loading");
    try {
      state.saved = await runtime.findResumableAudit();
      if (state.saved) screen(resumeScreen(state.saved), "resume");
      else home();
    } catch (error) {
      showError(error);
    }
  }

  function stop(paused, hidden = false) {
    const controller = state.controller;
    if (!controller || controller.signal.aborted) return;
    state.hiddenPause = hidden;
    controller.abort(new DOMException(paused ? "Paused" : "Stopped", "AbortError"));
  }

  function pauseIfHidden() {
    if (documentRef.hidden || documentRef.visibilityState === "hidden") stop(true, true);
  }

  function beginScan() {
    if (documentRef.hidden || documentRef.visibilityState === "hidden") {
      throw new Error("Return to this tab before starting a scan.");
    }
    state.hiddenPause = false;
    state.controller = new AbortController();
    return state.controller.signal;
  }

  async function startAudit(configuration, saved = null) {
    if (state.controller || state.saving) return;
    const signal = beginScan();
    state.run = saved;
    state.saved = null;
    screen(`<section class="panel">
      <div id="progress" role="status">${auditProgress(saved)}</div>
      <p>Keep this tab open and your device awake. Hiding the tab pauses the audit.</p>
      <div class="actions">
        <button data-action="pause">Pause</button>
        <button class="danger" data-action="stop">Stop and save</button>
      </div>
    </section>`, "running");
    try {
      state.run = await runtime.runAudit({
        configuration, resume: Boolean(saved), resumeRun: saved, signal,
        onProgress(progress, run) {
          if (signal.aborted || state.destroyed) return;
          state.run = run;
          find("#progress").innerHTML = auditProgress(run, progress);
        }
      });
      if (!state.destroyed) showResults();
    } catch (error) {
      if (state.destroyed) return;
      if (!signal.aborted) return showError(error);
      // A pause must not initiate any new session or network requests.
      const id = state.run?.id;
      state.saved = id ? await runtime.checkpointStore?.get(id).catch(() => null) ?? state.run : null;
      if (!state.saved) {
        home();
        toast("Stopped before the first checkpoint. Start again when ready.");
        return;
      }
      const reason = state.hiddenPause ? "Paused while this tab was hidden"
        : signal.reason?.message === "Paused" ? "Audit paused" : "Audit stopped";
      screen(resumeScreen(state.saved, reason), "resume");
    } finally {
      state.controller = null;
    }
  }

  function readSettings() {
    return customSettings({
      postLimit: find("#custom-post-limit")?.valueAsNumber ?? 0,
      likes: find("#custom-likes")?.checked ?? true,
      comments: find("#custom-comments")?.checked ?? true,
      refreshPostCounts: find("#custom-refresh")?.checked ?? true,
      lowParticipationPercent: find("#custom-low-pct").valueAsNumber,
      lowEngagedPosts: find("#custom-low-posts").valueAsNumber
    });
  }

  function showResults() {
    Object.assign(state, {
      activeFilter: "all", query: "", mutualOnly: false, sort: "status", descending: false,
      visible: PAGE_SIZE, postPage: 0, ratio: null
    });
    screen(resultsScreen(state.run, canShare(), Boolean(runtime.reclassifyAudit)), "results");
    refreshRows();
    renderPosts();
  }

  function refreshRows() {
    state.rows = buildAccountRows(state.run);
    for (const [id, , matches] of FILTERS) {
      find(`[data-filter="${id}"] b`).textContent = num(state.rows.filter(matches).length);
    }
    updateList();
  }

  function updateList() {
    state.filtered = selectAccounts(state.rows, state);
    state.visible = PAGE_SIZE;
    find(".count").textContent = `${num(state.filtered.length)} accounts`;
    for (const button of shadow.querySelectorAll("[data-filter]")) {
      button.setAttribute("aria-pressed", String(button.dataset.filter === state.activeFilter));
    }
    const direction = find("[data-action=direction]");
    direction.textContent = state.descending ? "↓" : "↑";
    direction.setAttribute("aria-label", `Sorted ${state.descending ? "descending" : "ascending"}. Reverse order`);
    find(".account-list").innerHTML = state.filtered.length ? "" : "<p>No accounts match. Try a different group or search.</p>";
    appendRows(0);
    updateEstimate();
  }

  function appendRows(start) {
    const rows = state.filtered.slice(start, state.visible);
    find(".account-list").insertAdjacentHTML("beforeend", rows.map(row => accountHtml(row, state.expanded.has(row.id))).join(""));
    const more = find("[data-action=more]");
    const remaining = state.filtered.length - state.visible;
    more.hidden = remaining <= 0;
    if (!more.hidden) more.textContent = `Load ${num(Math.min(PAGE_SIZE, remaining))} more`;
  }

  function expand(button) {
    const id = button.dataset.id;
    const card = button.closest(".account");
    if (state.expanded.has(id)) {
      state.expanded.delete(id);
      card.querySelector(".account-detail").remove();
    } else {
      state.expanded.add(id);
      card.insertAdjacentHTML("beforeend", detailHtml(state.filtered.find(row => row.id === id)));
    }
    button.setAttribute("aria-expanded", String(state.expanded.has(id)));
    button.textContent = state.expanded.has(id) ? "−" : "+";
  }

  function renderPosts() {
    const { posts, coverage, configuration } = state.run;
    const pages = Math.ceil(posts.length / POSTS_PER_PAGE);
    const start = state.postPage * POSTS_PER_PAGE;
    find("#coverage-list").innerHTML = posts.slice(start, start + POSTS_PER_PAGE)
      .map((post, i) => postHtml(post, coverage?.diagnostics?.[start + i], configuration)).join("") || "<p>No posts available.</p>";
    find("#post-pages").hidden = pages <= 1;
    find("#post-pages span").textContent = `Page ${state.postPage + 1} of ${pages}`;
    find("[data-action=prev-posts]").disabled = state.postPage === 0;
    find("[data-action=next-posts]").disabled = state.postPage >= pages - 1;
  }

  function candidates() {
    return ratioCandidates(state.rows, state.filtered, find("#ratio-scope").value);
  }

  function updateEstimate() {
    if (state.ratio) return;
    const total = candidates().length;
    find("#ratio-estimate").textContent = `${num(total)} followed accounts in scope. Each uncached profile can require an additional request.`;
  }

  function lock(locked) {
    for (const el of shadow.querySelectorAll("[data-lock]")) el.disabled = locked;
    find("#confirm").hidden = true;
  }

  async function reclassify() {
    const { lowParticipationPercent, lowEngagedPosts } = readSettings();
    lock(true);
    state.saving = true;
    try {
      state.run = await runtime.reclassifyAudit({ lowParticipationPercent, lowEngagedPosts });
      if (state.destroyed) return;
      // Only classifications change. Keep the current view and query intact.
      refreshRows();
      toast("Low engagement thresholds updated.");
    } finally {
      state.saving = false;
      lock(false);
    }
  }

  function endRatio() {
    state.ratio = null;
    find("#ratio-controls").replaceChildren();
    lock(false);
    updateEstimate();
  }

  async function runRatio() {
    if (state.controller || state.saving) return;
    const accounts = state.ratio?.accounts ?? candidates();
    if (!accounts.length) throw new Error("No followed accounts are in this scope.");
    const signal = beginScan();
    const ratio = state.ratio ?? {
      accounts, progress: { completed: 0, total: accounts.length, failed: 0, cached: 0, embedded: 0 }
    };
    state.ratio = ratio;
    lock(true);
    find("#ratio-controls").innerHTML = `<button data-action="pause-ratio">Pause</button>
      <button class="danger" data-action="stop-ratio">Stop ratio scan</button>`;
    const status = find("#ratio-progress");
    const update = () => { status.innerHTML = ratioProgress(ratio.progress, "Checking profiles…"); };
    update();
    try {
      // The browser runtime persists the results on completion. Resuming
      // reuses the same selection, including already cached counts.
      const result = await enrichProfileCounts({
        connector: runtime.connector, accounts, cache, signal,
        onProgress(progress) {
          if (signal.aborted || state.destroyed) return;
          ratio.progress = progress;
          update();
        }
      });
      if (state.destroyed) return;
      status.innerHTML = ratioSummary(result.summary);
      endRatio();
      refreshRows();
      if (cache.persistent === false) toast("Profile counts could not be saved to the local cache.", true);
    } catch (error) {
      if (state.destroyed) return;
      const paused = signal.aborted && signal.reason?.message === "Paused";
      const message = paused ? (state.hiddenPause ? "Paused while this tab was hidden" : "Ratio scan paused")
        : signal.aborted ? "Ratio scan stopped" : error?.message || "Could not read profile counts.";
      status.innerHTML = ratioProgress(ratio.progress, message);
      if (paused) {
        find("#ratio-controls").innerHTML = `<button class="primary" data-action="resume-ratio">Resume ratio scan</button>
          <button class="danger" data-action="stop-ratio">Stop ratio scan</button>`;
      } else endRatio();
    } finally {
      state.controller = null;
    }
  }

  function fileName(type) {
    const name = String(state.run.source.accountUsername || "instagram").replace(/[^a-z0-9._-]+/gi, "-").slice(0, 60);
    const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, "-");
    return `${name}-engagement-audit-${stamp}.${type}`;
  }

  function download(type) {
    const json = type === "json";
    const text = json ? serializeAuditJson(state.run) : accountRowsToCsv(state.filtered);
    const blob = new windowRef.Blob([text], { type: json ? "application/json" : "text/csv;charset=utf-8" });
    const url = windowRef.URL.createObjectURL(blob);
    const link = documentRef.createElement("a");
    link.href = url;
    link.download = fileName(type);
    link.hidden = true;
    app.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
      setTimeout(() => windowRef.URL.revokeObjectURL(url), 30000);
    }
  }

  function canShare() {
    const nav = windowRef.navigator;
    try {
      return Boolean(nav.share && nav.canShare?.({
        files: [new windowRef.File(["{}"], "audit.json", { type: "application/json" })]
      }));
    } catch {
      return false;
    }
  }

  async function shareReport() {
    const nav = windowRef.navigator;
    try {
      const files = [new windowRef.File([serializeAuditJson(state.run)], fileName("json"), { type: "application/json" })];
      if (!nav.canShare({ files })) throw new Error("File sharing unavailable");
      await nav.share({ files });
    } catch (error) {
      if (error.name !== "AbortError") toast("Could not share this file. Use Export full JSON to save it.", true);
    }
  }

  async function copyNames() {
    const names = state.filtered.filter(row => row.username).map(row => `@${row.username}`);
    if (!names.length) throw new Error("No usernames in this view.");
    try {
      await windowRef.navigator.clipboard.writeText(names.join("\n"));
      toast(`Copied ${num(names.length)} usernames.`);
    } catch {
      toast("Clipboard unavailable. Use Export filtered CSV to save these accounts.", true);
    }
  }

  async function clearHistory() {
    state.saving = true;
    lock(true);
    try {
      await runtime.clearLocalHistory();
      await cache.clear();
      home();
      toast(cache.persistent === false ? "History cleared. Check browser settings to clear any blocked storage." : "Local audit history and ratio cache cleared.");
    } finally {
      state.saving = false;
      lock(false);
    }
  }

  async function act(button) {
    const { action, preset, filter } = button.dataset;
    switch (action) {
      case "close": return close();
      case "custom": return screen(customScreen(), "custom");
      case "new-audit":
      case "back": return home();
      case "retry-home": return checkSaved();
      case "start": return startAudit(resolveScanConfiguration({ preset }));
      case "start-custom": return startAudit(resolveScanConfiguration({ preset: "custom", overrides: readSettings() }));
      case "resume": return startAudit(state.saved.configuration, state.saved);
      case "discard":
        await runtime.discardAudit(state.saved.id);
        return home();
      case "pause":
      case "pause-ratio": return stop(true);
      case "stop": return stop(false);
      case "filter":
        state.activeFilter = filter;
        return updateList();
      case "direction":
        state.descending = !state.descending;
        return updateList();
      case "expand": return expand(button);
      case "more":
        state.visible += PAGE_SIZE;
        return appendRows(state.visible - PAGE_SIZE);
      case "prev-posts":
      case "next-posts":
        state.postPage += action === "prev-posts" ? -1 : 1;
        renderPosts();
        return find("#coverage-list").scrollIntoView();
      case "quality": return find("#quality").scrollIntoView();
      case "accounts": return find("#results").scrollIntoView();
      case "scroll-ratio": return find("#ratio").scrollIntoView();
      case "export-csv": return download("csv");
      case "export-json": return download("json");
      case "share-json": return shareReport();
      case "copy-usernames": return copyNames();
      case "reclassify": return reclassify();
      case "ratio":
      case "resume-ratio": return runRatio();
      case "stop-ratio":
        if (state.controller) return stop(false);
        find("#ratio-progress").innerHTML = ratioProgress(state.ratio.progress, "Ratio scan stopped");
        return endRatio();
      case "show-inactive":
      case "show-nonfollowers":
      case "show-ratios":
        state.activeFilter = action === "show-ratios" ? "ratioHigher" : action === "show-inactive" ? "inactive" : "nonfollowers";
        state.query = find("#search").value = "";
        state.mutualOnly = find("#mutual-only").checked = false;
        updateList();
        find("[data-filter][aria-pressed=true]").scrollIntoView({ inline: "nearest", block: "nearest" });
        return find("#results").scrollIntoView();
      case "clear-ratio-cache":
        await cache.clear();
        return toast("Ratio cache cleared. Completed audit results remain available.");
      case "clear-history":
        find("#confirm").hidden = false;
        return find("#confirm").scrollIntoView({ block: "nearest" });
      case "cancel-clear": find("#confirm").hidden = true; return;
      case "confirm-clear": return clearHistory();
    }
  }

  function bindInputs() {
    shadow.addEventListener("click", event => {
      const button = event.target.closest?.("button[data-action]");
      if (!event.isTrusted || !button || button.disabled || button.hidden || state.destroyed) return;
      act(button).catch(error => toast(error?.message || String(error), true));
    });
    shadow.addEventListener("input", event => {
      if (event.target.id !== "search") return;
      state.query = event.target.value;
      updateList();
    });
    shadow.addEventListener("change", ({ target }) => {
      if (target.id === "ratio-scope") return updateEstimate();
      if (target.id === "mutual-only") state.mutualOnly = target.checked;
      else if (target.id === "sort") {
        state.sort = target.value;
        state.descending = Boolean(SORTS.find(([id]) => id === state.sort)?.[3]);
      } else return;
      updateList();
    });
    app.addEventListener("cancel", event => {
      event.preventDefault();
      close();
    });
    documentRef.addEventListener("visibilitychange", pauseIfHidden);
    windowRef.addEventListener("pagehide", pauseForPageHide);
  }

  function pauseForPageHide() { stop(true, true); }

  function mount() {
    if (host.isConnected || state.destroyed) return Promise.resolve(api);
    if (windowRef.CSSStyleSheet?.prototype.replaceSync && "adoptedStyleSheets" in shadow) {
      const sheet = new windowRef.CSSStyleSheet();
      sheet.replaceSync(SCANNER_CSS);
      shadow.adoptedStyleSheets = [sheet];
    } else {
      const style = documentRef.createElement("style");
      style.textContent = SCANNER_CSS;
      shadow.appendChild(style);
    }
    app.innerHTML = `<header class="topbar"><div class="shell">
      <div class="brand"><span class="mark" aria-hidden="true"><i></i></span>
        <div><span class="wide">Instagram </span>Engagement Auditor<small>V4 · Read-only</small></div>
      </div>
      <button data-action="new-audit" data-lock hidden>New audit</button>
      <button data-action="close">Close</button>
    </div></header>
    <div class="shell">
      <p class="warning" id="storage" hidden></p>
      <main></main>
      <footer>
        <span>Created by @jaetxylor · Apache-2.0<br>Independent of Instagram and Meta.</span>
        <button data-action="clear-history" data-lock>Clear local history</button>
        <div id="confirm" hidden>
          <p>Remove saved audits and cached profile counts for all accounts in this browser? This cannot be undone.</p>
          <div class="actions">
            <button data-action="cancel-clear">Cancel</button>
            <button class="danger" data-action="confirm-clear">Clear history</button>
          </div>
        </div>
      </footer>
    </div>
    <div class="toast" role="status"></div>`;
    shadow.appendChild(app);
    mountTarget.appendChild(host);
    bindInputs();
    try {
      if (typeof app.showModal === "function") app.showModal();
      else app.setAttribute("open", "");
    } catch (error) {
      destroy();
      throw error;
    }
    return checkSaved().then(() => api);
  }

  function close() {
    if (state.destroyed) return;
    destroy();
    onClose?.();
  }

  function destroy() {
    if (state.destroyed) return;
    state.destroyed = true;
    clearTimeout(toastTimer);
    documentRef.removeEventListener("visibilitychange", pauseIfHidden);
    windowRef.removeEventListener("pagehide", pauseForPageHide);
    stop(false);
    app.close?.();
    host.remove();
  }

  const api = Object.freeze({
    mount, destroy,
    getCurrentRun: () => state.run,
    getFilteredRows: () => state.filtered.slice()
  });
  return api;
}

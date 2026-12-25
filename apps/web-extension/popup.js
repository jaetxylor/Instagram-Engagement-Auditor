(() => {
  "use strict";
  const api = globalThis.browser ?? globalThis.chrome;
  const el = id => document.getElementById(id);
  const launch = el("launch");
  const close = el("close");
  const openInstagram = el("open-instagram");
  let tabId;

  // Safari uses Promises. Invoke callback-style Chrome APIs only once.
  function tabs(method, ...args) {
    if (globalThis.browser) return api.tabs[method](...args);
    return new Promise((resolve, reject) => {
      api.tabs[method](...args, value => {
        const error = api.runtime.lastError;
        if (error) reject(new Error(error.message));
        else resolve(value);
      });
    });
  }

  function status(title, copy) {
    el("status-title").textContent = title;
    el("status-copy").textContent = copy;
  }

  async function message(action) {
    launch.disabled = close.disabled = true;
    try {
      const result = await tabs("sendMessage", tabId, { type: "iga_v4_" + action });
      if (!result?.ok || (action === "launch" && !result.open)) {
        status("Could not open the auditor", result?.error || "Refresh Instagram, then try again.");
        return;
      }
      close.hidden = !result.open;
      launch.textContent = result.open ? "Return to audit" : "Run Engagement Audit";
      if (result.open) {
        status("Auditor is open", "Return to your scan. Closing the auditor stops any active scan.");
        if (action === "launch") globalThis.close?.();
      } else {
        status("Instagram is ready", "Choose what to scan and keep this tab visible while the audit runs.");
      }
    } catch {
      status("Allow access to Instagram", "Allow this extension on Instagram in Safari, reload the tab and try again.");
    } finally {
      launch.disabled = close.disabled = false;
    }
  }

  async function initialize() {
    try {
      const [tab] = await tabs("query", { active: true, currentWindow: true });
      if (!Number.isInteger(tab?.id) || !/^https:\/\/(?:(?:www|m)\.)?instagram\.com(?:\/|$)/i.test(tab.url ?? "")) {
        launch.hidden = true;
        openInstagram.hidden = false;
        status("Open Instagram first", "Sign in on instagram.com in this browser, allow website access and tap the extension again.");
        return;
      }
      tabId = tab.id;
      await message("status");
    } catch {
      status("Could not read this tab", "Open Instagram in a normal browser tab and allow website access for this extension.");
      launch.hidden = true;
      openInstagram.hidden = false;
    }
  }

  async function openTab(reports) {
    try {
      const url = reports ? api.runtime.getURL("index.html") : "https://www.instagram.com/";
      await tabs("create", { url });
      globalThis.close?.();
    } catch {
      status("Could not open a new tab", "Try again in a normal Safari window.");
    }
  }

  launch.addEventListener("click", () => message("launch"));
  close.addEventListener("click", () => message("close"));
  openInstagram.addEventListener("click", () => openTab(false));
  el("reports").addEventListener("click", () => openTab(true));
  initialize();
})();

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
    /* BUNDLED_SCANNER */
  }
})();

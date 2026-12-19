import { createBrowserAuditRuntime } from "./runtime.mjs";
import { createBrowserAuditorAppV4 } from "../ui/browser-app-v4.mjs";

export const AUDITOR_VERSION = "4.0.0";

export function launchBrowserAuditor({
  runtime = null,
  documentRef = globalThis.document,
  windowRef = globalThis.window,
  mountTarget = documentRef?.documentElement,
  runtimeOptions = {}
} = {}) {
  if (!documentRef || !windowRef || !mountTarget) {
    throw new Error("Engagement Auditor requires a browser document.");
  }
  if (windowRef.top !== windowRef || ![
    "https://instagram.com", "https://www.instagram.com", "https://m.instagram.com"
  ].includes(windowRef.location?.origin)) {
    throw new Error("Open Instagram in a signed-in browser tab before launching the auditor.");
  }

  // A second toolbar tap must never abort the ongoing scan.
  const previous = windowRef.__IG_ENGAGEMENT_AUDITOR_V4__;
  if (previous && documentRef.getElementById("ig-engagement-auditor-v4")?.isConnected) return previous;
  previous?.destroy?.();

  let indexedDB;
  try { indexedDB = windowRef.indexedDB ?? null; } catch { indexedDB = null; }
  const resolvedRuntime = runtime ?? createBrowserAuditRuntime({ documentRef, indexedDB, ...runtimeOptions });
  const app = createBrowserAuditorAppV4({
    runtime: resolvedRuntime, documentRef, windowRef, mountTarget,
    onClose: () => handle.destroy()
  });
  let destroyed = false;
  const handle = Object.freeze({
    version: AUDITOR_VERSION,
    runtime: resolvedRuntime,
    app,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (windowRef.__IG_ENGAGEMENT_AUDITOR_V4__ === handle) {
        delete windowRef.__IG_ENGAGEMENT_AUDITOR_V4__;
      }
      app.destroy();
    }
  });
  windowRef.__IG_ENGAGEMENT_AUDITOR_V4__ = handle;
  try {
    app.mount();
  } catch (error) {
    handle.destroy();
    throw error;
  }
  return handle;
}

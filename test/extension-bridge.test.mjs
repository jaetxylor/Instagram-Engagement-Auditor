import test from "node:test";
import assert from "node:assert/strict";
import { registerExtensionMessageBridge } from "../src/extension/content-entry.mjs";

import { launchBrowserAuditor } from "../src/browser/app.mjs";

test("only a top-level, HTTPS Instagram document can launch the scanner", () => {
  const documentRef = { documentElement: {}, getElementById: () => ({ isConnected: true }) };
  for (const origin of ["http://www.instagram.com", "https://instagram.com.evil.org", "https://other.instagram.com", "https://www.instagram.com"]) {
    const windowRef = { location: { origin }, __IG_ENGAGEMENT_AUDITOR_V4__: {} };
    windowRef.top = origin === "https://www.instagram.com" ? {} : windowRef;
    assert.throws(() => launchBrowserAuditor({ documentRef, windowRef }), /signed-in browser tab/);
  }
  for (const host of ["www.instagram.com", "m.instagram.com", "instagram.com"]) {
    const windowRef = { location: { origin: "https://" + host }, __IG_ENGAGEMENT_AUDITOR_V4__: {} };
    windowRef.top = windowRef;
    assert.equal(launchBrowserAuditor({ documentRef, windowRef }), windowRef.__IG_ENGAGEMENT_AUDITOR_V4__);
  }
});

test("extension message bridge registers only when a runtime listener exists", () => {
  let registered = null;
  const api = {
    runtime: {
      onMessage: {
        addListener(listener) { registered = listener; }
      }
    }
  };

  assert.equal(registerExtensionMessageBridge(api), true);
  assert.equal(typeof registered, "function");
  assert.equal(registerExtensionMessageBridge({}), false);
  let response;
  const capture = value => { response = value; };
  registered({ type: "unknown" }, {}, capture);
  assert.equal(response, undefined);
  registered({ type: "iga_v4_status" }, {}, capture);
  assert.deepEqual(response, { ok: true, open: false, version: "4.0.0" });
  registered({ type: "iga_v4_launch" }, {}, capture);
  assert.equal(response.ok, false);
  registered({ type: "iga_v4_close" }, {}, capture);
  assert.deepEqual(response, { ok: true, open: false });
});

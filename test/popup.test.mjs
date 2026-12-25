import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

const code = await readFile(new URL("../apps/web-extension/popup.js", import.meta.url), "utf8");
async function popup({ url = "https://www.instagram.com/", chrome = false, failure = null } = {}) {
  const controls = {};
  const calls = [];
  let closed = 0;
  let open = false;
  const api = {
    runtime: { getURL: page => "safari-web-extension://example/" + page },
    tabs: {
      query: () => [{ id: 0, url }],
      sendMessage(id, { type }) {
        calls.push([id, type]);
        if (failure === "access") throw new Error("access denied");
        if (type === "iga_v4_launch" && failure) return { ok: false, error: "Reload the tab" };
        if (type === "iga_v4_launch") open = true;
        if (type === "iga_v4_close") open = false;
        return { ok: true, open };
      },
      create: ({ url }) => calls.push(url)
    }
  };
  for (const [name, fn] of Object.entries(api.tabs)) {
    api.tabs[name] = chrome ? (...args) => args.pop()(fn(...args)) : async (...args) => fn(...args);
  }
  runInNewContext(code, {
    [chrome ? "chrome" : "browser"]: api,
    document: { getElementById: id => controls[id] ??= { addEventListener(key, fn) { this[key] = fn; } } },
    close: () => closed++
  });
  await setImmediate();
  return { controls, calls, closed: () => closed };
}

test("popup can open offline reports from any tab without messaging a foreign site", async () => {
  for (const url of ["https://www.instagram.com.other.net/", "http://instagram.com/", "about:blank", ""]) {
    const { controls, calls } = await popup({ url });
    assert.equal(controls.launch.hidden, true);
    await controls.reports.click();
    assert.deepEqual(calls, ["safari-web-extension://example/index.html"]);
  }
});

test("each popup action runs once on Safari and callback-style browsers, including tab zero", async () => {
  for (const chrome of [false, true]) {
    const { controls, calls, closed } = await popup({ chrome });
    await controls.launch.click();
    assert.equal(closed(), 1);
    assert.equal(controls.close.hidden, false);
    await controls.close.click();
    assert.equal(controls.close.hidden, true);
    assert.deepEqual(calls, [[0, "iga_v4_status"], [0, "iga_v4_launch"], [0, "iga_v4_close"]]);
  }
});

test("missing site access and unsuccessful launches stay visible and retryable", async () => {
  for (const failure of ["access", "launch"]) {
    const { controls, closed } = await popup({ failure });
    await controls.launch.click();
    assert.equal(closed(), 0);
    assert.equal(controls.launch.disabled, false);
    assert.match(controls["status-title"].textContent, /Allow access|Could not open/);
  }
});

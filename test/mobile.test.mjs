import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Script } from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const bundle = read("mobile/instagram-engagement-auditor.user.js");
const mobile = new Script(bundle);
const sites = ["https://www.instagram.com", "https://instagram.com", "https://m.instagram.com"];

test("the install file is self-contained and uses the current V3 scanner", () => {
  const scanner = read("instagram-engagement-auditor.js").trimEnd();
  const metadata = bundle.split("// ==/UserScript==")[0];
  const version = scanner.match(/const VERSION = "([^"]+)"/)[1];
  assert.equal(metadata.match(/@version\s+(\S+)/)[1], version);
  assert.deepEqual([...metadata.matchAll(/@match\s+(\S+)/g)].map(m => m[1]), sites.map(s => s + "/*"));
  assert.match(metadata, /@grant\s+none/);
  assert.match(metadata, /@inject-into\s+content/);
  assert.match(metadata, /@noframes/);
  assert.doesNotMatch(metadata, /@(?:include|require|resource|connect)\b/);
  assert.doesNotMatch(bundle, /\beval\(|new Function\(|\bGM_xmlhttpRequest\b/);
  assert.ok(bundle.includes(scanner));
  assert.ok(read("index.html").includes('href="./mobile/instagram-engagement-auditor.user.js"'));
});

test("launcher ignores other origins and nested frames before accessing the document", () => {
  const window = {};
  window.top = window;
  for (const origin of ["https://example.org", "https://www.instagram.com.example.org",
    "https://www.instagram.com:444", "http://www.instagram.com", "https://business.instagram.com"]) {
    mobile.runInNewContext({ window, location: { origin } });
  }
  mobile.runInNewContext({ window: { top:window }, location: { origin:sites[0] } });
});

// A DOM stub is enough to establish that loading the file, duplicate mounts,
// and synthetic taps do not read cookies, access storage, or start a scan.
function fixture(origin) {
  const window = {};
  window.top = window;
  let host;
  const launch = {}, dismiss = {};
  const root = { prepend() {}, getElementById: id => ({launch,dismiss})[id] };
  const document = {
    get cookie() { assert.fail("Unexpected cookie read"); },
    getElementById: id => host?.id === id ? host : null,
    createElement: () => ({style:{}, attachShadow: () => root, remove: () => { host = null; }}),
    documentElement: {append(element) { assert.ok(!host); host = element; }}
  };
  const run = () => mobile.runInNewContext({ window, document, location:{origin} });
  return { launch, dismiss, run, mounted: () => Boolean(host) };
}

test("installation is idle, top-level only, dismissible and safe to repeat", () => {
  for (const origin of sites) {
    const page = fixture(origin);
    page.run();
    assert.ok(page.mounted());
    page.run();
    page.launch.onclick({isTrusted:false});
    page.dismiss.onclick();
    assert.ok(!page.mounted());
  }
});

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = path.join(ROOT, "dist/web-extension");
const manifest = JSON.parse(await readFile(path.join(DIR, "manifest.json"), "utf8"));
const content = await readFile(path.join(DIR, "content.js"), "utf8");
const popupHtml = await readFile(path.join(DIR, "popup.html"), "utf8");
const popupJs = await readFile(path.join(DIR, "popup.js"), "utf8");

const failures = [];

if (manifest.manifest_version !== 3) failures.push("WebExtension must use Manifest V3.");
if (manifest.action?.default_popup !== "popup.html") failures.push("Toolbar action must use popup.html.");
if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length !== 1) failures.push("Expected one scoped content script registration.");
if (!manifest.content_scripts?.[0]?.js?.includes("content.js")) failures.push("content.js is not registered in the manifest.");

const allowed = ["https://instagram.com/*", "https://www.instagram.com/*", "https://m.instagram.com/*"];
const registration = manifest.content_scripts?.[0];
if (registration?.all_frames !== false || registration?.run_at !== "document_idle") failures.push("Inject only into the main document at idle.");
for (const hosts of [manifest.host_permissions, registration?.matches]) {
  if (hosts?.length !== allowed.length || allowed.some(h => !hosts.includes(h))) failures.push("Unexpected Instagram host scope.");
}
const pkg = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
if (manifest.version !== pkg.version || !content.includes(`const AUDITOR_VERSION = "${pkg.version}"`)) failures.push("Package, extension and scanner versions must match.");
if (!manifest.icons?.[1024] || !manifest.action?.default_icon?.[32]) failures.push("Missing packaged artwork.");
for (const icons of [manifest.icons, manifest.action?.default_icon]) {
  for (const [size, file] of Object.entries(icons ?? {})) {
    const png = await readFile(path.join(DIR, file));
    if (png.readUInt32BE(16) !== Number(size) || png.readUInt32BE(20) !== Number(size) ||
        png[25] !== (icons === manifest.icons ? 2 : 4)) failures.push(`Incorrect icon size or color format in ${file}.`);
  }
}
const dashboard = await readFile(path.join(DIR, "index.html"), "utf8");
for (const file of ["dashboard.css", "dashboard.mjs", "report.mjs"]) {
  if (!(await readFile(path.join(DIR, file))).length) failures.push(`Missing viewer dependency ${file}.`);
}

for (const permission of manifest.permissions ?? []) {
  if (!["activeTab"].includes(permission)) failures.push(`Unexpected extension permission: ${permission}`);
}

if (/^\s*import\s/m.test(content)) failures.push("Unbundled import remains in content.js.");
if (/^\s*export\s/m.test(content)) failures.push("Unbundled export remains in content.js.");
if (/\beval\s*\(|new\s+Function\s*\(/.test(content) || /\beval\s*\(|new\s+Function\s*\(/.test(popupJs)) failures.push("Extension package contains dynamic code execution.");
if (/davidarroyo/i.test(content + popupHtml + popupJs)) failures.push("Unexpected David Arroyo attribution/reference found.");

const remoteScript = /<script[^>]+src=["']https?:\/\//i;
if (remoteScript.test(popupHtml + dashboard)) failures.push("Popup must not execute remotely hosted JavaScript.");

for (const pattern of [
  /\/api\/v1\/friendships\/[^/]+\/(?:create|destroy)\//i,
  /\/api\/v1\/media\/[^/]+\/(?:like|unlike)\//i,
  /\/api\/v1\/media\/[^/]+\/comments\/add\//i,
  /\/api\/v1\/direct_v2\/threads\/broadcast\//i
]) {
  if (pattern.test(content)) failures.push(`Read-only extension contains forbidden mutation endpoint pattern: ${pattern}`);
}

if (!content.includes("Instagram Engagement Auditor V4 WebExtension content script")) failures.push("Extension content-script banner is missing.");
if (!content.includes("Copyright 2026 @jaetxylor")) failures.push("Creator attribution is missing from content.js.");
if (!content.includes("SPDX-License-Identifier: Apache-2.0")) failures.push("SPDX identifier is missing from content.js.");
if (content.length < 40000) failures.push(`Extension content bundle is unexpectedly small (${content.length} characters).`);

if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Verified dist/web-extension: Manifest V3, Instagram-only host scope, packaged local code, read-only safety (${content.length} content-script characters).`);
}

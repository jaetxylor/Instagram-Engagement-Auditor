import { readFile, writeFile } from "node:fs/promises";

const read = file => readFile(new URL(file, import.meta.url), "utf8");
const [launcher, scanner] = await Promise.all([
  read("../mobile/launcher.js"),
  read("../instagram-engagement-auditor.js")
]);
const output = "../mobile/instagram-engagement-auditor.user.js";
const marker = "    /* BUNDLED_SCANNER */";
if (launcher.split(marker).length !== 2 || !scanner.trim().endsWith("})();")) {
  throw new Error("Expected one launch point and a complete scanner.");
}
// Preserve the exact desktop source inside the click handler, including
// template strings, without evaluation or run-time network dependencies.
const result = launcher.replace(marker, () => scanner.trimEnd());
if (process.argv.includes("--check")) {
  if ((await read(output)) !== result) throw new Error("Regenerate with node scripts/build-mobile.mjs");
} else {
  await writeFile(new URL(output, import.meta.url), result);
}

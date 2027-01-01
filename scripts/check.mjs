import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";

for (const dir of [".", "apps", "archive", "mobile", "scripts", "src", "test"]) {
  for (const file of readdirSync(dir, { recursive: dir !== "." })) {
    if (/\.[cm]?js$/.test(file)) execFileSync(process.execPath, ["--check", path.join(dir, file)], { stdio: "inherit" });
  }
}

execFileSync(process.execPath, ["scripts/build-mobile.mjs", "--check"], { stdio: "inherit" });

"""Run the built Safari content script offline in Apple WebKit on both device families."""

import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CONTENT = ROOT / "dist/web-extension/content.js"
RESULTS = ROOT / "build/simulator-results"


def output(*args):
    return subprocess.check_output(args, text=True, timeout=45).strip()


def device(family):
    sdk = output("xcrun", "--sdk", "iphonesimulator", "--show-sdk-version")
    devices = json.loads(output("xcrun", "simctl", "list", "devices", "available", "-j"))["devices"]
    candidates = []
    for key, entries in devices.items():
        if ".iOS-" not in key:
            continue
        version = tuple(map(int, key.split(".iOS-")[-1].split("-")))
        if version < (17,) or version[:2] > tuple(map(int, sdk.split(".")[:2])):
            continue
        for entry in entries:
            if entry["name"].startswith(family):
                candidates.append((version, entry))
    if not candidates:
        raise RuntimeError(f"No available {family} simulator compatible with SDK {sdk}")
    return max(candidates, key=lambda candidate: candidate[0])


def test(project, family, results):
    version, entry = device(family)
    udid = entry["udid"]
    result = results / f"{family}.xcresult"
    print(f"Testing {entry['name']} on iOS {'.'.join(map(str, version))} ({udid})", flush=True)
    try:
        subprocess.run(["xcrun", "simctl", "bootstatus", udid, "-b"], timeout=150, check=True)
        subprocess.run([
            "xcodebuild", "test", "-project", project, "-scheme", "AuditFixture",
            "-destination", f"platform=iOS Simulator,id={udid}", "-parallel-testing-enabled", "NO",
            "-resultBundlePath", result, "-derivedDataPath", project.parent / "DerivedData",
        ], timeout=360, check=True)
        summary = output("xcrun", "xcresulttool", "get", "test-results", "summary", "--path", result)
        (results / f"{family}.json").write_text(summary + "\n")
        print(summary, flush=True)
        if not json.loads(summary).get("passedTests"):
            raise RuntimeError(f"No successful {family} tests in the result bundle")
    finally:
        if entry["state"] == "Shutdown":
            subprocess.run(["xcrun", "simctl", "shutdown", udid], timeout=30, check=False)


def main():
    RESULTS.mkdir(parents=True, exist_ok=True)
    results = Path(tempfile.mkdtemp(prefix="run-", dir=RESULTS))
    print(f"Test evidence: {results}", flush=True)
    failures = []
    with tempfile.TemporaryDirectory() as temp:
        directory = Path(temp)
        for source in [CONTENT, HERE / "audit.js", HERE / "project.yml", *HERE.glob("*.swift")]:
            shutil.copy(source, directory)
        print("content.js SHA-256", hashlib.sha256(CONTENT.read_bytes()).hexdigest(), flush=True)
        subprocess.run(["xcodegen", "generate"], cwd=directory, timeout=45, check=True)
        for family in ["iPhone", "iPad"]:
            try:
                test(directory / "AuditFixture.xcodeproj", family, results)
            except (RuntimeError, subprocess.SubprocessError) as error:
                print(f"{family} failed: {error}", flush=True)
                failures.append(family)
    if failures:
        raise SystemExit("Simulator tests failed for " + ", ".join(failures))


if __name__ == "__main__":
    main()

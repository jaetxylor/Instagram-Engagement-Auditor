"""Create a reproducible App Store Connect Safari Web Extension Packager input."""
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

source = Path(__file__).resolve().parents[1] / "dist" / "web-extension"
manifest = json.loads((source / "manifest.json").read_text())
members = {
    "manifest.json", "content.js", "popup.js", "popup.html", "popup.css",
    "index.html", "dashboard.css", "dashboard.mjs", "report.mjs", "LICENSE", "NOTICE",
    *manifest["icons"].values(), *manifest["action"]["default_icon"].values(),
}
files = {file.relative_to(source).as_posix() for file in source.rglob("*") if file.is_file()}
if files != members or any(file.is_symlink() for file in source.rglob("*")):
    raise ValueError("Unexpected extension contents. Rebuild from a clean checkout.")
target = source.parent / f"Engagement-Auditor-Safari-{manifest['version']}.zip"
with ZipFile(target, "w") as archive:
    for name in sorted(members):
        entry = ZipInfo(name, (2026, 1, 1, 0, 0, 0))
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (source / name).read_bytes(), compress_type=ZIP_DEFLATED, compresslevel=9)
with ZipFile(target) as archive:
    if archive.testzip() or set(archive.namelist()) != members:
        raise ValueError("ZIP validation failed")
    for name in members:
        if archive.read(name) != (source / name).read_bytes():
            raise ValueError(f"Unexpected member contents for {name}")
print(f"{target.name}  {len(members)} files  SHA256 {hashlib.sha256(target.read_bytes()).hexdigest()}")

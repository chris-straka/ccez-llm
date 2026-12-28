"""Publish LLM in two stages. Only the Android job publishes the release."""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from tempfile import TemporaryDirectory


def gh(*args):
    return subprocess.check_output(["gh", "release", *args], text=True)


def read_release(*args):
    # Release queries can briefly fail just after a draft or asset is created.
    for attempt in range(3):
        try:
            return gh(*args)
        except subprocess.CalledProcessError:
            if attempt == 2:
                raise
            time.sleep(3)


def releases():
    fields = "tagName,isDraft,isLatest,isPrerelease"
    rows = json.loads(read_release("list", "--limit", "100", "--json", fields))
    return {row["tagName"]: row for row in rows}


def version(tag):
    match = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", tag)
    return tuple(map(int, match.groups())) if match else ()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def upload(tag, files):
    """A successful upload can take a moment to appear in the release API."""
    expected = {p.name: "sha256:" + digest(p) for p in files}
    gh("upload", tag, *files, "--clobber")
    for attempt in range(3):
        if attempt:
            time.sleep(5)
        try:
            assets = json.loads(gh("view", tag, "--json", "assets"))["assets"]
        except subprocess.CalledProcessError:
            continue
        found = {a["name"]: a["digest"] for a in assets if a["state"] == "uploaded"}
        if expected.items() <= found.items():
            print(f"Verified {tag}", *expected)
            return
    raise RuntimeError(f"Could not verify uploaded files for {tag}: {list(expected)}")


def download_manifest(tag, directory):
    read_release(
        "download", tag, "--pattern", "latest.json", "--dir", directory, "--clobber"
    )
    return directory / "latest.json"


def android(tag, out):
    rows = releases()
    if tag in rows and not rows[tag]["isDraft"]:
        # A rerun after a desktop failure must never hide or replace a live APK.
        print(f"{tag} already published")
        return

    apk = Path("bundles/CcezLLM-android-arm64.apk")
    checksum = out / f"{apk.name}.sha256"
    checksum.write_text(f"{digest(apk)}  {apk.name}\n")
    files = [apk, checksum]

    previous = next((t for t, row in rows.items() if row["isLatest"]), None)
    if previous:
        # Its URLs point at the previous tag, so existing Macs can still update.
        try:
            files.append(download_manifest(previous, out))
        except subprocess.CalledProcessError:
            print(f"::warning::No desktop manifest available from {previous}")

    if tag not in rows:
        gh(
            "create",
            tag,
            "--draft",
            "--verify-tag",
            "--title",
            f"LLM {tag}",
        )
    upload(tag, files)
    # A slow build of an older tag must not move the latest release backwards.
    flags = []
    if previous and version(tag) and version(previous):
        flags.append("--latest=" + str(version(tag) > version(previous)).lower())
    gh("edit", tag, "--draft=false", *flags)
    if json.loads(read_release("view", tag, "--json", "isDraft"))["isDraft"]:
        raise RuntimeError(f"{tag} is still a draft")


# The two Mac targets produce identically named updater archives. Match by
# workflow artifact and suffix so an Intel build cannot replace an ARM build.
# Each updater bundle also requires a signature. DMGs are first installs.
DESKTOP = [
    ("macos-aarch64", "_aarch64.dmg", "macos-apple-silicon.dmg", ()),
    ("macos-x86_64", "_x64.dmg", "macos-intel.dmg", ()),
    (
        "macos-aarch64",
        "LLM.app.tar.gz",
        "macos-apple-silicon.app.tar.gz",
        ("darwin-aarch64", "darwin-aarch64-app"),
    ),
    (
        "macos-x86_64",
        "LLM.app.tar.gz",
        "macos-intel.app.tar.gz",
        ("darwin-x86_64", "darwin-x86_64-app"),
    ),
    (
        "windows-x64",
        "-setup.exe",
        "windows-x64-setup.exe",
        ("windows-x86_64", "windows-x86_64-nsis"),
    ),
    (
        "windows-arm64",
        "-setup.exe",
        "windows-arm64-setup.exe",
        ("windows-aarch64", "windows-aarch64-nsis"),
    ),
    (
        "linux-x64",
        ".AppImage",
        "linux-x64.AppImage",
        ("linux-x86_64", "linux-x86_64-appimage"),
    ),
    ("linux-x64", ".deb", "linux-x64.deb", ("linux-x86_64-deb",)),
]


def desktop(tag, out):
    assets = json.loads(read_release("view", tag, "--json", "assets"))["assets"]
    backup = None
    if any(a["name"] == "latest.json" for a in assets):
        backup = download_manifest(tag, out / "previous")
        if json.loads(backup.read_text())["version"] == tag[1:]:
            print(f"Desktop updates for {tag} already published")
            return

    files = []
    platforms = {}
    repo = os.environ["GITHUB_REPOSITORY"]
    for leg, suffix, name, keys in DESKTOP:
        directory = Path("bundles") / f"bundle-{leg}"
        matches = list(directory.rglob(f"*{suffix}"))
        if len(matches) != 1:
            raise ValueError(f"Expected one {suffix} in {directory}, got {matches}")
        source = matches[0]
        dest = out / f"CcezLLM-{name}"
        files.append(shutil.copyfile(source, dest))
        if not keys:
            continue
        sig = shutil.copyfile(
            source.with_name(source.name + ".sig"), out / (dest.name + ".sig")
        )
        files.append(sig)
        signature = sig.read_text().strip()
        if not signature:
            raise ValueError(f"Empty signature for {dest.name}")
        # The updater needs public release URLs, never GitHub API asset IDs.
        entry = {
            "signature": signature,
            "url": f"https://github.com/{repo}/releases/download/{tag}/{dest.name}",
        }
        for key in keys:
            platforms[key] = entry

    manifest = out / "latest.json"
    manifest.write_text(
        json.dumps(
            {
                "version": tag[1:],
                "notes": "",
                "pub_date": datetime.now(timezone.utc).strftime(
                    "%Y-%m-%dT%H:%M:%S.000Z"
                ),
                "platforms": platforms,
            },
            indent=2,
        )
    )
    upload(tag, files)
    # gh --clobber removes the old file first. Restore it if the switch fails.
    try:
        upload(tag, [manifest])
        published = download_manifest(tag, out / "published")
        if published.read_bytes() != manifest.read_bytes():
            raise RuntimeError("Desktop updater manifest did not round-trip")
    except Exception:
        if backup:
            upload(tag, [backup])
        raise


def prune(tag, out):
    rows = releases()
    if not rows.get(tag, {}).get("isLatest"):
        return
    # Only numbered app releases. The dictionaries prerelease is live data.
    older = sorted(
        (
            t
            for t, row in rows.items()
            if version(t)
            and not row["isDraft"]
            and not row["isPrerelease"]
            and version(t) < version(tag)
        ),
        key=version,
        reverse=True,
    )
    if len(older) < 2:
        return
    # The previous Android release can still point to an earlier desktop build.
    rollback = download_manifest(older[0], out)
    desktop_tag = "v" + json.loads(rollback.read_text())["version"]
    for old in older[1:]:
        if old != desktop_tag:
            print("Deleting old release", old)
            gh("delete", old, "--cleanup-tag", "-y")


if __name__ == "__main__":
    job = {"android": android, "desktop": desktop, "prune": prune}[sys.argv[1]]
    tag = os.environ["GITHUB_REF_NAME"]
    with TemporaryDirectory() as directory:
        job(tag, Path(directory))

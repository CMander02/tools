#!/usr/bin/env python3
"""Link local skill collections, or install a snapshot with --mode copy."""

import argparse
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
MARKET = "cmander-skills"
CODEX = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex").expanduser()
AGY = Path(os.environ.get("ANTIGRAVITY_CONFIG_DIR") or Path.home() / ".gemini/config").expanduser()


def is_link(path: Path) -> bool:
    if path.is_symlink():
        return True
    return os.name == "nt" and path.lstat().st_reparse_tag == stat.IO_REPARSE_TAG_MOUNT_POINT


def link_directory(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if os.name == "nt":
        # A directory junction needs neither administrator rights nor Developer Mode.
        subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
             "$ErrorActionPreference = 'Stop'; "
             "New-Item -ItemType Junction -Path $env:LINK_DEST -Target $env:LINK_SRC | Out-Null"],
            env={**os.environ, "LINK_DEST": str(dest), "LINK_SRC": str(src)},
            check=True,
        )
    else:
        dest.symlink_to(src, target_is_directory=True)
    print(f"Linked {dest} -> {src}")


def remove_link(path: Path) -> None:
    if path.is_symlink():
        path.unlink()
    else:
        path.rmdir()  # Windows junction, never recurse into its target.
    print(f"Unlinked {path}")


def copy_plugin(src: Path, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    ignore = shutil.ignore_patterns(
        "node_modules", "dist", "zhihu_profile", "cookies.json", ".env", ".env.*",
        ".DS_Store", "__pycache__", "*.log",
    )
    with tempfile.TemporaryDirectory(dir=dest.parent.parent) as tmp:
        staged = Path(tmp) / src.name
        shutil.copytree(src, staged, ignore=ignore)
        if dest.exists():
            backup = Path(tempfile.mkdtemp(prefix=f"{dest.name}-backup-", dir=dest.parent.parent))
            dest.rename(backup / dest.name)
            print(f"Previous copy saved at {backup / dest.name}")
            try:
                staged.rename(dest)
            except OSError:
                (backup / dest.name).rename(dest)
                raise
        else:
            staged.rename(dest)
    print(f"Copied {src} -> {dest}")


def main() -> int:
    manifest = json.loads((ROOT / ".agents/plugins/marketplace.json").read_text(encoding="utf-8"))
    names = [p["name"] for p in manifest["plugins"]]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plugins", nargs="+", choices=names)
    parser.add_argument("--target", choices=("all", "codex", "antigravity"), default="all")
    parser.add_argument("--mode", choices=("link", "unlink", "copy"), default="link")
    args = parser.parse_args()
    plugins = list(dict.fromkeys(args.plugins))
    codex = shutil.which("codex")
    use_codex = args.target == "codex" or (args.target == "all" and codex is not None)
    use_agy = args.target == "antigravity" or (
        args.target == "all" and (os.environ.get("ANTIGRAVITY_CONFIG_DIR") or AGY.parent.is_dir())
    )
    if not use_codex and not use_agy:
        parser.error("no client detected, specify --target codex or --target antigravity")

    # Check all clients and names before making changes. Never replace independent skills.
    plans = []
    for name in plugins:
        src = ROOT / "plugins" / name
        if not (src / "plugin.json").is_file() or not (src / "skills").is_dir():
            parser.error(f"incomplete plugin: {src}")
        if use_codex:
            dest = CODEX / "skills" / f"cmander-{name}"
            plans.append((src / "skills", dest, [CODEX / "skills", Path.home() / ".agents/skills"]))
        if use_agy:
            plans.append((src, AGY / "plugins" / name, [AGY / "skills"]))

    pending = []
    for src, dest, standalone in plans:
        exists = os.path.lexists(dest)
        if exists:
            if is_link(dest):
                if dest.resolve() != src or args.mode == "copy":
                    parser.error(f"conflicting link: {dest} -> {dest.resolve()}")
            elif args.mode != "copy" or dest.parent != AGY / "plugins" or not (dest / "plugin.json").is_file():
                parser.error(f"refusing to replace {dest}")
            elif json.loads((dest / "plugin.json").read_text(encoding="utf-8")).get("name") != dest.name:
                parser.error(f"unexpected plugin in {dest}")
        if args.mode == "unlink":
            if exists:
                pending.append((src, dest))
            continue
        for skill in (src if src.name == "skills" else src / "skills").glob("*/SKILL.md"):
            for parent in standalone:
                other = parent / skill.parent.name
                if (other / "SKILL.md").is_file():
                    parser.error(f"standalone skill already present: {other}. Move it outside the skills directory first.")
        if args.mode == "copy" or not exists:
            pending.append((src, dest))
        else:
            print(f"Already linked: {dest}")

    if use_codex and args.mode != "unlink":
        if not codex:
            parser.error("Codex CLI was not found on PATH")
        CODEX.mkdir(parents=True, exist_ok=True)
        if args.mode == "copy":
            # Codex copies the entire local plugin, including Git-ignored browser data.
            if "web" in plugins:
                zhihu = ROOT / "plugins/web/tools/zhihu-fetch"
                for private in ("zhihu_profile", "cookies.json"):
                    if os.path.lexists(zhihu / private):
                        parser.error(f"Codex would copy {zhihu / private}. Use link mode or a clean checkout.")
            subprocess.run([codex, "plugin", "marketplace", "add", str(ROOT)], check=True)
            for name in plugins:
                subprocess.run([codex, "plugin", "add", f"{name}@{MARKET}"], check=True)
        else:
            result = subprocess.run(
                [codex, "plugin", "list", "--marketplace", MARKET, "--json"],
                check=True, stdout=subprocess.PIPE, encoding="utf-8",
            )
            for item in json.loads(result.stdout)["installed"]:
                if item["name"] in plugins and item["enabled"]:
                    parser.error(f"{item['pluginId']} is enabled. Disable that copy before linking.")

    for src, dest in pending:
        if args.mode == "unlink":
            remove_link(dest)
        elif args.mode == "link":
            link_directory(src, dest)
        elif dest.parent == AGY / "plugins":
            copy_plugin(src, dest)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except subprocess.CalledProcessError as exc:
        raise SystemExit(exc.returncode)
    except (OSError, ValueError, KeyError) as exc:
        sys.exit(f"Installation failed: {exc}")

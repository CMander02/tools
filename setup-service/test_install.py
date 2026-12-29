"""Run with python setup-service/test_install.py. Uses isolated homes and a local Codex stub."""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


def entrypoints():
    yield "python", [sys.executable, "setup-service/install.py"]
    if os.name == "nt":
        bash = Path(os.environ["ProgramFiles"]) / "Git/bin/bash.exe"
        bash = str(bash) if bash.exists() else None
    else:
        bash = shutil.which("bash")
    if bash:
        yield "bash", [bash, "setup-service/install.sh"]
    if shutil.which("pwsh"):
        yield "pwsh", ["pwsh", "-NoProfile", "-File", "setup-service/install.ps1"]


class InstallerTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix="skill install ")
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        self.repo = base / "repo with spaces"
        self.home = base / "test home"
        self.codex = self.home / ".codex"
        self.agy = self.home / "custom agy"
        self.skills = self.codex / "skills"
        self.plugins = self.agy / "plugins"
        self.codex.mkdir(parents=True)
        shutil.copytree(ROOT / "setup-service", self.repo / "setup-service")
        shutil.copytree(ROOT / ".agents/plugins", self.repo / ".agents/plugins")
        shutil.copytree(ROOT / "plugins", self.repo / "plugins",
                        ignore=shutil.ignore_patterns("node_modules", "dist", "zhihu_profile",
                                                     "cookies.json", ".env*", "*.log", "__pycache__"))
        stub = base / ("codex.cmd" if os.name == "nt" else "codex")
        if os.name == "nt":
            stub.write_text('@echo off\nif "%2"=="%FAIL_ON%" exit /b 37\n'
                            'if "%2"=="list" type "%CODEX_HOME%\\list.json"\nexit /b 0\n')
        else:
            stub.write_text('#!/bin/sh\nif [ "$2" = "$FAIL_ON" ]; then exit 37; fi\n'
                            'if [ "$2" = list ]; then cat "$CODEX_HOME/list.json"; fi\n')
            stub.chmod(0o755)
        self.state = self.codex / "list.json"
        self.state.write_text('{"installed":[]}')
        self.env = dict(os.environ, PATH=str(base) + os.pathsep + os.environ["PATH"],
                        USERPROFILE=str(self.home), HOME=str(self.home), CODEX_HOME=str(self.codex),
                        ANTIGRAVITY_CONFIG_DIR=str(self.agy), PYTHONUTF8="1")

    def run_entry(self, entry, *args, status=0, fail=""):
        result = subprocess.run([*entry, *args], cwd=self.repo, env=dict(self.env, FAIL_ON=fail),
                                capture_output=True, text=True, encoding="utf-8", errors="replace")
        self.assertEqual(result.returncode, status, result.stdout + result.stderr)

    def test_entrypoints(self):
        for shell, entry in entrypoints():
            with self.subTest(shell=shell):
                self.run_entry(entry, "web", "unknown", status=2)
                self.run_entry(entry, "--target=all", "web", fail="list", status=37)
                for op in ("marketplace", "add"):
                    self.run_entry(entry, "--mode", "copy", "web", fail=op, status=37)
                self.assertFalse((self.plugins / "web").exists())
                self.assertFalse((self.skills / "cmander-web").exists())
                self.run_entry(entry, "web", "--target", "all")
                self.run_entry(entry, "web")
                src = self.repo / "plugins/web"
                dest = self.skills / "cmander-web"
                self.assertTrue(dest.samefile(src / "skills"))
                self.assertTrue((self.plugins / "web").samefile(src))
                real = (dest / "omni-fetch/SKILL.md").resolve()
                self.assertTrue((real.parents[2] / "tools/omni-fetch/fetch.ts").is_file())
                self.run_entry(entry, "--mode=unlink", "web")
                self.assertFalse(os.path.lexists(dest))
                self.assertFalse(os.path.lexists(self.plugins / "web"))
                self.assertTrue(real.exists())

    def test_conflicts_and_lifecycle(self):
        entry = next(entrypoints())[1]
        duplicate = self.home / ".agents/skills/experiment"
        duplicate.mkdir(parents=True)
        (duplicate / "SKILL.md").write_text("independent")
        self.run_entry(entry, "web", "general", status=2)
        self.assertFalse((self.plugins / "web").exists())
        self.assertEqual((duplicate / "SKILL.md").read_text(), "independent")
        self.state.write_text(json.dumps({"installed": [
            {"name": "web", "pluginId": "web@cmander-skills", "enabled": True}]}))
        self.run_entry(entry, "web", status=2)
        self.run_entry(entry, "--target", "antigravity", "general", "ai-tools", "web")
        self.assertFalse(self.skills.exists())
        self.run_entry(entry, "--target", "antigravity", "--mode", "copy", "web", status=2)
        src = self.repo / "plugins/general/skills/sample"
        src.mkdir()
        (src / "SKILL.md").write_text("original")
        live = self.plugins / "general/skills"
        self.assertEqual((live / "sample/SKILL.md").read_text(), "original")
        (src / "SKILL.md").write_text("updated")
        src.rename(src.with_name("renamed"))
        self.assertFalse((live / "sample").exists())
        self.assertEqual((live / "renamed/SKILL.md").read_text(), "updated")
        (src.with_name("renamed") / "SKILL.md").unlink()
        self.assertFalse((live / "renamed/SKILL.md").exists())

    def test_copy_isolated_and_reversible(self):
        entry = next(entrypoints())[1]
        source = self.repo / "plugins/web/tools/zhihu-fetch"
        (source / "cookies.json").write_text("private")
        self.run_entry(entry, "--mode", "copy", "web", status=2, fail="marketplace")
        self.assertFalse(self.plugins.exists())
        (source / "cookies.json").unlink()
        (source / "zhihu_profile").mkdir()
        self.run_entry(entry, "--mode", "copy", "web", status=2, fail="marketplace")
        self.assertFalse(self.plugins.exists())
        (source / "cookies.json").write_text("private")
        self.run_entry(entry, "--target", "antigravity", "--mode", "copy", "web")
        copy = self.plugins / "web"
        self.assertFalse(copy.samefile(self.repo / "plugins/web"))
        for private in ("cookies.json", "zhihu_profile"):
            self.assertFalse((copy / "tools/zhihu-fetch" / private).exists())
        self.run_entry(entry, "--mode", "unlink", "web", status=2)
        self.run_entry(entry, "web", status=2)
        (copy / "local.txt").write_text("custom")
        self.run_entry(entry, "--target", "antigravity", "--mode", "copy", "web")
        self.assertEqual(next(self.agy.glob("web-backup-*/web/local.txt")).read_text(), "custom")
        self.assertEqual((source / "cookies.json").read_text(), "private")
        self.assertTrue((source / "zhihu_profile").is_dir())


if __name__ == "__main__":
    unittest.main(verbosity=2)

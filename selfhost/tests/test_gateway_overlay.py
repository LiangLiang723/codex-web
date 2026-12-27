"""Check that upstream files have one patch owner and that source archives are reproducible."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]


class GatewayOverlayTests(unittest.TestCase):
    def test_disjoint_patches(self):
        owners = {}
        for patch in sorted((ROOT / "selfhost/gateway").rglob("*.patch")):
            for line in patch.read_text().splitlines():
                if not line.startswith("diff --git "):
                    continue
                path = line.split(" b/")[-1]
                self.assertNotIn(path, owners, f"{patch} overlaps {owners.get(path)}")
                owners[path] = patch
        self.assertIn("shared/runtime/app-server.ts", owners)

    @unittest.skipUnless((ROOT / "upstream/codex-gateway/.git").exists(), "needs submodule checkout")
    def test_archive_matches_checkout_and_rejects_modified_source(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            lock = Path("selfhost/upstreams.lock.json")
            pin = json.loads((ROOT / lock).read_text())["codex-gateway"]
            source = Path(pin["path"])
            for path in [Path("selfhost/gateway"), source / "server", source / "shared"]:
                shutil.copytree(ROOT / path, root / path, ignore=shutil.ignore_patterns("node_modules", "__pycache__"))
            for path in [lock, source / "LICENSE", Path("packages/web/src/selfhost/nativeTurnInput.ts"),
                         Path("packages/web/src/selfhost/codexManagement.ts")]:
                (root / path).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(ROOT / path, root / path)
            script = "selfhost/gateway/materialize.py"
            for cwd, name in [(ROOT, "git"), (root, "archive")]:
                subprocess.run([sys.executable, script, str(root / name)], check=True, cwd=cwd)
            subprocess.run(["diff", "-qr", "git", "archive"], cwd=root, check=True)
            (root / source / "LICENSE").write_text("modified fixture")
            result = subprocess.run([sys.executable, script, "modified"], cwd=root, capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("digest differs", result.stderr)

"""Offline tests for the Central Town installer, release-stack verifier and paired
restore. Every server root, backup, certificate copy and tampered manifest is a
disposable temporary fixture; the real candidate manifest and certificate are only
read. Docker is mocked: no container, live world or native run is touched.
"""
from __future__ import annotations

import contextlib
import io
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import central_town_install as installer  # noqa: E402
import central_town_paired_restore as restorer  # noqa: E402
import central_town_release as release  # noqa: E402

MANIFEST = HERE / "RELEASE_STACK.json"
CERTIFICATE = HERE / "RELEASE_VERIFICATION.json"
WORLD = "Central Town Fixture"
ECONOMY_SCRIPT = "0b5d4c36-7f8a-4e9d-1c23-4a5b6c7d8e9f"
REVIEW_REL = HERE.relative_to(HERE.parents[2])


def run(fn, argv, **kwargs):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        code = fn(argv, **kwargs)
    return code, json.loads(out.getvalue().strip().splitlines()[-1])


def snapshot(root: Path) -> dict:
    files, dirs = release.inventory(root)
    return {"files": {r["path"]: r["sha256"] for r in files}, "dirs": dirs}


class Fixture:
    """A disposable stopped Bedrock server root shaped like the device save."""

    PROPERTIES = {
        "server-name": "Fixture", "gamemode": "survival", "force-gamemode": "true", "difficulty": "easy",
        "allow-cheats": "false", "level-name": WORLD, "online-mode": "true", "default-player-permission-level": "member",
    }

    def __init__(self, tmp: Path, properties=None, extra_world_packs=(), marker=True):
        self.tmp = tmp
        self.server = tmp / "server"
        world = self.server / "worlds" / WORLD
        (world / "db" / "lost").mkdir(parents=True)  # empty LevelDB dir must survive restore
        (world / "db" / "CURRENT").write_text("MANIFEST-000005\n")
        (world / "db" / "MANIFEST-000005").write_bytes(b"\x01manifest")
        (world / "db" / "000007.ldb").write_bytes(bytes(range(256)) * 64)
        (world / "db" / "LOCK").write_bytes(b"")
        (world / "level.dat").write_bytes(b"\x0a\x00level")
        (world / "levelname.txt").write_text(WORLD)
        props = {**self.PROPERTIES, **(properties or {})}
        (self.server / "server.properties").write_text("".join(f"{k}={v}\n" for k, v in props.items() if v is not None))
        (self.server / "permissions.json").write_text('[{"permission":"member","xuid":"1"}]\n')
        (self.server / "allowlist.json").write_text("[]\n")
        (self.server / "bedrock_server").write_bytes(b"\x7fELF fixture runtime")
        (self.server / "config" / "default").mkdir(parents=True)
        (self.server / "config" / "default" / "permissions.json").write_text('{"allowed_modules":["@minecraft/server"]}\n')
        old_bp = [("0db99973-12b3-4c67-abbb-90e4726e73e1", [1, 0, 0]), ("657087d5-3a90-4ea6-b7dc-10ae07e31ce5", [4, 1, 0]),
                  ("8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d", [1, 3, 2]), *extra_world_packs]
        old_rp = [("1c6e5d47-8a9b-4f0e-2d34-5a6b7c8d9e0a", [1, 3, 4]), ("f94c7e73-0928-4acf-904f-70920c796729", [4, 1, 0])]
        (world / "world_behavior_packs.json").write_text(json.dumps([{"pack_id": u, "version": v} for u, v in old_bp]))
        (world / "world_resource_packs.json").write_text(json.dumps([{"pack_id": u, "version": v} for u, v in old_rp]))
        for category, rows in (("behavior_packs", old_bp), ("resource_packs", old_rp)):
            for uid, version in rows:
                folder = self.server / category / ("pack_" + uid)
                folder.mkdir(parents=True)
                (folder / "manifest.json").write_text(json.dumps({"header": {"uuid": uid, "version": version}, "modules": []}))
                (folder / "old.js").write_text(f"old {uid}")
        vanilla = self.server / "behavior_packs" / "vanilla"
        vanilla.mkdir()
        (vanilla / "manifest.json").write_text(json.dumps({"header": {"uuid": "ffffffff-0000-4000-8000-000000000001", "version": [1, 0, 0]}}))
        if marker:
            (self.server / release.DISPOSABLE_MARKER).write_text("disposable test fixture\n")
        self.transaction = tmp / "transaction"

    def argv(self, *extra, manifest=MANIFEST, certificate=CERTIFICATE, execute=False):
        argv = ["--server", str(self.server), "--world", WORLD, "--manifest", str(manifest), "--certificate", str(certificate),
                "--pinned-manifest", str(MANIFEST), "--transaction", str(self.transaction)]
        if execute:
            argv += ["--execute", "--approval-evidence", "Disposable offline fixture only; not deployment approval"]
        return argv + list(extra)


def copy_stack(tmp: Path) -> Path:
    """A writable copy of the candidate manifest and staged tree for tamper tests."""
    base = tmp / "version"
    review = base / REVIEW_REL
    review.mkdir(parents=True)
    shutil.copy2(MANIFEST, review / "RELEASE_STACK.json")
    shutil.copytree(HERE / "release-stack", review / "release-stack")
    return review / "RELEASE_STACK.json"


def fixture_certificate(folder: Path, manifest: Path, name="FIXTURE_CERTIFICATE.json", **fields) -> Path:
    path = folder / name
    path.write_text(json.dumps({"version": 1, "status": release.FIXTURE_STATUS, "fixture": True,
                                "releaseStackSha256": release.sha(manifest), **fields}))
    return path


def rehash(manifest: Path, uid: str) -> None:
    stack = json.loads(manifest.read_text())
    base = release.default_base(manifest)
    for row in stack["packs"]:
        if row["uuid"] == uid:
            row["hashes"] = release.tree_hashes(base / row["folder"])
    manifest.write_text(json.dumps(stack, indent=2))


class Base(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory(prefix="central-town-install-")
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def assertRefused(self, argv, fragment, fixture=None, **kwargs):
        before = snapshot(fixture.server) if fixture else None
        code, out = run(installer.main, argv, **kwargs)
        self.assertEqual((code, out["status"]), (2, "REFUSED"), out)
        self.assertIn(fragment, out["reason"])
        if fixture:
            self.assertEqual(snapshot(fixture.server), before, "refusal must not modify the server root")
            self.assertFalse(fixture.transaction.exists(), "refusal must not create a transaction")
        return out


class ReleaseStackVerifier(Base):
    def test_real_candidate_verifies_with_vcmc_parity_and_certificate(self):
        summary = release.verify_release_stack(MANIFEST, pinned_manifest=MANIFEST)
        self.assertEqual((summary["packs"], summary["files"]), (16, 1057))
        self.assertEqual(summary["economyScriptModule"], ECONOMY_SCRIPT)
        self.assertTrue(all(v["matchesPinned"] for v in summary["vcmcPinned"].values()))
        self.assertEqual(len(summary["vcmcPinned"]), 2)
        cert = release.verify_certificate(CERTIFICATE, summary["manifestSha256"])
        self.assertTrue(cert["productionEligible"])

    def test_preview_pack_rejected_in_manifest_rows(self):
        manifest = copy_stack(self.tmp)
        stack = json.loads(manifest.read_text())
        stack["packs"].insert(7, {"uuid": release.PREVIEW_PACK_UUID, "category": "behavior_packs", "version": [1, 0, 0], "folder": "x", "hashes": {}})
        manifest.write_text(json.dumps(stack))
        with self.assertRaisesRegex(release.Refusal, "Preview notification pack"):
            release.verify_release_stack(manifest)
        code, out = run(release.main, ["verify-stack", "--manifest", str(manifest)])
        self.assertEqual((code, out["status"]), (2, "REFUSED"))

    def test_preview_pack_rejected_as_dependency_or_module(self):
        manifest = copy_stack(self.tmp)
        econ = release.default_base(manifest) / REVIEW_REL / "release-stack/behavior_packs/pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d/manifest.json"
        data = json.loads(econ.read_text())
        data["dependencies"].append({"uuid": release.PREVIEW_PACK_UUID, "version": [1, 0, 0]})
        econ.write_text(json.dumps(data))
        rehash(manifest, release.ECONOMY_BP)
        with self.assertRaisesRegex(release.Refusal, "preview notification pack"):
            release.verify_release_stack(manifest)

    def test_unlisted_staged_folders_refused(self):
        manifest = copy_stack(self.tmp)
        stage = release.default_base(manifest) / REVIEW_REL / "release-stack"
        preview = stage / "behavior_packs" / "pack_unlisted"
        preview.mkdir()
        (preview / "manifest.json").write_text(json.dumps({"header": {"uuid": release.PREVIEW_PACK_UUID, "version": [1, 0, 0]}}))
        with self.assertRaisesRegex(release.Refusal, "Preview notification pack staged"):
            release.verify_release_stack(manifest)
        shutil.rmtree(preview)
        (stage / "resource_packs" / "pack_stray").mkdir()
        with self.assertRaisesRegex(release.Refusal, "folder not in the manifest: pack_stray"):
            release.verify_release_stack(manifest)
        shutil.rmtree(stage / "resource_packs" / "pack_stray")
        (stage / "notes.txt").write_text("x")
        with self.assertRaisesRegex(release.Refusal, "Unexpected entries in release-stack"):
            release.verify_release_stack(manifest)

    def test_tampered_extra_or_missing_file_refused(self):
        manifest = copy_stack(self.tmp)
        folder = release.default_base(manifest) / REVIEW_REL / "release-stack/resource_packs/pack_73f2c582-9ff0-4fc1-a7a7-8c77bb18f44c"
        target = next(p for p in sorted(folder.rglob("*")) if p.is_file() and p.name != "manifest.json")
        target.write_bytes(target.read_bytes() + b" ")
        with self.assertRaisesRegex(release.Refusal, "differ from manifest: 73f2c582"):
            release.verify_release_stack(manifest)
        manifest = copy_stack(self.tmp / "b")
        folder = release.default_base(manifest) / REVIEW_REL / "release-stack/behavior_packs/pack_3960504b-f277-484b-9c7b-c865e19bc50e"
        (folder / "scripts" / "stale.js").write_text("old script")
        with self.assertRaisesRegex(release.Refusal, "extra=.*stale.js"):
            release.verify_release_stack(manifest)

    def test_vcmc_must_equal_pinned_candidate_bytes(self):
        manifest = copy_stack(self.tmp)
        folder = release.default_base(manifest) / REVIEW_REL / "release-stack/behavior_packs/pack_3960504b-f277-484b-9c7b-c865e19bc50e"
        (folder / "scripts" / "lang.js").write_text("// changed VCMC")
        rehash(manifest, "3960504b-f277-484b-9c7b-c865e19bc50e")
        release.verify_release_stack(manifest)  # self-consistent ...
        with self.assertRaisesRegex(release.Refusal, "VCMC pack 3960504b"):
            release.verify_release_stack(manifest, pinned_manifest=MANIFEST)  # ... but not the pinned bytes

    def test_order_count_and_excluded_packs(self):
        for mutate, fragment in [
            (lambda s: s["packs"].reverse(), "differs from the 16-pack release"),
            (lambda s: s["packs"].pop(), "Expected exactly 7 BP \\+ 9 RP"),
            (lambda s: s["packs"].append({"uuid": "657087d5-3a90-4ea6-b7dc-10ae07e31ce5", "category": "behavior_packs"}), "Excluded pack"),
            (lambda s: s.update(status="DEPLOYED"), "CANDIDATE_NOT_DEPLOYED"),
        ]:
            path = self.tmp / "m.json"
            stack = json.loads(MANIFEST.read_text())
            mutate(stack)
            path.write_text(json.dumps(stack))
            with self.assertRaisesRegex(release.Refusal, fragment):
                release.verify_release_stack(path, base=release.default_base(MANIFEST))

    def test_missing_pack_dependency_and_pin_mismatch(self):
        manifest = copy_stack(self.tmp)
        econ = release.default_base(manifest) / REVIEW_REL / "release-stack/behavior_packs/pack_8f3b2a14-5d6e-4c7b-9a01-2e3f4a5b6c7d/manifest.json"
        original = econ.read_text()
        data = json.loads(original)
        data["dependencies"][0]["version"] = [1, 3, 5]
        econ.write_text(json.dumps(data))
        rehash(manifest, release.ECONOMY_BP)
        with self.assertRaisesRegex(release.Refusal, "Dependency version pin mismatch"):
            release.verify_release_stack(manifest)
        data = json.loads(original)
        data["dependencies"].append({"uuid": "12345678-0000-4000-8000-000000000000", "version": [1, 0, 0]})
        econ.write_text(json.dumps(data))
        rehash(manifest, release.ECONOMY_BP)
        with self.assertRaisesRegex(release.Refusal, "Missing pack dependency"):
            release.verify_release_stack(manifest)

    def test_script_module_permissions(self):
        manifest = copy_stack(self.tmp)
        stalkers = release.default_base(manifest) / REVIEW_REL / "release-stack/behavior_packs/pack_f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931/manifest.json"
        data = release.parse_jsonc(stalkers.read_bytes())
        data["dependencies"].append({"module_name": "@minecraft/server-gametest", "version": "1.0.0-beta"})
        stalkers.write_text(json.dumps(data))
        rehash(manifest, "f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931")
        with self.assertRaisesRegex(release.Refusal, "Only Economy may use @minecraft/server-gametest"):
            release.verify_release_stack(manifest)
        data["dependencies"][-1] = {"module_name": "@minecraft/server-editor", "version": "0.1.0-beta"}
        stalkers.write_text(json.dumps(data))
        rehash(manifest, "f3a8c21e-9b4d-4e7f-a1c6-8d2e5f704931")
        with self.assertRaisesRegex(release.Refusal, "server-editor is not permitted"):
            release.verify_release_stack(manifest)

    def test_gametest_scope_derives_from_economy_script_module(self):
        summary = release.verify_release_stack(MANIFEST)
        self.assertEqual(release.expected_permissions(summary), {
            "default": release.DEFAULT_SCRIPT_MODULES,
            ECONOMY_SCRIPT: [*release.DEFAULT_SCRIPT_MODULES, release.GAMETEST],
        })
        self.assertNotIn(release.GAMETEST, release.DEFAULT_SCRIPT_MODULES)


class Certificates(Base):
    def copied(self):
        folder = self.tmp / "cert"
        folder.mkdir()
        cert = json.loads(CERTIFICATE.read_text())
        for key in ("captureResult", "restoreResult"):
            shutil.copy2(HERE / cert[key], folder / cert[key])
        return folder, cert

    def test_stale_certificate_refused(self):
        folder, cert = self.copied()
        cert["releaseStackSha256"] = "0" * 64
        (folder / "c.json").write_text(json.dumps(cert))
        fixture = Fixture(self.tmp)
        self.assertRefused(fixture.argv(certificate=folder / "c.json"), "Stale or mismatched certificate", fixture)

    def test_certificate_for_other_manifest_refused(self):
        manifest = copy_stack(self.tmp)
        stack = json.loads(manifest.read_text())
        stack["inputs"]["note"] = "rebuilt"
        manifest.write_text(json.dumps(stack, indent=2))  # same packs, different manifest bytes
        fixture = Fixture(self.tmp)
        self.assertRefused(fixture.argv(manifest=manifest), "Stale or mismatched certificate", fixture)

    def test_tampered_receipt_refused(self):
        folder, cert = self.copied()
        receipt = folder / cert["restoreResult"]
        data = json.loads(receipt.read_text())
        data["receipt"]["productionPacks"] = 17
        receipt.write_text(json.dumps(data))
        (folder / "c.json").write_text(json.dumps(cert))
        with self.assertRaisesRegex(release.Refusal, "restore receipt hash mismatch"):
            release.verify_certificate(folder / "c.json", cert["releaseStackSha256"])
        cert["restoreResultSha256"] = release.sha(receipt)  # re-signed tamper still refused
        (folder / "c.json").write_text(json.dumps(cert))
        with self.assertRaisesRegex(release.Refusal, "not an exact 16-pack production proof"):
            release.verify_certificate(folder / "c.json", cert["releaseStackSha256"])

    def test_unpaired_restore_and_wrong_image_refused(self):
        folder, cert = self.copied()
        cert["pairedBackupPath"] = "/elsewhere"
        (folder / "c.json").write_text(json.dumps(cert))
        with self.assertRaisesRegex(release.Refusal, "not paired"):
            release.verify_certificate(folder / "c.json", cert["releaseStackSha256"])
        with self.assertRaisesRegex(release.Refusal, "different runtime image"):
            release.verify_certificate(CERTIFICATE, cert["releaseStackSha256"], image_id="sha256:other")

    def test_fixture_certificate_needs_flag_and_disposable_root(self):
        fixture = Fixture(self.tmp)
        cert = fixture_certificate(self.tmp, MANIFEST)
        self.assertRefused(fixture.argv(certificate=cert), "Fixture certificate refused", fixture)
        code, out = run(installer.main, fixture.argv("--allow-fixture-certificate", certificate=cert))
        self.assertEqual(code, 0, out)
        self.assertFalse(out["productionEligible"])
        stale = fixture_certificate(self.tmp, MANIFEST, name="STALE_FIXTURE.json", releaseStackSha256="f" * 64)
        self.assertRefused(fixture.argv("--allow-fixture-certificate", certificate=stale), "Stale or mismatched", fixture)
        (fixture.server / release.DISPOSABLE_MARKER).unlink()
        with mock.patch.object(installer, "docker", fake_docker(fixture.server)):
            self.assertRefused(fixture.argv("--allow-fixture-certificate", "--container", "ct", certificate=cert), "only install into a marked disposable", fixture)


def fake_docker(server: Path, running=False, exit_code=0, policy="no", mount=None, image="sha256:df504f2334db85a6cb4e69808e04e6d13d2c351358c7bcb51a9ab0bd277b18ba"):
    def docker(*args):
        assert args[0] == "inspect", args  # no other Docker call is permitted
        return json.dumps([{"State": {"Running": running, "ExitCode": exit_code, "FinishedAt": "fixture"},
                            "HostConfig": {"RestartPolicy": {"Name": policy}}, "Image": image,
                            "Mounts": [{"Source": str(mount or server), "Destination": "/srv/bds"}]}])
    return docker


class Preflight(Base):
    def test_dry_run_passes_without_changes(self):
        fixture = Fixture(self.tmp)
        before = snapshot(fixture.server)
        code, out = run(installer.main, fixture.argv())
        self.assertEqual((code, out["status"]), (0, "PREFLIGHT_PASSED_NO_CHANGES"), out)
        self.assertFalse(out["productionEligible"], "a disposable rehearsal is never production-eligible")
        self.assertEqual(snapshot(fixture.server), before)
        self.assertFalse(fixture.transaction.exists())

    def test_unsafe_server_configuration_refused_before_mutation(self):
        cases = [
            ({"default-player-permission-level": "operator"}, "default-player-permission-level=operator"),
            ({"allow-cheats": "true"}, "allow-cheats=true"),
            ({"gamemode": "creative"}, "gamemode=creative"),
            ({"level-name": "Other World"}, "level-name=Other World"),
            ({"default-player-permission-level": None}, "Missing server property default-player-permission-level"),
            ({"allow-cheats": None}, "Missing server property allow-cheats"),
            ({"online-mode": "false"}, "online-mode=false"),
        ]
        for i, (props, fragment) in enumerate(cases):
            with self.subTest(props=props):
                fixture = Fixture(self.tmp / str(i), properties=props)
                self.assertRefused(fixture.argv(execute=True), fragment, fixture)

    def test_execute_requires_recorded_approval(self):
        fixture = Fixture(self.tmp)
        self.assertRefused(fixture.argv("--execute"), "Record the separate deployment approval", fixture)

    def test_container_must_be_cleanly_stopped_and_not_restartable(self):
        for i, (kwargs, fragment) in enumerate([
            ({"running": True}, "is running"),
            ({"exit_code": 137}, "last exited 137"),
            ({"policy": "unless-stopped"}, "restart policy must be 'no'"),
            ({"mount": "/somewhere/else"}, "does not mount this server root"),
        ]):
            with self.subTest(kwargs=kwargs):
                fixture = Fixture(self.tmp / str(i), marker=False)
                with mock.patch.object(installer, "docker", fake_docker(fixture.server, **kwargs)):
                    self.assertRefused(fixture.argv("--container", "ct", execute=True), fragment, fixture)

    def test_container_image_must_match_pinned_runtime(self):
        fixture = Fixture(self.tmp, marker=False)
        image = self.tmp / "IMAGE.json"
        image.write_text(json.dumps({"id": "sha256:df504f2334db85a6cb4e69808e04e6d13d2c351358c7bcb51a9ab0bd277b18ba"}))
        with mock.patch.object(installer, "docker", fake_docker(fixture.server, image="sha256:other")):
            self.assertRefused(fixture.argv("--container", "ct", "--image-json", str(image)), "differs from the pinned runtime", fixture)
        with mock.patch.object(installer, "docker", fake_docker(fixture.server)):
            code, out = run(installer.main, fixture.argv("--container", "ct", "--image-json", str(image)))
        self.assertEqual(code, 0, out)
        self.assertTrue(out["productionEligible"], "certified image proven on the stopped container")

    def test_wrong_container_image_refused_without_image_json(self):
        fixture = Fixture(self.tmp, marker=False)
        with mock.patch.object(installer, "docker", fake_docker(fixture.server, image="sha256:other")):
            self.assertRefused(fixture.argv("--container", "ct"), "image the certificate was issued for", fixture)

    def test_production_requires_pinned_manifest_for_vcmc_parity(self):
        fixture = Fixture(self.tmp, marker=False)
        argv = fixture.argv("--container", "ct")
        i = argv.index("--pinned-manifest")
        del argv[i:i + 2]
        with mock.patch.object(installer, "docker", fake_docker(fixture.server)):
            self.assertRefused(argv, "--pinned-manifest", fixture)
        fake = self.tmp / "fake-pinned.json"
        fake.write_text(MANIFEST.read_text() + " ")
        argv = fixture.argv("--container", "ct")
        argv[argv.index("--pinned-manifest") + 1] = str(fake)
        with mock.patch.object(installer, "docker", fake_docker(fixture.server)):
            self.assertRefused(argv, "not the certified candidate manifest", fixture)

    def test_certificate_without_image_refused(self):
        folder = self.tmp / "cert"
        folder.mkdir()
        cert = json.loads(CERTIFICATE.read_text())
        for key in ("captureResult", "restoreResult"):
            shutil.copy2(HERE / cert[key], folder / cert[key])
        cert["imageId"] = ""
        (folder / "c.json").write_text(json.dumps(cert))
        with self.assertRaisesRegex(release.Refusal, "lacks the certified runtime image"):
            release.verify_certificate(folder / "c.json", cert["releaseStackSha256"])

    def test_unmarked_root_without_container_refused(self):
        fixture = Fixture(self.tmp, marker=False)
        self.assertRefused(fixture.argv(), "only a marked disposable server root", fixture)

    def test_preview_copy_refused(self):
        fixture = Fixture(self.tmp, extra_world_packs=[(release.PREVIEW_PACK_UUID, [1, 0, 0])])
        self.assertRefused(fixture.argv(execute=True), "Preview notification pack present", fixture)
        fixture = Fixture(self.tmp / "b")
        lst = fixture.server / "worlds" / WORLD / "world_behavior_packs.json"
        lst.write_text(json.dumps(json.loads(lst.read_text()) + [{"pack_id": release.PREVIEW_PACK_UUID, "version": [1, 0, 0]}]))
        self.assertRefused(fixture.argv(execute=True), "World lists the preview notification pack", fixture)

    def test_unknown_world_pack_refused(self):
        fixture = Fixture(self.tmp, extra_world_packs=[("aaaaaaaa-0000-4000-8000-000000000000", [1, 0, 0])])
        self.assertRefused(fixture.argv(execute=True), "outside the release that installation would drop", fixture)

    def test_missing_world_files_refused(self):
        fixture = Fixture(self.tmp)
        (fixture.server / "worlds" / WORLD / "level.dat").unlink()
        self.assertRefused(fixture.argv(), "lacks file worlds/Central Town Fixture/level.dat", fixture)

    def test_implausible_leveldb_refused(self):
        db = lambda f: f.server / "worlds" / WORLD / "db"  # noqa: E731
        cases = {
            "empty db": (lambda f: [p.unlink() for p in db(f).iterdir() if p.is_file()], "lacks LevelDB CURRENT"),
            "corrupt CURRENT": (lambda f: (db(f) / "CURRENT").write_bytes(b"\x00garbage"), "Corrupt LevelDB CURRENT"),
            "missing manifest": (lambda f: (db(f) / "MANIFEST-000005").unlink(), "lacks referenced MANIFEST-000005"),
            "db is a file": (lambda f: (shutil.rmtree(db(f)), db(f).write_text("x")), "lacks directory"),
            "level.dat is a dir": (lambda f: ((f.server / "worlds" / WORLD / "level.dat").unlink(), (f.server / "worlds" / WORLD / "level.dat").mkdir()), "lacks file"),
        }
        for i, (name, (damage, fragment)) in enumerate(cases.items()):
            with self.subTest(name=name):
                fixture = Fixture(self.tmp / str(i))
                damage(fixture)
                self.assertRefused(fixture.argv(execute=True), fragment, fixture)

    def test_other_gametest_grant_refused(self):
        fixture = Fixture(self.tmp)
        rogue = fixture.server / "config" / "11111111-2222-4333-8444-555555555555"
        rogue.mkdir()
        (rogue / "permissions.json").write_text(json.dumps({"allowed_modules": [release.GAMETEST]}))
        self.assertRefused(fixture.argv(), "Unexpected GameTest grant", fixture)

    def test_insufficient_disk_refused(self):
        fixture = Fixture(self.tmp)
        with mock.patch.object(installer.shutil, "disk_usage", return_value=shutil._ntuple_diskusage(1, 1, 1)):
            self.assertRefused(fixture.argv(execute=True), "Insufficient disk space", fixture)

    def test_existing_transaction_refused(self):
        fixture = Fixture(self.tmp)
        fixture.transaction.mkdir()
        code, out = run(installer.main, fixture.argv(execute=True))
        self.assertEqual(code, 2)
        self.assertIn("Transaction directory already exists", out["reason"])


class Transaction(Base):
    def install(self, fixture, hooks=None, expect=0):
        code, out = run(installer.main, fixture.argv(execute=True), hooks=hooks)
        self.assertEqual(code, expect, out)
        return out, json.loads((fixture.transaction / "INSTALL_RECEIPT.json").read_text())

    def test_install_then_full_paired_restore_into_fresh_location(self):
        fixture = Fixture(self.tmp)
        original = snapshot(fixture.server)
        out, receipt = self.install(fixture)
        self.assertEqual(out["status"], "INSTALLED_STOPPED_AWAITING_SEPARATE_BOOT_APPROVAL")
        self.assertFalse(receipt["productionEligible"])
        self.assertFalse(receipt["serverStarted"])
        server = fixture.server
        summary = release.verify_release_stack(MANIFEST)
        release.verify_restored_stack(server, summary, WORLD)  # exact packs (both VCMC) and load lists
        bp = json.loads((server / "worlds" / WORLD / "world_behavior_packs.json").read_text())
        rp = json.loads((server / "worlds" / WORLD / "world_resource_packs.json").read_text())
        self.assertEqual([r["pack_id"] for r in bp], list(release.BEHAVIOR_ORDER))
        self.assertEqual([r["pack_id"] for r in rp], list(release.RESOURCE_ORDER))
        self.assertFalse(release.DYNAMIC_LIGHTING & {r["pack_id"] for r in bp + rp})
        self.assertEqual(json.loads((server / "config/default/permissions.json").read_text())["allowed_modules"], release.DEFAULT_SCRIPT_MODULES)
        self.assertEqual(json.loads((server / f"config/{ECONOMY_SCRIPT}/permissions.json").read_text())["allowed_modules"],
                         [*release.DEFAULT_SCRIPT_MODULES, release.GAMETEST])
        after = snapshot(server)["files"]
        for path, digest in original["files"].items():
            if path.startswith(f"worlds/{WORLD}/") and not path.endswith(("world_behavior_packs.json", "world_resource_packs.json")):
                self.assertEqual(after[path], digest, path)
        for name in ("server.properties", "permissions.json", "allowlist.json", "bedrock_server", "behavior_packs/vanilla/manifest.json",
                     "behavior_packs/pack_657087d5-3a90-4ea6-b7dc-10ae07e31ce5/old.js"):
            self.assertEqual(after[name], original["files"][name], name)
        # The paired backup is complete, records the runtime, and restores exactly.
        backup = fixture.transaction / "paired-before"
        metadata = release.verify_paired_backup(backup)
        self.assertEqual(metadata["runtimeRevision"]["binarySha256"], original["files"]["bedrock_server"])
        fresh = self.tmp / "restored"
        code, out = run(restorer.main, ["restore", str(backup), str(fresh)])
        self.assertEqual((code, out["status"]), (0, "RESTORED_AND_VERIFIED"), out)
        self.assertEqual(snapshot(fresh), original, "restore equals the stopped pre-upgrade root, including empty dirs")
        self.assertIn(f"worlds/{WORLD}/db/lost", snapshot(fresh)["dirs"])
        # The post-upgrade root is untouched by the restore.
        self.assertEqual(snapshot(server)["files"], after)

    def test_failures_after_mutation_roll_back_exactly(self):
        for step in ("before_packs", "after_pack", "before_lists", "before_permissions", "before_verify"):
            with self.subTest(step=step):
                fixture = Fixture(self.tmp / step)
                original = snapshot(fixture.server)

                def boom():
                    raise OSError(f"INJECTED_{step}")
                out, receipt = self.install(fixture, hooks={step: boom}, expect=3)
                self.assertEqual(receipt["status"], "ROLLED_BACK_AFTER_FAILURE", receipt)
                self.assertEqual(snapshot(fixture.server), original)
                self.assertFalse(receipt["serverStarted"])

    def test_image_or_root_change_before_first_mutation_stops_without_changes(self):
        fixture = Fixture(self.tmp / "image", marker=False)
        original = snapshot(fixture.server)
        state = {"image": "sha256:df504f2334db85a6cb4e69808e04e6d13d2c351358c7bcb51a9ab0bd277b18ba"}
        docker = lambda *a: fake_docker(fixture.server, image=state["image"])(*a)  # noqa: E731
        swap = lambda: state.update(image="sha256:swapped")  # noqa: E731
        with mock.patch.object(installer, "docker", docker):
            code, out = run(installer.main, fixture.argv("--container", "ct", execute=True), hooks={"before_recheck": swap})
        receipt = json.loads((fixture.transaction / "INSTALL_RECEIPT.json").read_text())
        self.assertEqual((code, receipt["status"]), (3, "FAILED"))
        self.assertIn("image", receipt["error"])
        self.assertEqual(snapshot(fixture.server), original)
        fixture = Fixture(self.tmp / "root")
        original = snapshot(fixture.server)
        touch = lambda: (fixture.server / "late.txt").write_text("written after backup")  # noqa: E731
        out, receipt = self.install(fixture, hooks={"before_recheck": touch}, expect=3)
        self.assertEqual(receipt["status"], "FAILED")
        self.assertIn("changed after the paired backup", receipt["error"])
        (fixture.server / "late.txt").unlink()
        self.assertEqual(snapshot(fixture.server), original)

    def test_rollback_restore_staging_failure_keeps_served_root(self):
        fixture = Fixture(self.tmp)
        calls = {"n": 0}

        def boom():
            raise OSError("INJECTED_INSTALL_FAILURE")

        def flaky_copy(source, target):
            calls["n"] += 1
            if calls["n"] == 3:
                raise OSError("INJECTED_DISK_WRITE_FAILURE")
            shutil.copy2(source, target)
        out, receipt = self.install(fixture, hooks={"before_lists": boom, "rollback_copy": flaky_copy}, expect=3)
        self.assertEqual(receipt["status"], "HELD_FOR_PAIRED_ROLLBACK_REVIEW")
        served = snapshot(fixture.server)["files"]
        self.assertIn(f"worlds/{WORLD}/level.dat", served, "served root is not emptied")
        self.assertIn(f"worlds/{WORLD}/db/000007.ldb", served)
        self.assertFalse((fixture.transaction / "failed-server").exists(), "nothing moved before staging verified")

    def test_rollback_move_failure_after_first_move_puts_everything_back(self):
        fixture = Fixture(self.tmp)
        moves = {"n": 0}

        def boom():
            raise OSError("INJECTED_INSTALL_FAILURE")

        def flaky_move(source, target):
            moves["n"] += 1
            if moves["n"] == 2:
                raise OSError("INJECTED_MOVE_FAILURE")
            source.rename(target)
        out, receipt = self.install(fixture, hooks={"before_lists": boom, "rollback_move": flaky_move}, expect=3)
        self.assertEqual(receipt["status"], "HELD_FOR_PAIRED_ROLLBACK_REVIEW")
        served = snapshot(fixture.server)["files"]
        self.assertIn(f"worlds/{WORLD}/level.dat", served)
        self.assertIn("server.properties", served)
        self.assertEqual(list((fixture.transaction / "failed-server").iterdir()), [])
        # The verified paired backup still restores the original exactly.
        release.restore_paired_backup(fixture.transaction / "paired-before", self.tmp / "manual")
        self.assertEqual(snapshot(self.tmp / "manual")["files"],
                         {r["path"]: r["sha256"] for r in release.verify_paired_backup(fixture.transaction / "paired-before")["files"]})

    def test_failed_rollback_is_held_for_review(self):
        fixture = Fixture(self.tmp)

        def boom():
            raise OSError("INJECTED_INSTALL_FAILURE")

        def broken_copy(source, target):
            raise OSError("INJECTED_ROLLBACK_COPY_FAILURE")
        out, receipt = self.install(fixture, hooks={"before_lists": boom, "rollback_copy": broken_copy}, expect=3)
        self.assertEqual(receipt["status"], "HELD_FOR_PAIRED_ROLLBACK_REVIEW")
        self.assertIn("INJECTED_ROLLBACK_COPY_FAILURE", receipt["rollbackError"])
        self.assertFalse(receipt["serverStarted"])
        # The verified paired backup is intact and still restores the original.
        original = {r["path"]: r["sha256"] for r in release.verify_paired_backup(fixture.transaction / "paired-before")["files"]}
        fresh = self.tmp / "manual-restore"
        release.restore_paired_backup(fixture.transaction / "paired-before", fresh)
        self.assertEqual(snapshot(fresh)["files"], original)

    def test_corrupt_backup_copy_stops_before_any_mutation(self):
        fixture = Fixture(self.tmp)
        original = snapshot(fixture.server)

        def corrupting_copy(source, target):
            shutil.copy2(source, target)
            if Path(source).name == "000007.ldb":
                Path(target).write_bytes(b"torn write")
        out, receipt = self.install(fixture, hooks={"backup_copy": corrupting_copy}, expect=3)
        self.assertEqual(receipt["status"], "REFUSED_BACKUP_UNVERIFIED")
        self.assertIn("Backup hash mismatch", receipt["error"])
        self.assertEqual(snapshot(fixture.server), original)


class PairedRestore(Base):
    def backup(self):
        fixture = Fixture(self.tmp)
        backup = self.tmp / "backup"
        release.create_paired_backup(fixture.server, backup, WORLD, {"exitCode": 0, "runtimeRevision": {"image": "fixture"}})
        return fixture, backup

    def test_incomplete_or_tampered_backups_refused(self):
        fixture, backup = self.backup()
        root = backup / "server"
        cases = {
            "hash": lambda: (root / f"worlds/{WORLD}/level.dat").write_bytes(b"changed"),
            "missing": lambda: (root / f"worlds/{WORLD}/db/000007.ldb").unlink(),
            "extra": lambda: (root / "behavior_packs/new.txt").write_text("unrecorded"),
            "unclean": lambda: self._edit(backup, exitCode=137),
            "no-runtime": lambda: self._edit(backup, runtimeRevision=None),
            "no-world-db": lambda: self._edit(backup, files=[r for r in self._meta(backup)["files"] if "/db/" not in r["path"]],
                                              directories=[d for d in self._meta(backup)["directories"] if "/db" not in d]),
            "no-current": lambda: ((root / f"worlds/{WORLD}/db/CURRENT").unlink(),
                                   self._edit(backup, files=[r for r in self._meta(backup)["files"] if not r["path"].endswith("db/CURRENT")])),
            "no-manifest": lambda: ((root / f"worlds/{WORLD}/db/MANIFEST-000005").unlink(),
                                    self._edit(backup, files=[r for r in self._meta(backup)["files"] if "MANIFEST-" not in r["path"]])),
        }
        expected = {"hash": "hash mismatch", "missing": "Backup file missing", "extra": "Unrecorded or missing",
                    "unclean": "clean stop", "no-runtime": "runtime revision", "no-world-db": "Incomplete paired backup",
                    "no-current": "missing worlds/Central Town Fixture/db/CURRENT", "no-manifest": "missing worlds/Central Town Fixture/db/MANIFEST-000005"}
        for name, damage in cases.items():
            with self.subTest(name=name):
                shutil.rmtree(backup)
                release.create_paired_backup(fixture.server, backup, WORLD, {"exitCode": 0, "runtimeRevision": {"image": "fixture"}})
                damage()
                code, out = run(restorer.main, ["restore", str(backup), str(self.tmp / f"r-{name}")])
                self.assertEqual((code, out["status"]), (2, "REFUSED"), out)
                self.assertIn(expected[name], out["reason"])
                self.assertFalse((self.tmp / f"r-{name}").exists())

    def test_restore_requires_fresh_non_overlapping_destination(self):
        fixture, backup = self.backup()
        existing = self.tmp / "existing"
        existing.mkdir()
        code, out = run(restorer.main, ["restore", str(backup), str(existing)])
        self.assertIn("fresh location", out["reason"])
        code, out = run(restorer.main, ["restore", str(backup), str(backup / "inside")])
        self.assertIn("must not overlap", out["reason"])

    def test_backup_refuses_symlinks(self):
        fixture = Fixture(self.tmp)
        (fixture.server / "link").symlink_to(fixture.server / "server.properties")
        with self.assertRaisesRegex(release.Refusal, "Symlink refused"):
            release.create_paired_backup(fixture.server, self.tmp / "b", WORLD, {"exitCode": 0, "runtimeRevision": {}})

    @staticmethod
    def _meta(backup):
        return json.loads((backup / "paired_backup.json").read_text())

    def _edit(self, backup, **fields):
        meta = self._meta(backup)
        meta.update(fields)
        (backup / "paired_backup.json").write_text(json.dumps(meta))


class LegacyEntryPoints(unittest.TestCase):
    def test_historical_promotion_and_reviewed_installer_refuse_early(self):
        version = HERE.parents[2]
        for script in (version / "deployment/promote.py", HERE / "install_reviewed_candidate.py"):
            with self.subTest(script=script.name):
                result = subprocess.run([sys.executable, str(script)], capture_output=True, text=True, timeout=30,
                                        env={"PATH": "/nonexistent"})  # no docker reachable even if it tried
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("REFUSED", result.stderr)
                self.assertIn("central_town_install.py", result.stderr)


if __name__ == "__main__":
    unittest.main()

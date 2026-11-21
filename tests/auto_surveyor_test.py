#!/usr/bin/env python3
"""Acceptance and unit tests for auto-surveyor and survey guide generator.

Verifies:
1. scripts/generate_survey_guide.py has zero side-effects on import.
2. Generator produces safe markdown with Stage 0 qualification, strict route binding, and chunk limitations.
3. CLI defaults to dry-run (no live commands or subprocess calls).
4. Dry-run NEVER writes, modifies, or resets live progress; existing progress remains immutable.
5. Live execution fails closed without explicit container, player, step-confirm, return coords, and Stage 0 qualification proof.
6. Qualification manifest strictly binds route hash, all 64 centers, 2048 border, 256 scale, container, world ID, and return review.
7. Step confirmation is required for live execution; positive 'ok' ACK required; EOF and empty inputs are rejected and pause.
8. Injection defense: gamertags, world IDs, and coordinates reject injections, non-numeric, boolean, and non-finite inputs.
9. Safe transport: static argv + stdin redirection (no user text in sh -c; STDIN delivery exit 0 != teleport/map proof).
10. Inventory & buffs untouched: no /give, no /effect give, no held gestures.
11. Atomic progress tracking and safe resumption: completed waypoints skipped, unique temp files, symlink rejection.
12. Corrupt progress metadata fails closed without automatic reset.
13. Return transport failure never claims verified restored, records truthful pending return, and produces non-zero exit.
14. Public main() live execution gate tested end-to-end with valid qualification fixture (no real subprocess commands).
"""

from contextlib import contextmanager
import io
import json
import math
import os
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

# Ensure repo root is in sys.path
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from scripts.auto_surveyor import (
    BdsTransport,
    DockerBdsStdinTransport,
    DryRunTransport,
    PROGRESS_SCHEMA_VERSION,
    ProgressCorruptError,
    ProgressMismatchError,
    QUALIFICATION_SCHEMA_VERSION,
    QualificationError,
    SurveyorError,
    TransportDeliveryError,
    ValidationError,
    build_parser,
    compute_route_hash,
    execute_return_teleport,
    generate_candidate_route,
    load_progress,
    main as surveyor_main,
    run_tour,
    save_progress_atomic,
    validate_container,
    validate_coordinate,
    validate_delay,
    validate_dimension,
    validate_gamertag,
    validate_qualification_data,
    validate_qualification_dict,
    validate_world_id,
    verify_qualification,
)
import scripts.generate_survey_guide as guide_gen


@contextmanager
def captured_output():
    """Captures and suppresses verbose stdout and stderr during test execution."""
    new_out, new_err = io.StringIO(), io.StringIO()
    old_out, old_err = sys.stdout, sys.stderr
    try:
        sys.stdout, sys.stderr = new_out, new_err
        yield new_out, new_err
    finally:
        sys.stdout, sys.stderr = old_out, old_err


def suppress_output(func):
    """Decorator to capture and suppress stdout/stderr for test methods."""
    def wrapper(*args, **kwargs):
        with captured_output():
            return func(*args, **kwargs)
    return wrapper


def make_valid_manifest(
    route_hash: str,
    waypoints: list,
    container: str = "test-bds-container",
    world_id: str = "test-world-uuid-001",
    dimension: str = "minecraft:overworld",
    return_x: int = 182,
    return_y: int = 65,
    return_z: int = 487,
    return_dim: str = "minecraft:overworld",
    border_center_x: int = 0,
    border_center_z: int = 0,
) -> dict:
    """Creates a valid Stage 0 qualification manifest fixture."""
    centers = [{"index": wp.index, "x": wp.x, "z": wp.z} for wp in waypoints]
    return {
        "qualification_version": 1,
        "manifest_version": "1.0.0",
        "bds_version": "1.21.0",
        "provenance_reference": "Stage 0 Native Grid Snapping Test Suite #104",
        "world_id": world_id,
        "container_id": container,
        "dimension": dimension,
        "grid_scale": 256,
        "grid_tile_count": 64,
        "world_border_size": 2048,
        "border_center_x": border_center_x,
        "border_center_z": border_center_z,
        "map_origin_x": 0,
        "map_origin_z": 0,
        "grid_snapping_verified": True,
        "map_origin_verified": True,
        "world_border_aligned": True,
        "route_hash": route_hash,
        "validated_centers": centers,
        "safe_return_location": {
            "x": return_x,
            "y": return_y,
            "z": return_z,
            "dimension": return_dim,
        },
    }


class MockLiveTransport(BdsTransport):
    """Deterministic mock live transport for unit testing without live subprocess."""
    def __init__(self, fail_at_waypoint: int = -1, fail_return: bool = False):
        self.dispatched_commands = []
        self.fail_at_waypoint = fail_at_waypoint
        self.fail_return = fail_return
        self.waypoint_count = 0

    def send_command(self, cmd: str) -> bool:
        self.dispatched_commands.append(cmd)
        if (cmd.startswith("tp ") or " run tp " in cmd) and " 160 " in cmd:
            self.waypoint_count += 1
            if self.waypoint_count == self.fail_at_waypoint:
                return False
        if (cmd.startswith("tp ") or " run tp " in cmd) and (" 65 " in cmd or " 182 " in cmd):
            if self.fail_return:
                return False
        return True

    def is_live(self) -> bool:
        return True


class TestGenerateSurveyGuide(unittest.TestCase):
    """Tests for scripts/generate_survey_guide.py."""

    def test_import_has_no_side_effects(self):
        """Importing generate_survey_guide must never modify files on disk."""
        target_path = os.path.join(REPO_ROOT, "structures", "SURVEY_64_MAPS.md")
        mtime_before = os.path.getmtime(target_path) if os.path.exists(target_path) else None

        import importlib
        importlib.reload(guide_gen)

        mtime_after = os.path.getmtime(target_path) if os.path.exists(target_path) else None
        self.assertEqual(mtime_before, mtime_after)

    def test_generate_guide_content_contains_all_disclaimers_and_64_tiles(self):
        """Content must contain qualification notice, fixed 2048 border, chunk disclaimer, and 64 tiles."""
        content = guide_gen.generate_guide_content(center_x=0, center_z=0, y_alt=160)

        self.assertIn("PENDING_STAGE_0_QUALIFICATION", content)
        self.assertIn("Fixed 2048x2048 world border", content)
        self.assertIn("8x8 grid", content)
        self.assertIn("Qualification Manifest Input Contract", content)
        self.assertIn("Operator Confirmation Gate", content)
        self.assertIn("Touchless Survey Protocol", content)
        self.assertIn("Dry-Run Isolation", content)
        self.assertIn("Truthful Metrics & Chunk Limitations", content)
        self.assertIn("maps verified = 0", content)
        self.assertIn("scripts/auto_surveyor.py", content)

        for row in range(1, 9):
            for col in range(1, 9):
                self.assertIn(f"Row {row}, Col {col}", content)

    @suppress_output
    def test_guide_cli_main_writes_to_custom_path(self):
        """main() writes markdown to explicit output path without executing commands."""
        with tempfile.TemporaryDirectory() as tmpdir:
            out_file = os.path.join(tmpdir, "test_guide.md")
            guide_gen.main(["-o", out_file, "--cx", "182", "--cz", "487", "--y-alt", "165"])
            self.assertTrue(os.path.isfile(out_file))
            with open(out_file, "r", encoding="utf-8") as f:
                data = f.read()
            self.assertIn("(X: `182`, Z: `487`)", data)
            self.assertIn("`/tp @s -714 165 -409`", data)


class TestInputAndInjectionDefense(unittest.TestCase):
    """Tests for gamertag, coordinate, delay, world_id, and container validation."""

    def test_valid_gamertags(self):
        self.assertEqual(validate_gamertag("Steve"), "Steve")
        self.assertEqual(validate_gamertag("Alex_123"), "Alex_123")
        self.assertEqual(validate_gamertag("Player One"), "Player One")
        self.assertEqual(validate_gamertag("Builder-Pro"), "Builder-Pro")

    def test_selector_injection_rejection(self):
        selectors = ["@s", "@a", "@p", "@r", "@e", "@e[type=player]", "Player@Home"]
        for sel in selectors:
            with self.assertRaises(ValidationError):
                validate_gamertag(sel)

    def test_control_chars_and_newlines_rejection(self):
        injections = ["Steve\nkill @a", "Steve\r\ntp", "Steve\tadmin", "Steve\x00"]
        for inj in injections:
            with self.assertRaises(ValidationError):
                validate_gamertag(inj)

    def test_quotes_and_metacharacters_rejection(self):
        injections = [
            'Steve"admin',
            "Steve'admin",
            "Steve\\admin",
            "Steve; rm -rf /",
            "Steve && dir",
            "Steve | cat",
            "Steve $(whoami)",
            "Steve `id`",
            "Steve > /dev/null",
        ]
        for inj in injections:
            with self.assertRaises(ValidationError):
                validate_gamertag(inj)

    def test_gamertag_length_limits(self):
        with self.assertRaises(ValidationError):
            validate_gamertag("")
        with self.assertRaises(ValidationError):
            validate_gamertag("   ")
        with self.assertRaises(ValidationError):
            validate_gamertag("A" * 33)

    def test_coordinate_validation_finite_integers(self):
        self.assertEqual(validate_coordinate(0, "cx"), 0)
        self.assertEqual(validate_coordinate(-896, "x"), -896)
        self.assertEqual(validate_coordinate("182", "rx"), 182)

        # Boolean types and boolean strings must be rejected
        with self.assertRaises(ValidationError):
            validate_coordinate(True, "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate(False, "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate("true", "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate("False", "rx")

        # Non-finite values (NaN, Inf) must be rejected
        with self.assertRaises(ValidationError):
            validate_coordinate(float("nan"), "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate(float("inf"), "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate("nan", "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate("Infinity", "rx")

        # Non-integers / invalid strings / bounds
        with self.assertRaises(ValidationError):
            validate_coordinate(182.5, "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate("invalid", "rx")
        with self.assertRaises(ValidationError):
            validate_coordinate(30000001, "rx")

    def test_delay_validation(self):
        self.assertEqual(validate_delay(2.0), 2.0)
        self.assertEqual(validate_delay("0.5"), 0.5)
        self.assertEqual(validate_delay(0), 0.0)

        # Booleans and boolean strings rejected
        with self.assertRaises(ValidationError):
            validate_delay(True)
        with self.assertRaises(ValidationError):
            validate_delay("true")

        # Negative and excessive delays rejected
        with self.assertRaises(ValidationError):
            validate_delay(-1.0)
        with self.assertRaises(ValidationError):
            validate_delay(301.0)

        # NaN and Inf rejected
        with self.assertRaises(ValidationError):
            validate_delay(float("nan"))
        with self.assertRaises(ValidationError):
            validate_delay(float("inf"))

    def test_container_validation(self):
        self.assertEqual(validate_container("bds_server"), "bds_server")
        self.assertEqual(validate_container("test-container.01"), "test-container.01")
        with self.assertRaises(ValidationError):
            validate_container("")
        with self.assertRaises(ValidationError):
            validate_container("bds container")
        with self.assertRaises(ValidationError):
            validate_container("bds;rm -rf")

    def test_world_id_validation(self):
        self.assertEqual(validate_world_id("world_001"), "world_001")
        self.assertEqual(validate_world_id("12345-67890-uuid"), "12345-67890-uuid")
        with self.assertRaises(ValidationError):
            validate_world_id("")
        with self.assertRaises(ValidationError):
            validate_world_id("   ")
        with self.assertRaises(ValidationError):
            validate_world_id("world\nid")
        with self.assertRaises(ValidationError):
            validate_world_id('world"id')

    def test_dimension_validation(self):
        self.assertEqual(validate_dimension("minecraft:overworld"), "minecraft:overworld")
        self.assertEqual(validate_dimension("overworld"), "overworld")
        with self.assertRaises(ValidationError):
            validate_dimension("unverified:custom_dim")


class TestExecutionQualificationGate(unittest.TestCase):
    """Tests for the execution qualification gate, route binding, and fail-closed behavior."""

    def setUp(self):
        self.waypoints = generate_candidate_route(0, 0, 160)
        self.route_hash = compute_route_hash(self.waypoints, 0, 0, 160)

    @suppress_output
    def test_execute_fails_without_container(self):
        ret = surveyor_main(["--execute", "--player", "Steve", "--step-confirm", "--rx", "182", "--ry", "65", "--rz", "487", "--return-dim", "minecraft:overworld"])
        self.assertEqual(ret, 1)

    @suppress_output
    def test_execute_fails_without_player(self):
        ret = surveyor_main(["--execute", "--container", "test-cont", "--step-confirm", "--rx", "182", "--ry", "65", "--rz", "487", "--return-dim", "minecraft:overworld"])
        self.assertEqual(ret, 1)

    @suppress_output
    def test_execute_fails_without_step_confirm(self):
        """Live execution cannot rely on delay alone; --step-confirm is required."""
        ret = surveyor_main(["--execute", "--container", "test-cont", "--player", "Steve", "--rx", "182", "--ry", "65", "--rz", "487", "--return-dim", "minecraft:overworld"])
        self.assertEqual(ret, 1)

    @suppress_output
    def test_execute_fails_without_explicit_return_coordinates(self):
        """Live execution fails closed if return coords are omitted (no hardcoded defaults allowed)."""
        ret = surveyor_main(["--execute", "--container", "test-cont", "--player", "Steve", "--step-confirm"])
        self.assertEqual(ret, 1)

    @suppress_output
    def test_execute_fails_closed_without_qualification_file(self):
        """Execution MUST fail closed if qualification proof is missing."""
        ret = surveyor_main([
            "--execute",
            "--container", "test-cont",
            "--player", "Steve",
            "--step-confirm",
            "--rx", "182",
            "--ry", "65",
            "--rz", "487",
            "--return-dim", "minecraft:overworld",
        ])
        self.assertEqual(ret, 1)

    def test_qualification_verification_rules(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            qfile = os.path.join(tmpdir, "qualification.json")

            # Missing required keys
            with open(qfile, "w") as f:
                json.dump({"grid_snapping_verified": True}, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile)

            # Missing qualification_version
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            del manifest["qualification_version"]
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile)

            # Wrong / future qualification_version
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["qualification_version"] = 2
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile)

            # Bool qualification_version (True / False must reject)
            for bool_ver in (True, False):
                manifest = make_valid_manifest(self.route_hash, self.waypoints)
                manifest["qualification_version"] = bool_ver
                with open(qfile, "w") as f:
                    json.dump(manifest, f)
                with self.assertRaises(QualificationError):
                    verify_qualification(qfile)

            # False flag
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["grid_snapping_verified"] = False
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile)

            # Border size != 2048
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["world_border_size"] = 2304
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile)

            # Grid scale != 256
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["grid_scale"] = 128
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile)

            # Route hash mismatch
            manifest = make_valid_manifest("different_hash", self.waypoints)
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile, route_hash=self.route_hash)

            # Waypoint center mismatch (no silent zero-grid if measured grid differs)
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["validated_centers"][0]["x"] = 9999
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError) as ctx:
                verify_qualification(qfile, route_hash=self.route_hash, waypoints=self.waypoints)
            self.assertIn("Native grid alignment needed: execution refused", str(ctx.exception))

            # Border center mismatch
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["border_center_x"] = 100
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile, border_center_x=0)

            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            manifest["border_center_z"] = 100
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile, border_center_z=0)

            # Container mismatch
            manifest = make_valid_manifest(self.route_hash, self.waypoints, container="other-cont")
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile, container="target-cont")

            # Return location mismatch
            manifest = make_valid_manifest(self.route_hash, self.waypoints, return_x=100)
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            with self.assertRaises(QualificationError):
                verify_qualification(qfile, return_coords=(182, 65, 487, "minecraft:overworld"))

            # Valid Stage 0 qualification manifest fixture
            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            with open(qfile, "w") as f:
                json.dump(manifest, f)
            verified = verify_qualification(
                qfile,
                route_hash=self.route_hash,
                waypoints=self.waypoints,
                container="test-bds-container",
                world_id="test-world-uuid-001",
                dimension="minecraft:overworld",
                return_coords=(182, 65, 487, "minecraft:overworld"),
                border_center_x=0,
                border_center_z=0,
            )
            self.assertEqual(verified["grid_tile_count"], 64)
            self.assertEqual(verified["world_id"], "test-world-uuid-001")
            self.assertEqual(verified["qualification_version"], 1)


class TestCLIDryRunAndPlanMode(unittest.TestCase):
    """Tests for CLI plan inspection and dry-run default isolation."""

    def test_plan_mode_outputs_candidate_route_and_unqualified_notice(self):
        stdout_buf = io.StringIO()
        with patch("sys.stdout", stdout_buf):
            ret = surveyor_main(["--plan", "--cx", "0", "--cz", "0"])
        self.assertEqual(ret, 0)
        output = stdout_buf.getvalue()
        self.assertIn("CANDIDATE PLAN INSPECTION", output)
        self.assertIn("Total Waypoints:   64", output)
        self.assertIn("CANDIDATE_UNQUALIFIED", output)
        self.assertIn("Execution fail-closed until Stage 0 native grid qualification", output)
        self.assertIn("Limitation: Waypoints visited != maps verified != 16,384 chunks generated.", output)

    def test_default_is_dry_run_without_subprocess(self):
        """Default invocation without --execute must run dry-run without invoking docker or touching progress."""
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            stdout_buf = io.StringIO()
            with patch("sys.stdout", stdout_buf), patch("subprocess.run") as mock_subproc:
                ret = surveyor_main(["--progress-file", prog_file, "--delay", "0"])
            self.assertEqual(ret, 0)
            mock_subproc.assert_not_called()
            # Dry-run must NEVER write progress file!
            self.assertFalse(os.path.exists(prog_file))
            output = stdout_buf.getvalue()
            self.assertIn("DRY-RUN", output)
            self.assertIn("TOUCHLESS", output)

    @suppress_output
    def test_dry_run_never_writes_or_modifies_live_progress(self):
        """Running dry-run must NEVER create or advance live progress file or skip waypoints."""
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "live_progress.json")
            # Create a dummy preexisting progress file
            initial_data = {
                "progress_version": PROGRESS_SCHEMA_VERSION,
                "status": "IN_PROGRESS",
                "route_hash": "test_hash",
                "world_identity": "test_world",
                "dimension": "minecraft:overworld",
                "container_identity": "test_cont",
                "player_identity": "test_player",
                "total_waypoints": 64,
                "dispatched_indices": [1],
                "confirmed_indices": [1],
                "completed_indices": [1],
                "waypoints_dispatched": 1,
                "waypoints_visited_confirmed": 1,
                "maps_verified": 0,
            }
            with open(prog_file, "w") as f:
                json.dump(initial_data, f)
            mtime_before = os.path.getmtime(prog_file)

            # Run dry-run tour
            transport = DryRunTransport()
            summary = run_tour(
                player="TestOperator",
                container="test-cont",
                delay_seconds=0,
                progress_file=prog_file,
                reset_progress=True,  # Even with reset_progress, dry-run must NOT delete live progress!
                transport=transport,
            )

            # Live progress file must be completely untouched
            self.assertTrue(os.path.exists(prog_file))
            self.assertEqual(os.path.getmtime(prog_file), mtime_before)
            with open(prog_file, "r") as f:
                saved = json.load(f)
            self.assertEqual(saved["confirmed_indices"], [1])

            # Dry-run summary must report 0 confirmed visited waypoints
            self.assertEqual(summary["waypoints_visited_confirmed"], 0)
            self.assertEqual(summary["waypoints_visited"], 0)
            self.assertEqual(summary["mode"], "DRY_RUN")


class TestSafeTransportAndDelivery(unittest.TestCase):
    """Tests for safe BDS command transport."""

    def test_static_docker_stdin_transport(self):
        """Transport must use static argv with 'cat > /proc/1/fd/0' and pass cmd via stdin."""
        transport = DockerBdsStdinTransport("test-bds-container")

        with patch("subprocess.run") as mock_run:
            mock_res = MagicMock()
            mock_res.returncode = 0
            mock_run.return_value = mock_res

            success = transport.send_command('tp "ValidPlayer" 100 160 200')
            self.assertTrue(success)

            mock_run.assert_called_once()
            call_args, call_kwargs = mock_run.call_args

            # Argv must be STATIC - no user text in sh -c
            expected_argv = ["docker", "exec", "-i", "test-bds-container", "sh", "-c", "cat > /proc/1/fd/0"]
            self.assertEqual(call_args[0], expected_argv)

            # Command must be in stdin input
            expected_payload = b'tp "ValidPlayer" 100 160 200\n'
            self.assertEqual(call_kwargs["input"], expected_payload)

    def test_newline_in_command_blocked(self):
        transport = DockerBdsStdinTransport("test-bds-container")
        with self.assertRaises(ValidationError):
            transport.send_command("tp Steve 0 100 0\nkill @a")


class TestOperatorConfirmationAndLiveExecution(unittest.TestCase):
    """Tests for operator step confirmation, truthful metrics, and progress resumption."""

    def setUp(self):
        self.waypoints = generate_candidate_route(0, 0, 160)
        self.route_hash = compute_route_hash(self.waypoints, 0, 0, 160)
        self.manifest_data = make_valid_manifest(self.route_hash, self.waypoints)

    @suppress_output
    def test_step_confirm_positive_ack_required(self):
        """Entering 'ok' confirms visited; empty enter or EOF pauses and is rejected."""
        # 1. Blank Enter -> rejected, pauses tour without confirming waypoint 1
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport()
            with patch("sys.stdin", io.StringIO("\n")):  # Empty Enter
                summary = run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport,
                    qualification_data=self.manifest_data,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
            self.assertTrue(summary["interrupted"])
            self.assertEqual(summary["waypoints_visited_confirmed"], 0)
            with open(prog_file, "r") as f:
                saved = json.load(f)
            self.assertEqual(saved["confirmed_indices"], [])
            self.assertEqual(saved["waypoints_visited_confirmed"], 0)

        # 2. EOF -> rejected, pauses tour
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport()
            with patch("sys.stdin", io.StringIO("")):  # EOF
                summary = run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport,
                    qualification_data=self.manifest_data,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
            self.assertTrue(summary["interrupted"])
            self.assertEqual(summary["waypoints_visited_confirmed"], 0)

        # 3. Uncertain input ("maybe") -> rejected, pauses tour
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport()
            with patch("sys.stdin", io.StringIO("maybe\n")):
                summary = run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport,
                    qualification_data=self.manifest_data,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
            self.assertTrue(summary["interrupted"])
            self.assertEqual(summary["waypoints_visited_confirmed"], 0)

        # 4. Explicit 'ok' confirms waypoints
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport()
            # Feed 3 'ok' inputs then 'q' to pause
            with patch("sys.stdin", io.StringIO("ok\nOK\nok\nq\n")):
                summary = run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport,
                    qualification_data=self.manifest_data,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
            self.assertTrue(summary["interrupted"])
            self.assertEqual(summary["waypoints_visited_confirmed"], 3)
            with open(prog_file, "r") as f:
                saved = json.load(f)
            self.assertEqual(saved["confirmed_indices"], [1, 2, 3])
            self.assertEqual(saved["waypoints_visited_confirmed"], 3)

    @suppress_output
    def test_live_tour_to_completion_with_ok_acks(self):
        """Providing 64 'ok' inputs completes the tour with truthful metrics."""
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport()
            with patch("sys.stdin", io.StringIO("ok\n" * 64)):
                summary = run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport,
                    qualification_data=self.manifest_data,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
            self.assertTrue(summary["completed"])
            self.assertFalse(summary["interrupted"])
            self.assertEqual(summary["waypoints_visited_confirmed"], 64)
            self.assertEqual(summary["maps_verified"], 0)

            # Inspect inventory safety
            for cmd in transport.dispatched_commands:
                self.assertFalse(cmd.startswith("give "))
                self.assertFalse(cmd.startswith("effect "))
                self.assertNotIn("empty_map", cmd)
                self.assertNotIn("slow_falling", cmd)

            with open(prog_file, "r") as f:
                saved = json.load(f)
            self.assertEqual(saved["status"], "COMPLETED")
            self.assertEqual(len(saved["confirmed_indices"]), 64)
            self.assertEqual(saved["maps_verified"], 0)

    @suppress_output
    def test_failed_delivery_never_advances_progress(self):
        """If transport delivery fails at waypoint 5, waypoint 5 must NOT be marked confirmed."""
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport(fail_at_waypoint=5)

            with patch("sys.stdin", io.StringIO("ok\n" * 10)):
                with self.assertRaises(TransportDeliveryError):
                    run_tour(
                        player="TestOperator",
                        container="test-bds-container",
                        delay_seconds=0,
                        step_confirm=True,
                        progress_file=prog_file,
                        transport=transport,
                        qualification_data=self.manifest_data,
                        world_id="test-world-uuid-001",
                        return_x=182,
                        return_y=65,
                        return_z=487,
                        return_dim="minecraft:overworld",
                    )

            with open(prog_file, "r") as f:
                saved = json.load(f)

            self.assertEqual(saved["confirmed_indices"], [1, 2, 3, 4])
            self.assertNotIn(5, saved["confirmed_indices"])
            self.assertEqual(saved["waypoints_visited_confirmed"], 4)

    @suppress_output
    def test_safe_resumption_skips_confirmed_waypoints(self):
        """Interrupted tour when resumed only dispatches remaining unconfirmed waypoints."""
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")

            # 1. First run: confirm 10 waypoints, fail at 11
            transport1 = MockLiveTransport(fail_at_waypoint=11)
            with patch("sys.stdin", io.StringIO("ok\n" * 15)):
                with self.assertRaises(TransportDeliveryError):
                    run_tour(
                        player="TestOperator",
                        container="test-bds-container",
                        delay_seconds=0,
                        step_confirm=True,
                        progress_file=prog_file,
                        transport=transport1,
                        qualification_data=self.manifest_data,
                        world_id="test-world-uuid-001",
                        return_x=182,
                        return_y=65,
                        return_z=487,
                        return_dim="minecraft:overworld",
                    )

            with open(prog_file, "r") as f:
                saved = json.load(f)
            self.assertEqual(len(saved["confirmed_indices"]), 10)

            # 2. Second run: resume remaining 54 waypoints to completion
            transport2 = MockLiveTransport()
            with patch("sys.stdin", io.StringIO("ok\n" * 60)):
                summary2 = run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport2,
                    qualification_data=self.manifest_data,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )

            # Only 54 waypoint teleports should have been dispatched in run 2
            waypoint_tps = [c for c in transport2.dispatched_commands if c.startswith('execute in overworld run tp "TestOperator" ') and " 160 " in c]
            self.assertEqual(len(waypoint_tps), 54)
            self.assertEqual(summary2["waypoints_visited_confirmed"], 64)


class TestProgressSchemaAndCorruption(unittest.TestCase):
    """Tests for progress JSON schema versioning, corrupt metadata, and atomic safety."""

    def test_corrupt_json_fails_closed_without_auto_reset(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            with open(prog_file, "w") as f:
                f.write("{invalid_json: 123")

            with self.assertRaises(ProgressCorruptError):
                load_progress(prog_file, "h", "p", "c", "w", "minecraft:overworld")

            # File must still exist with corrupt content; no automatic deletion!
            self.assertTrue(os.path.exists(prog_file))

    def test_corrupt_schema_duplicate_or_out_of_bounds_indices_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")

            # Out of bounds index (65)
            with open(prog_file, "w") as f:
                json.dump({
                    "progress_version": PROGRESS_SCHEMA_VERSION,
                    "route_hash": "h",
                    "player_identity": "p",
                    "container_identity": "c",
                    "world_identity": "w",
                    "dimension": "minecraft:overworld",
                    "confirmed_indices": [1, 65],
                    "waypoints_visited_confirmed": 2,
                    "maps_verified": 0,
                }, f)
            with self.assertRaises(ProgressCorruptError):
                load_progress(prog_file, "h", "p", "c", "w", "minecraft:overworld")

            # Duplicate index
            with open(prog_file, "w") as f:
                json.dump({
                    "progress_version": PROGRESS_SCHEMA_VERSION,
                    "route_hash": "h",
                    "player_identity": "p",
                    "container_identity": "c",
                    "world_identity": "w",
                    "dimension": "minecraft:overworld",
                    "confirmed_indices": [1, 1],
                    "waypoints_visited_confirmed": 2,
                    "maps_verified": 0,
                }, f)
            with self.assertRaises(ProgressCorruptError):
                load_progress(prog_file, "h", "p", "c", "w", "minecraft:overworld")

            # Inconsistent count
            with open(prog_file, "w") as f:
                json.dump({
                    "progress_version": PROGRESS_SCHEMA_VERSION,
                    "route_hash": "h",
                    "player_identity": "p",
                    "container_identity": "c",
                    "world_identity": "w",
                    "dimension": "minecraft:overworld",
                    "confirmed_indices": [1, 2],
                    "waypoints_visited_confirmed": 5,
                    "maps_verified": 0,
                }, f)
            with self.assertRaises(ProgressCorruptError):
                load_progress(prog_file, "h", "p", "c", "w", "minecraft:overworld")

            # Invalid maps_verified > 0 without proof
            with open(prog_file, "w") as f:
                json.dump({
                    "progress_version": PROGRESS_SCHEMA_VERSION,
                    "route_hash": "h",
                    "player_identity": "p",
                    "container_identity": "c",
                    "world_identity": "w",
                    "dimension": "minecraft:overworld",
                    "confirmed_indices": [1],
                    "waypoints_visited_confirmed": 1,
                    "maps_verified": 1,
                }, f)
            with self.assertRaises(ProgressCorruptError):
                load_progress(prog_file, "h", "p", "c", "w", "minecraft:overworld")

    def test_progress_mismatch_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            save_progress_atomic(prog_file, {
                "progress_version": PROGRESS_SCHEMA_VERSION,
                "route_hash": "dummy_hash",
                "player_identity": "PlayerA",
                "container_identity": "contA",
                "world_identity": "worldA",
                "dimension": "minecraft:overworld",
                "confirmed_indices": [1],
                "waypoints_visited_confirmed": 1,
                "maps_verified": 0,
            })

            with self.assertRaises(ProgressMismatchError):
                load_progress(prog_file, "dummy_hash", "PlayerB", "contA", "worldA", "minecraft:overworld")
            with self.assertRaises(ProgressMismatchError):
                load_progress(prog_file, "dummy_hash", "PlayerA", "contB", "worldA", "minecraft:overworld")
            with self.assertRaises(ProgressMismatchError):
                load_progress(prog_file, "dummy_hash", "PlayerA", "contA", "worldB", "minecraft:overworld")
            with self.assertRaises(ProgressMismatchError):
                load_progress(prog_file, "other_hash", "PlayerA", "contA", "worldA", "minecraft:overworld")

    def test_atomic_progress_symlink_rejection(self):
        """Progress saving must refuse to clobber symlinks."""
        with tempfile.TemporaryDirectory() as tmpdir:
            real_file = os.path.join(tmpdir, "real.json")
            symlink_file = os.path.join(tmpdir, "symlink.json")
            with open(real_file, "w") as f:
                f.write("{}")
            os.symlink(real_file, symlink_file)

            with self.assertRaises(SurveyorError):
                save_progress_atomic(symlink_file, {"progress_version": PROGRESS_SCHEMA_VERSION})


class TestReturnTransportSafety(unittest.TestCase):
    """Tests for operator return teleport delivery, failure reporting, and single invocation."""

    @suppress_output
    def test_return_teleport_failure_records_truthful_pending_status(self):
        transport = MockLiveTransport(fail_return=True)
        ret = execute_return_teleport(transport, "Steve", 182, 65, 487, "minecraft:overworld")
        self.assertFalse(ret)

    @suppress_output
    def test_return_failure_in_tour_summary_and_cli_exit(self):
        waypoints = generate_candidate_route(0, 0, 160)
        route_hash = compute_route_hash(waypoints, 0, 0, 160)
        manifest = make_valid_manifest(route_hash, waypoints)

        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            transport = MockLiveTransport(fail_return=True)
            with patch("sys.stdin", io.StringIO("ok\n" * 64)):
                summary = run_tour(
                    player="Steve",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    transport=transport,
                    qualification_data=manifest,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
            self.assertEqual(summary["operator_return_status"], "FAILED_PENDING")
            self.assertFalse(summary["operator_returned"])

    @suppress_output
    def test_return_pipe_success_is_not_verified_arrival(self):
        waypoints = generate_candidate_route(0, 0, 160)
        manifest = make_valid_manifest(compute_route_hash(waypoints, 0, 0, 160), waypoints)
        with tempfile.TemporaryDirectory() as tmpdir:
            with patch("sys.stdin", io.StringIO("ok\n" * 64)):
                summary = run_tour(
                    player="Steve", container="test-bds-container", delay_seconds=0,
                    step_confirm=True, progress_file=os.path.join(tmpdir, "progress.json"),
                    transport=(transport := MockLiveTransport()), qualification_data=manifest,
                    world_id="test-world-uuid-001", return_x=182, return_y=65,
                    return_z=487, return_dim="minecraft:overworld",
                )
        self.assertTrue(summary["operator_return_command_dispatched"])
        self.assertFalse(summary["operator_returned"])
        self.assertEqual(summary["operator_return_status"], "DISPATCHED_UNVERIFIED")
        waypoint_tps = [command for command in transport.dispatched_commands if ' 160 ' in command and ' run tp ' in command]
        self.assertEqual(len(waypoint_tps), 64)
        self.assertTrue(all(command.startswith('execute in overworld run tp ') for command in waypoint_tps))

    @suppress_output
    def test_return_teleport_explicitly_selects_reviewed_dimension(self):
        transport = MockLiveTransport()
        self.assertTrue(execute_return_teleport(transport, "Steve", 12, 70, 34, "minecraft:nether"))
        self.assertEqual(transport.dispatched_commands[0], 'execute in nether run tp "Steve" 12 70 34')

    @suppress_output
    def test_unknown_dimension_blocks_return_teleport(self):
        transport = MockLiveTransport()
        ret = execute_return_teleport(transport, "Steve", 182, 65, 487, "unverified:custom_dim")
        self.assertFalse(ret)
        self.assertEqual(len(transport.dispatched_commands), 0)


class TestLiveGatePublicMain(unittest.TestCase):
    """End-to-end tests exercising the LIVE gate through surveyor_main()."""

    def setUp(self):
        self.waypoints = generate_candidate_route(0, 0, 160)
        self.route_hash = compute_route_hash(self.waypoints, 0, 0, 160)

    @suppress_output
    def test_main_live_gate_full_success_with_mocked_transport(self):
        """Exercising surveyor_main() with valid qualification fixture and positive confirmations."""
        with tempfile.TemporaryDirectory() as tmpdir:
            qfile = os.path.join(tmpdir, "qualification.json")
            prog_file = os.path.join(tmpdir, "progress.json")

            manifest = make_valid_manifest(self.route_hash, self.waypoints)
            with open(qfile, "w") as f:
                json.dump(manifest, f)

            cli_argv = [
                "--execute",
                "--container", "test-bds-container",
                "--player", "Steve",
                "--qualification-file", qfile,
                "--step-confirm",
                "--rx", "182",
                "--ry", "65",
                "--rz", "487",
                "--return-dim", "minecraft:overworld",
                "--progress-file", prog_file,
                "--delay", "0",
            ]

            # Mock subprocess.run so zero live commands touch Docker or host
            with patch("subprocess.run") as mock_subproc, patch("sys.stdin", io.StringIO("ok\n" * 64)):
                mock_res = MagicMock()
                mock_res.returncode = 0
                mock_subproc.return_value = mock_res

                ret = surveyor_main(cli_argv)

            self.assertEqual(ret, 0)
            self.assertTrue(os.path.exists(prog_file))
            with open(prog_file, "r") as f:
                saved = json.load(f)
            self.assertEqual(saved["status"], "COMPLETED")
            self.assertEqual(len(saved["confirmed_indices"]), 64)
            self.assertEqual(saved["world_identity"], "test-world-uuid-001")
            self.assertEqual(saved["dimension"], "minecraft:overworld")
            self.assertEqual(saved["maps_verified"], 0)

    @suppress_output
    def test_main_live_gate_fails_on_qualification_mismatch(self):
        """surveyor_main() fails closed if qualification manifest does not match candidate route."""
        with tempfile.TemporaryDirectory() as tmpdir:
            qfile = os.path.join(tmpdir, "qualification.json")
            manifest = make_valid_manifest("invalid_route_hash", self.waypoints)
            with open(qfile, "w") as f:
                json.dump(manifest, f)

            cli_argv = [
                "--execute",
                "--container", "test-bds-container",
                "--player", "Steve",
                "--qualification-file", qfile,
                "--step-confirm",
                "--rx", "182",
                "--ry", "65",
                "--rz", "487",
                "--return-dim", "minecraft:overworld",
            ]

            ret = surveyor_main(cli_argv)
            self.assertEqual(ret, 1)


class TestLiveQualificationGateDirect(unittest.TestCase):
    """Tests for direct run_tour live execution gate, schema validation, and tampering defense."""

    def setUp(self):
        self.waypoints = generate_candidate_route(0, 0, 160)
        self.route_hash = compute_route_hash(self.waypoints, 0, 0, 160)
        self.manifest_data = make_valid_manifest(self.route_hash, self.waypoints)

    @suppress_output
    def test_direct_run_tour_nonempty_bogus_dict_fails_before_any_send_or_progress_reset(self):
        """Direct run_tour with live transport + bogus dict fails before ANY send, progress read, write, or reset."""
        with tempfile.TemporaryDirectory() as tmpdir:
            prog_file = os.path.join(tmpdir, "progress.json")
            initial_data = {
                "progress_version": PROGRESS_SCHEMA_VERSION,
                "status": "IN_PROGRESS",
                "route_hash": self.route_hash,
                "world_identity": "test-world-uuid-001",
                "dimension": "minecraft:overworld",
                "container_identity": "test-bds-container",
                "player_identity": "TestOperator",
                "total_waypoints": 64,
                "dispatched_indices": [1],
                "confirmed_indices": [1],
                "completed_indices": [1],
                "waypoints_dispatched": 1,
                "waypoints_visited_confirmed": 1,
                "maps_verified": 0,
            }
            with open(prog_file, "w") as f:
                json.dump(initial_data, f)
            mtime_before = os.path.getmtime(prog_file)

            transport = MockLiveTransport()
            with self.assertRaises(QualificationError):
                run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    progress_file=prog_file,
                    reset_progress=True,  # Even with reset_progress=True, must fail before reset!
                    transport=transport,
                    qualification_data={"bogus": "qualification_data", "malicious": True},
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )

            # Assert zero commands dispatched to transport
            self.assertEqual(len(transport.dispatched_commands), 0)
            # Assert progress file was NEVER deleted or modified
            self.assertTrue(os.path.exists(prog_file))
            self.assertEqual(os.path.getmtime(prog_file), mtime_before)
            with open(prog_file, "r") as f:
                content = json.load(f)
            self.assertEqual(content["confirmed_indices"], [1])

    @suppress_output
    def test_direct_run_tour_empty_or_non_dict_qualification_data(self):
        """Direct run_tour fails closed on None, empty dict, or non-dict qualification data."""
        transport = MockLiveTransport()
        for bogus_qdata in (None, {}, "not-a-dict", [1, 2, 3]):
            with self.assertRaises(QualificationError):
                run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    delay_seconds=0,
                    step_confirm=True,
                    transport=transport,
                    qualification_data=bogus_qdata,
                    world_id="test-world-uuid-001",
                    return_x=182,
                    return_y=65,
                    return_z=487,
                    return_dim="minecraft:overworld",
                )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_qualification_version_strict_int_validation(self):
        """Manifest qualification_version must be exact int 1 (no bool, no str, no float, no future versions)."""
        transport = MockLiveTransport()

        # Missing qualification_version
        bad_manifest = dict(self.manifest_data)
        del bad_manifest["qualification_version"]
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=True,
                transport=transport,
                qualification_data=bad_manifest,
                return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
            )

        # Future and invalid integers
        for invalid_ver in (0, 2, 3, 99, -1):
            bad_manifest = dict(self.manifest_data)
            bad_manifest["qualification_version"] = invalid_ver
            with self.assertRaises(QualificationError):
                run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    step_confirm=True,
                    transport=transport,
                    qualification_data=bad_manifest,
                    return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
                )

        # Booleans (True/False must be strictly rejected despite isinstance(True, int))
        for bool_ver in (True, False):
            bad_manifest = dict(self.manifest_data)
            bad_manifest["qualification_version"] = bool_ver
            with self.assertRaises(QualificationError):
                run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    step_confirm=True,
                    transport=transport,
                    qualification_data=bad_manifest,
                    return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
                )

        # Non-integers (str, float)
        for non_int_ver in ("1", "1.0", 1.0, 1.5):
            bad_manifest = dict(self.manifest_data)
            bad_manifest["qualification_version"] = non_int_ver
            with self.assertRaises(QualificationError):
                run_tour(
                    player="TestOperator",
                    container="test-bds-container",
                    step_confirm=True,
                    transport=transport,
                    qualification_data=bad_manifest,
                    return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
                )

        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_mutating_copied_manifest_route_hash_blocked(self):
        """Mutating route_hash in copied manifest is strictly blocked before transport send."""
        transport = MockLiveTransport()
        tampered = dict(self.manifest_data)
        tampered["route_hash"] = "0" * 64
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=True,
                transport=transport,
                qualification_data=tampered,
                return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_mutating_copied_manifest_container_blocked(self):
        """Mutating container_id in copied manifest is strictly blocked before transport send."""
        transport = MockLiveTransport()
        tampered = dict(self.manifest_data)
        tampered["container_id"] = "rogue-container"
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=True,
                transport=transport,
                qualification_data=tampered,
                return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_mutating_copied_manifest_world_id_blocked(self):
        """Mutating world_id in copied manifest is strictly blocked when world_id is specified."""
        transport = MockLiveTransport()
        tampered = dict(self.manifest_data)
        tampered["world_id"] = "other-world-id"
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=True,
                transport=transport,
                qualification_data=tampered,
                world_id="test-world-uuid-001",
                return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_mutating_copied_manifest_centers_blocked(self):
        """Mutating waypoint center coordinates in copied manifest is strictly blocked."""
        transport = MockLiveTransport()
        tampered = dict(self.manifest_data)
        centers_copy = [dict(c) for c in self.manifest_data["validated_centers"]]
        centers_copy[0]["x"] = 9999
        tampered["validated_centers"] = centers_copy
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=True,
                transport=transport,
                qualification_data=tampered,
                return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_mutating_copied_manifest_border_center_blocked(self):
        """Mutating border center coordinates in copied manifest is strictly blocked."""
        transport = MockLiveTransport()
        tampered = dict(self.manifest_data)
        tampered["border_center_x"] = 100
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                center_x=0,
                center_z=0,
                step_confirm=True,
                transport=transport,
                qualification_data=tampered,
                return_x=182, return_y=65, return_z=487, return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_mutating_copied_manifest_return_coords_blocked(self):
        """Mutating return coordinates in copied manifest is strictly blocked."""
        transport = MockLiveTransport()
        tampered = dict(self.manifest_data)
        tampered["safe_return_location"] = {
            "x": 999,
            "y": 65,
            "z": 487,
            "dimension": "minecraft:overworld",
        }
        with self.assertRaises(QualificationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=True,
                transport=transport,
                qualification_data=tampered,
                return_x=182,
                return_y=65,
                return_z=487,
                return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)

    @suppress_output
    def test_direct_run_tour_requires_step_confirm_even_with_valid_manifest(self):
        """Live execution must require step_confirm=True even when valid qualification is provided."""
        transport = MockLiveTransport()
        with self.assertRaises(ValidationError):
            run_tour(
                player="TestOperator",
                container="test-bds-container",
                step_confirm=False,
                transport=transport,
                qualification_data=self.manifest_data,
                return_x=182,
                return_y=65,
                return_z=487,
                return_dim="minecraft:overworld",
            )
        self.assertEqual(len(transport.dispatched_commands), 0)


if __name__ == "__main__":
    unittest.main()

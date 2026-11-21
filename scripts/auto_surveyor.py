#!/usr/bin/env python3
"""Auto-Surveyor: Safe operator CLI for 64-Grid Realm Map Survey.

Key Safety Guarantees:
- Dry-run by default: no subprocess or live container commands executed unless explicit --execute is supplied.
- Execution gate: --execute fails closed unless explicit verified native map grid qualification proof is provided.
- Manifest binding: qualification manifest strictly binds route hash, all 64 centers, 2048 border, 256 scale, container, and world ID.
- Manifest is input contract: manifest itself is NOT native runtime proof; runtime BDS qualification remains pending.
- No production default container: explicit --container must be provided for live execution.
- No player autochoose: explicit --player must be provided for live execution.
- Injection defense: strict gamertag, world ID, and coordinate validation (rejects @ selectors, newlines, quotes, backslashes, control characters).
- Safe transport: static argv + stdin redirect (no user text interpolated into sh -c; STDIN delivery exit 0 != teleport/map proof).
- Operator confirmation required: --step-confirm required for live execution; positive 'ok' ack required; EOF/blank rejected.
- Truthful metrics: separates waypoints dispatched vs visited confirmed vs maps verified (strictly 0 until native proof).
- Progress isolation: dry-run NEVER reads, writes, resets, or advances live progress; live progress is immutable during dry-run.
- Resumable atomic progress: atomic file replacement with unique temp file, symlink rejection, and fail-closed corrupt validation.
- Safe operator return: explicit return coordinates matching qualification review; failure leaves truthful pending status.
"""

import argparse
import dataclasses
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time
from typing import Any, Dict, List, Optional, Tuple

RELATIVE_OFFSETS = [-896, -640, -384, -128, 128, 384, 640, 896]
DEFAULT_Y_ALT = 160
DEFAULT_RETURN_X = 182
DEFAULT_RETURN_Y = 65
DEFAULT_RETURN_Z = 487
DEFAULT_RETURN_DIM = "minecraft:overworld"
DEFAULT_DELAY = 2.0
DEFAULT_PROGRESS_FILE = ".auto_survey_progress.json"
PROGRESS_SCHEMA_VERSION = 2
QUALIFICATION_SCHEMA_VERSION = 1

VALID_DIMENSIONS = {
    "minecraft:overworld",
    "minecraft:nether",
    "minecraft:the_end",
    "overworld",
    "nether",
    "the_end",
}

# Bedrock gamertag regex: 1-32 chars, letters, digits, spaces, underscores, hyphens
# Strictly rejects '@', quotes, backslashes, newlines, control characters, shell operators
GAMERTAG_PATTERN = re.compile(r"^[a-zA-Z0-9_\- ]{1,32}$")


class SurveyorError(Exception):
    """Base exception for auto-surveyor errors."""
    pass


class ValidationError(SurveyorError):
    """Raised when an argument fails security/range/finite validation."""
    pass


class QualificationError(SurveyorError):
    """Raised when native map grid qualification proof is missing, mismatched, or invalid."""
    pass


class ProgressMismatchError(SurveyorError):
    """Raised when resuming against mismatched route, player, world, or container."""
    pass


class ProgressCorruptError(SurveyorError):
    """Raised when progress file contains corrupt, malformed, or inconsistent metadata."""
    pass


class TransportDeliveryError(SurveyorError):
    """Raised when a command fails transport dispatch or delivery."""
    pass


class OperatorConfirmationError(SurveyorError):
    """Raised when operator confirmation is rejected or uncertain."""
    pass


def validate_gamertag(tag: Optional[str]) -> str:
    """Validates gamertag against selector injection, quotes, control characters, and shell metacharacters."""
    if not tag or not isinstance(tag, str):
        raise ValidationError("Gamertag must be a non-empty string.")
    
    cleaned = tag.strip()
    if not cleaned:
        raise ValidationError("Gamertag cannot be whitespace only.")

    # Explicit rejection of selector characters and injection vectors
    if "@" in cleaned:
        raise ValidationError(f"Invalid gamertag '{tag}': Selector '@' is strictly prohibited.")
    if any(c in cleaned for c in ('"', "'", "\\", "\n", "\r", "\t", "\x00")):
        raise ValidationError(f"Invalid gamertag '{tag}': Quotes, backslashes, and control characters prohibited.")
    if any(c in cleaned for c in (";", "&", "|", ">", "<", "$", "`", "(", ")", "{", "}")):
        raise ValidationError(f"Invalid gamertag '{tag}': Shell metacharacters prohibited.")
    for c in cleaned:
        if ord(c) < 32 or ord(c) == 127:
            raise ValidationError(f"Invalid gamertag '{tag}': Control characters prohibited.")

    if not GAMERTAG_PATTERN.match(cleaned):
        raise ValidationError(f"Invalid gamertag '{tag}': Must be 1-32 alphanumeric characters, spaces, hyphens, or underscores.")

    return cleaned


def validate_coordinate(val: Any, name: str, min_val: int = -30000000, max_val: int = 30000000) -> int:
    """Validates that coordinate is a finite exact integer within Minecraft bounds."""
    if isinstance(val, bool):
        raise ValidationError(f"Coordinate '{name}' cannot be a boolean value: {val}.")
    if isinstance(val, str):
        cleaned = val.strip().lower()
        if cleaned in ("true", "false", "nan", "inf", "+inf", "-inf", "infinity", "-infinity"):
            raise ValidationError(f"Coordinate '{name}' contains non-finite or boolean token: {val!r}.")
    if not isinstance(val, (int, float, str)):
        raise ValidationError(f"Coordinate '{name}' must be an integer, got {type(val).__name__}.")
    try:
        fval = float(val)
        if not math.isfinite(fval):
            raise ValidationError(f"Coordinate '{name}' must be finite, got {val}.")
        if not fval.is_integer():
            raise ValidationError(f"Coordinate '{name}' must be an exact integer, got {val}.")
        ival = int(fval)
    except (ValueError, OverflowError):
        raise ValidationError(f"Coordinate '{name}' contains non-numeric value: {val}.")

    if ival < min_val or ival > max_val:
        raise ValidationError(f"Coordinate '{name}' ({ival}) exceeds valid bounds [{min_val}, {max_val}].")
    return ival


def validate_delay(val: Any) -> float:
    """Validates that delay is a finite, non-negative float within reasonable bounds."""
    if isinstance(val, bool):
        raise ValidationError(f"Delay cannot be a boolean value: {val}.")
    if isinstance(val, str):
        cleaned = val.strip().lower()
        if cleaned in ("true", "false", "nan", "inf", "+inf", "-inf", "infinity", "-infinity"):
            raise ValidationError(f"Delay contains non-finite or boolean token: {val!r}.")
    if not isinstance(val, (int, float, str)):
        raise ValidationError(f"Delay must be numeric, got {type(val).__name__}.")
    try:
        fval = float(val)
        if not math.isfinite(fval):
            raise ValidationError(f"Delay must be finite, got {val}.")
    except (ValueError, OverflowError):
        raise ValidationError(f"Delay contains non-numeric value: {val}.")
    if fval < 0.0:
        raise ValidationError(f"Delay cannot be negative: {fval}.")
    if fval > 300.0:
        raise ValidationError(f"Delay exceeds maximum safe limit of 300.0s: {fval}.")
    return fval


def validate_container(container: Optional[str]) -> str:
    """Validates target container identifier."""
    if not container or not isinstance(container, str):
        raise ValidationError("Container identifier must be a non-empty string.")
    cleaned = container.strip()
    if not cleaned:
        raise ValidationError("Container identifier cannot be blank.")
    if not re.match(r"^[a-zA-Z0-9_\.\-]+$", cleaned):
        raise ValidationError(f"Invalid container identifier '{container}': must contain only alphanumeric, '.', '-', '_'.")
    return cleaned


def validate_dimension(dim: Optional[str]) -> str:
    """Validates dimension identifier."""
    if not dim or not isinstance(dim, str):
        raise ValidationError("Dimension identifier must be a non-empty string.")
    cleaned = dim.strip()
    if cleaned not in VALID_DIMENSIONS:
        raise ValidationError(f"Unverified dimension '{dim}'. Must be one of {sorted(VALID_DIMENSIONS)}.")
    return cleaned


def validate_world_id(world_id: Optional[str]) -> str:
    """Validates world identity string."""
    if not world_id or not isinstance(world_id, str):
        raise ValidationError("World ID must be a non-empty string.")
    cleaned = world_id.strip()
    if not cleaned:
        raise ValidationError("World ID cannot be blank.")
    if any(c in cleaned for c in ('"', "'", "\\", "\n", "\r", "\t", "\x00")):
        raise ValidationError(f"Invalid world ID '{world_id}': Quotes, backslashes, and control characters prohibited.")
    return cleaned


@dataclasses.dataclass(frozen=True)
class Waypoint:
    index: int
    row: int
    col: int
    x: int
    y: int
    z: int

    @property
    def label(self) -> str:
        return f"Row {self.row}, Col {self.col}"


def generate_candidate_route(center_x: int = 0, center_z: int = 0, y_alt: int = DEFAULT_Y_ALT) -> List[Waypoint]:
    """Generates candidate 64 waypoints for 2048x2048 realm centered at (center_x, center_z)."""
    v_cx = validate_coordinate(center_x, "center_x")
    v_cz = validate_coordinate(center_z, "center_z")
    v_y = validate_coordinate(y_alt, "y_alt", min_val=-64, max_val=320)

    grid_x = [v_cx + off for off in RELATIVE_OFFSETS]
    grid_z = [v_cz + off for off in RELATIVE_OFFSETS]

    waypoints: List[Waypoint] = []
    idx = 1
    for r_idx, z in enumerate(grid_z):
        for c_idx, x in enumerate(grid_x):
            # Verify derived coordinates stay strictly within valid bounds
            validate_coordinate(x, f"derived_x_{idx}")
            validate_coordinate(z, f"derived_z_{idx}")
            waypoints.append(Waypoint(
                index=idx,
                row=r_idx + 1,
                col=c_idx + 1,
                x=x,
                y=v_y,
                z=z
            ))
            idx += 1
    return waypoints


def compute_route_hash(waypoints: List[Waypoint], center_x: int, center_z: int, y_alt: int) -> str:
    """Computes a deterministic SHA-256 hash of the route definition."""
    payload = {
        "center_x": center_x,
        "center_z": center_z,
        "y_alt": y_alt,
        "tile_count": len(waypoints),
        "waypoints": [(w.index, w.row, w.col, w.x, w.y, w.z) for w in waypoints],
    }
    encoded = json.dumps(payload, sort_keys=True).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class BdsTransport:
    """Abstract transport interface for dispatching BDS commands."""
    def send_command(self, cmd: str) -> bool:
        raise NotImplementedError

    def is_live(self) -> bool:
        return False


class DryRunTransport(BdsTransport):
    """Dry-run transport that logs commands without executing any subprocess."""
    def __init__(self):
        self.recorded_commands: List[str] = []

    def send_command(self, cmd: str) -> bool:
        self.recorded_commands.append(cmd)
        return True

    def is_live(self) -> bool:
        return False


class DockerBdsStdinTransport(BdsTransport):
    """Safe BDS transport using docker exec with static stdin redirection.
    
    CRITICAL SECURITY & RELIABILITY SPECIFICATION:
    - Subprocess argv uses STATIC shell redirection: `['docker', 'exec', '-i', container, 'sh', '-c', 'cat > /proc/1/fd/0']`.
    - Zero user text or command interpolation in the `sh -c` argument.
    - All command payloads are passed strictly through the stdin pipe.
    - Commands must be single-line and validated prior to dispatch.
    - IMPORTANT: Subprocess returncode 0 represents STDIN delivery only to container fd 0.
      It does NOT prove command execution, player teleportation, or map generation.
    """
    def __init__(self, container: str):
        self.container = validate_container(container)

    def send_command(self, cmd: str) -> bool:
        if "\n" in cmd or "\r" in cmd:
            raise ValidationError("Command payload contains illegal newline.")
        
        cmd_bytes = (cmd + "\n").encode("utf-8")
        argv = ["docker", "exec", "-i", self.container, "sh", "-c", "cat > /proc/1/fd/0"]
        try:
            res = subprocess.run(
                argv,
                input=cmd_bytes,
                capture_output=True,
                check=False,
                timeout=10
            )
            return res.returncode == 0
        except (subprocess.SubprocessError, OSError):
            return False

    def is_live(self) -> bool:
        return True


def save_progress_atomic(progress_file: str, data: Dict[str, Any]) -> None:
    """Atomically persists progress data to JSON on disk with unique temp file and symlink defense."""
    abs_path = os.path.abspath(progress_file)
    dir_name = os.path.dirname(abs_path) or "."
    os.makedirs(dir_name, exist_ok=True)

    if os.path.islink(abs_path):
        raise SurveyorError(f"Target progress file '{abs_path}' is a symbolic link; refusing to overwrite.")

    # Unique temporary file in target directory ensures atomic replace on same filesystem without clobber
    fd, tmp_path = tempfile.mkstemp(prefix=f"{os.path.basename(abs_path)}.tmp.", dir=dir_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, sort_keys=True)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, abs_path)
    except Exception:
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        raise


def load_progress(
    progress_file: str,
    route_hash: str,
    player: str,
    container: str,
    world_id: str,
    dimension: str,
) -> Optional[Dict[str, Any]]:
    """Loads and strictly validates existing progress JSON against active session identity.
    
    Fails closed on corrupt metadata without resetting automatically.
    """
    if not os.path.isfile(progress_file):
        return None

    try:
        with open(progress_file, "r", encoding="utf-8") as f:
            data = json.load(f)
    except (json.JSONDecodeError, OSError) as e:
        raise ProgressCorruptError(
            f"Corrupt progress file '{progress_file}': {e}. Execution fails closed. "
            "Pass --reset-progress explicitly to discard."
        )

    if not isinstance(data, dict):
        raise ProgressCorruptError(f"Corrupt progress file '{progress_file}': root must be a JSON object.")

    # Validate schema version
    ver = data.get("progress_version")
    if ver != PROGRESS_SCHEMA_VERSION:
        raise ProgressCorruptError(
            f"Progress file '{progress_file}' has schema version {ver}, expected {PROGRESS_SCHEMA_VERSION}. "
            "Pass --reset-progress to discard."
        )

    # Validate identities to prevent cross-player/route/container/world corruption
    saved_hash = data.get("route_hash")
    saved_player = data.get("player_identity")
    saved_container = data.get("container_identity")
    saved_world = data.get("world_identity")
    saved_dim = data.get("dimension")

    if saved_hash != route_hash:
        raise ProgressMismatchError(
            f"Progress file '{progress_file}' contains route hash '{saved_hash}', expected '{route_hash}'. "
            "Pass --reset-progress to discard stale progress."
        )
    if saved_player != player:
        raise ProgressMismatchError(
            f"Progress file belongs to player '{saved_player}', but current player is '{player}'. "
            "Pass --reset-progress to discard stale progress."
        )
    if saved_container != container:
        raise ProgressMismatchError(
            f"Progress file belongs to container '{saved_container}', but current container is '{container}'. "
            "Pass --reset-progress to discard stale progress."
        )
    if saved_world != world_id:
        raise ProgressMismatchError(
            f"Progress file belongs to world '{saved_world}', but current world is '{world_id}'. "
            "Pass --reset-progress to discard stale progress."
        )
    if saved_dim != dimension:
        raise ProgressMismatchError(
            f"Progress file belongs to dimension '{saved_dim}', but current dimension is '{dimension}'. "
            "Pass --reset-progress to discard stale progress."
        )

    # Strict waypoint indices validation (unique integers in 1..64, strictly sorted)
    confirmed = data.get("confirmed_indices", data.get("completed_indices"))
    if not isinstance(confirmed, list):
        raise ProgressCorruptError("Progress file missing or invalid 'confirmed_indices' list.")

    for idx in confirmed:
        if isinstance(idx, bool) or not isinstance(idx, int) or idx < 1 or idx > 64:
            raise ProgressCorruptError(f"Waypoint index {idx} in progress file is outside valid bounds 1..64.")

    if len(confirmed) != len(set(confirmed)):
        raise ProgressCorruptError("Duplicate waypoint indices found in progress file.")

    if confirmed != sorted(confirmed):
        raise ProgressCorruptError("Waypoint indices in progress file are not strictly sorted.")

    waypoints_confirmed = data.get("waypoints_visited_confirmed", data.get("waypoints_visited"))
    if waypoints_confirmed != len(confirmed):
        raise ProgressCorruptError(
            f"Count inconsistency: waypoints_visited_confirmed={waypoints_confirmed} != len(confirmed_indices)={len(confirmed)}."
        )

    # Maps verified must remain 0 until native proof
    maps_verified = data.get("maps_verified")
    if maps_verified != 0:
        raise ProgressCorruptError(
            f"Invalid maps_verified={maps_verified} in progress file. Maps verified must be 0 until native map proof is certified."
        )

    return data


def _require_manifest_int(qdata: Dict[str, Any], key: str, expected: Optional[int] = None) -> int:
    if key not in qdata:
        raise QualificationError(f"Missing required manifest field: '{key}'.")
    val = qdata[key]
    if isinstance(val, bool) or not isinstance(val, int):
        raise QualificationError(f"Manifest field '{key}' must be an exact integer, got {type(val).__name__} ({val}).")
    if expected is not None and val != expected:
        raise QualificationError(f"Manifest field '{key}' must be {expected}, got {val}.")
    return val


def _require_manifest_bool(qdata: Dict[str, Any], key: str, expected: bool = True) -> bool:
    if key not in qdata:
        raise QualificationError(f"Missing required manifest boolean flag: '{key}'.")
    val = qdata[key]
    if not isinstance(val, bool):
        raise QualificationError(f"Manifest field '{key}' must be boolean True/False, got {type(val).__name__}.")
    if val != expected:
        raise QualificationError(f"Qualification flag '{key}' must be {expected}, got {val}.")
    return val


def _require_manifest_str(qdata: Dict[str, Any], key: str) -> str:
    if key not in qdata:
        raise QualificationError(f"Missing required manifest field: '{key}'.")
    val = qdata[key]
    if not isinstance(val, str) or not val.strip():
        raise QualificationError(f"Manifest field '{key}' must be a non-empty string.")
    return val.strip()


def validate_qualification_dict(
    qdata: Any,
    route_hash: Optional[str] = None,
    waypoints: Optional[List[Waypoint]] = None,
    container: Optional[str] = None,
    world_id: Optional[str] = None,
    dimension: Optional[str] = None,
    return_coords: Optional[Tuple[int, int, int, str]] = None,
    border_center_x: Optional[int] = None,
    border_center_z: Optional[int] = None,
) -> Dict[str, Any]:
    """Validates Stage 0 qualification manifest dictionary against schema and active survey parameters.

    NOTICE: A qualification manifest is an operator input contract and Stage 0
    verification record, NOT live native runtime proof. Full native BDS grid
    qualification remains pending until confirmed against target Bedrock runtime.
    """
    if not isinstance(qdata, dict):
        raise QualificationError(f"Qualification manifest must be a JSON object, got {type(qdata).__name__}.")

    # 1. Version validation: qualification_version must be exact int 1 (no bool)
    _require_manifest_int(qdata, "qualification_version", QUALIFICATION_SCHEMA_VERSION)

    # 2. Required flags
    _require_manifest_bool(qdata, "grid_snapping_verified", True)
    _require_manifest_bool(qdata, "map_origin_verified", True)
    _require_manifest_bool(qdata, "world_border_aligned", True)

    # 3. Required exact integer parameters
    _require_manifest_int(qdata, "world_border_size", 2048)
    _require_manifest_int(qdata, "grid_tile_count", 64)
    _require_manifest_int(qdata, "grid_scale", 256)
    q_bc_x = _require_manifest_int(qdata, "border_center_x")
    q_bc_z = _require_manifest_int(qdata, "border_center_z")
    _require_manifest_int(qdata, "map_origin_x")
    _require_manifest_int(qdata, "map_origin_z")

    # 4. Provenance & BDS metadata
    _require_manifest_str(qdata, "bds_version")
    _require_manifest_str(qdata, "provenance_reference")
    q_world_id = _require_manifest_str(qdata, "world_id")
    q_container_id = _require_manifest_str(qdata, "container_id")
    q_dimension = _require_manifest_str(qdata, "dimension")
    if q_dimension not in VALID_DIMENSIONS:
        raise QualificationError(f"Manifest dimension '{q_dimension}' is invalid.")

    # 5. Border center binding
    if border_center_x is not None and q_bc_x != border_center_x:
        raise QualificationError(
            f"Border center X mismatch: manifest specifies {q_bc_x}, expected {border_center_x}."
        )
    if border_center_z is not None and q_bc_z != border_center_z:
        raise QualificationError(
            f"Border center Z mismatch: manifest specifies {q_bc_z}, expected {border_center_z}."
        )

    # 6. Route Hash & 64 Validated Centers Binding
    q_hash = _require_manifest_str(qdata, "route_hash")
    if route_hash is not None and q_hash != route_hash:
        raise QualificationError(
            f"Route hash mismatch: manifest has '{q_hash}', expected '{route_hash}'. "
            "Execution refused: candidate route does not match qualified route."
        )

    if "validated_centers" not in qdata or not isinstance(qdata["validated_centers"], list):
        raise QualificationError("Manifest missing 'validated_centers' list.")

    centers = qdata["validated_centers"]
    if len(centers) != 64:
        raise QualificationError(f"Manifest 'validated_centers' must contain exactly 64 centers, got {len(centers)}.")

    if waypoints is not None:
        if len(waypoints) != 64:
            raise QualificationError(f"Candidate route must have 64 waypoints, got {len(waypoints)}.")
        for idx, (wp, center_entry) in enumerate(zip(waypoints, centers), start=1):
            if isinstance(center_entry, dict):
                cx = center_entry.get("x")
                cz = center_entry.get("z")
            elif isinstance(center_entry, (list, tuple)) and len(center_entry) == 2:
                cx, cz = center_entry
            else:
                raise QualificationError(f"Malformed center entry at index {idx} in manifest.")

            if isinstance(cx, bool) or not isinstance(cx, int) or isinstance(cz, bool) or not isinstance(cz, int):
                raise QualificationError(f"Center coordinates at index {idx} must be exact integers.")

            if cx != wp.x or cz != wp.z:
                raise QualificationError(
                    f"Waypoint {wp.index} center mismatch: manifest specifies ({cx}, {cz}), "
                    f"candidate route expects ({wp.x}, {wp.z}). "
                    "Native grid alignment needed: execution refused."
                )

    # 7. Crosscheck container
    if container is not None and q_container_id != container:
        raise QualificationError(
            f"Container mismatch: manifest qualified for '{q_container_id}', but current container is '{container}'."
        )

    # 8. Crosscheck world ID
    if world_id is not None and q_world_id != world_id:
        raise QualificationError(
            f"World ID mismatch: manifest qualified for '{q_world_id}', but specified world ID is '{world_id}'."
        )

    # 9. Crosscheck dimension
    if dimension is not None and q_dimension != dimension:
        raise QualificationError(
            f"Dimension mismatch: manifest qualified for '{q_dimension}', but specified dimension is '{dimension}'."
        )

    # 10. Crosscheck Safe Return Location
    if "safe_return_location" not in qdata or not isinstance(qdata["safe_return_location"], dict):
        raise QualificationError("Manifest missing 'safe_return_location' review object.")
    srl = qdata["safe_return_location"]
    s_x = _require_manifest_int(srl, "x")
    s_y = _require_manifest_int(srl, "y")
    s_z = _require_manifest_int(srl, "z")
    s_dim = _require_manifest_str(srl, "dimension")
    if s_dim not in VALID_DIMENSIONS:
        raise QualificationError(f"safe_return_location dimension '{s_dim}' is invalid.")

    if return_coords is not None:
        rx, ry, rz, rdim = return_coords
        if (rx, ry, rz, rdim) != (s_x, s_y, s_z, s_dim):
            raise QualificationError(
                f"Safe return location mismatch: CLI specifies ({rx}, {ry}, {rz}, {rdim}), "
                f"but qualification manifest approved ({s_x}, {s_y}, {s_z}, {s_dim})."
            )

    return qdata


validate_qualification_data = validate_qualification_dict


def verify_qualification(
    qualification_file: Optional[str],
    route_hash: Optional[str] = None,
    waypoints: Optional[List[Waypoint]] = None,
    container: Optional[str] = None,
    world_id: Optional[str] = None,
    dimension: Optional[str] = None,
    return_coords: Optional[Tuple[int, int, int, str]] = None,
    border_center_x: Optional[int] = None,
    border_center_z: Optional[int] = None,
) -> Dict[str, Any]:
    """Verifies that native map grid qualification proof is provided and valid.

    NOTICE: A qualification manifest is an operator input contract and Stage 0
    verification record, NOT live native runtime proof. Full native BDS grid
    qualification remains pending until confirmed against target Bedrock runtime.
    """
    if not qualification_file:
        raise QualificationError(
            "Native map grid qualification proof is missing. Execution fails closed.\n"
            "Candidate 64 waypoints cannot be executed without Stage 0 grid snapping and origin verification.\n"
            "Provide --qualification-file <path> with verified Stage 0 manifest."
        )

    if not os.path.isfile(qualification_file):
        raise QualificationError(f"Qualification file not found: {qualification_file}")

    try:
        with open(qualification_file, "r", encoding="utf-8") as f:
            qdata = json.load(f)
    except json.JSONDecodeError as e:
        raise QualificationError(f"Malformed qualification JSON in {qualification_file}: {e}")

    return validate_qualification_dict(
        qdata,
        route_hash=route_hash,
        waypoints=waypoints,
        container=container,
        world_id=world_id,
        dimension=dimension,
        return_coords=return_coords,
        border_center_x=border_center_x,
        border_center_z=border_center_z,
    )


def execute_return_teleport(
    transport: BdsTransport,
    player: str,
    rx: int,
    ry: int,
    rz: int,
    dim: str
) -> bool:
    """Dispatch return teleport; a successful pipe write is not position proof."""
    if dim not in VALID_DIMENSIONS:
        print(f"ERROR: Cannot execute return teleport: unknown dimension '{dim}'.")
        return False

    print(f"\n✦ Restoring operator '{player}' to validated return location ({rx}, {ry}, {rz}) in {dim}...")
    cmd = f'execute in {dim.removeprefix("minecraft:")} run tp "{player}" {rx} {ry} {rz}'
    success = transport.send_command(cmd)
    if success:
        transport.send_command(f'playsound random.levelup "{player}"')
        transport.send_command(f'title "{player}" actionbar §e✦ Survey return requested ✦')
        print(f"✦ Return teleport command dispatched for '{player}'.")
    else:
        print(f"ERROR: Return teleport delivery for '{player}' failed. Operator return status is PENDING.")
    return success


def run_tour(
    player: str,
    container: str,
    center_x: int = 0,
    center_z: int = 0,
    y_alt: int = DEFAULT_Y_ALT,
    return_x: int = DEFAULT_RETURN_X,
    return_y: int = DEFAULT_RETURN_Y,
    return_z: int = DEFAULT_RETURN_Z,
    return_dim: str = DEFAULT_RETURN_DIM,
    delay_seconds: float = DEFAULT_DELAY,
    step_confirm: bool = False,
    progress_file: str = DEFAULT_PROGRESS_FILE,
    reset_progress: bool = False,
    transport: Optional[BdsTransport] = None,
    return_on_interrupt: bool = True,
    qualification_data: Optional[Dict[str, Any]] = None,
    world_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Runs the bounded aerial surveyor tour with atomic resumption and truthful metrics."""
    # 1. Input Validation
    v_player = validate_gamertag(player)
    v_container = validate_container(container)
    v_cx = validate_coordinate(center_x, "center_x")
    v_cz = validate_coordinate(center_z, "center_z")
    v_y = validate_coordinate(y_alt, "y_alt", min_val=-64, max_val=320)
    v_rx = validate_coordinate(return_x, "return_x")
    v_ry = validate_coordinate(return_y, "return_y", min_val=-64, max_val=320)
    v_rz = validate_coordinate(return_z, "return_z")
    v_dim = validate_dimension(return_dim)
    v_delay = validate_delay(delay_seconds)

    # 2. Route Setup
    waypoints = generate_candidate_route(v_cx, v_cz, v_y)
    route_hash = compute_route_hash(waypoints, v_cx, v_cz, v_y)
    total_waypoints = len(waypoints)

    if transport is None:
        transport = DryRunTransport()

    is_live = transport.is_live()

    # Live execution gate requirements
    if is_live:
        if not qualification_data:
            raise QualificationError("Live execution requires Stage 0 verified qualification data.")
        if not step_confirm:
            raise ValidationError("--step-confirm is required for live execution until trusted runtime ACK exists.")
        validated_qdata = validate_qualification_dict(
            qualification_data,
            route_hash=route_hash,
            waypoints=waypoints,
            container=v_container,
            world_id=world_id,
            dimension=v_dim,
            return_coords=(v_rx, v_ry, v_rz, v_dim),
            border_center_x=v_cx,
            border_center_z=v_cz,
        )
        v_world_id = validate_world_id(world_id or validated_qdata.get("world_id"))
        qualification_data = validated_qdata
    else:
        v_world_id = validate_world_id(world_id or "dry-run-world")

    # 3. Resumption & Progress Check
    # DRY-RUN MUST NEVER READ, WRITE, RESET, OR ADVANCE LIVE PROGRESS!
    confirmed_indices: List[int] = []
    dispatched_indices: List[int] = []

    if is_live:
        if reset_progress and os.path.exists(progress_file):
            os.remove(progress_file)
            print(f"✦ Reset progress file: '{progress_file}'")

        progress = load_progress(progress_file, route_hash, v_player, v_container, v_world_id, v_dim)
        if progress:
            confirmed_indices = list(progress.get("confirmed_indices", progress.get("completed_indices", [])))
            dispatched_indices = list(progress.get("dispatched_indices", confirmed_indices))
            print(f"✦ Resuming survey: {len(confirmed_indices)}/{total_waypoints} waypoints already confirmed.")

    print("=======================================================")
    print(f"✦ AUTO-SURVEYOR FOR: {v_player}")
    print(f"✦ Target Container:  {v_container} (Mode: {'LIVE' if is_live else 'DRY-RUN'})")
    print(f"✦ World ID:          {v_world_id} (Runtime proof pending)")
    print(f"✦ World Center:      ({v_cx}, {v_cz})")
    print(f"✦ Realm Boundary:    X [{v_cx - 1024} to {v_cx + 1024}], Z [{v_cz - 1024} to {v_cz + 1024}] (Fixed 2048x2048)")
    print(f"✦ Return Location:   ({v_rx}, {v_ry}, {v_rz}) in {v_dim}")
    print(f"✦ Route Hash:        {route_hash[:16]}...")
    print(f"✦ Grid Qualification: {'VERIFIED_STAGE_0' if qualification_data else 'CANDIDATE_UNQUALIFIED'}")
    print("✦ Item/Inventory:    TOUCHLESS (no bulk give, no effects, no held gesture)")
    print("✦ Step Confirmation: " + ("ENABLED (operator 'ok' ACK required per tile)" if step_confirm else f"DELAY ({v_delay}s)"))
    print("=======================================================")

    # Initial title announcement (NO bulk give, NO slow falling effect)
    transport.send_command(f'title "{v_player}" title §6✦ SURVEY TOUR ✦')
    transport.send_command(f'title "{v_player}" subtitle §eCandidate waypoints navigation')

    tour_interrupted = False
    return_dispatched: Optional[bool] = None

    try:
        for wp in waypoints:
            if is_live and wp.index in confirmed_indices:
                continue

            print(f"[{wp.index:02d}/{total_waypoints}] Visiting {wp.label} at ({wp.x}, {wp.y}, {wp.z})...")

            # Dispatch waypoint teleport command
            # Realm maps survey the Overworld even if the operator starts in a
            # different dimension. A bare tp would preserve that wrong dimension.
            tp_cmd = f'execute in overworld run tp "{v_player}" {wp.x} {wp.y} {wp.z}'
            success = transport.send_command(tp_cmd)

            if not success:
                print(f"ERROR: Delivery failed for waypoint {wp.index}. Progress will NOT advance.")
                raise TransportDeliveryError(f"Transport dispatch failed at waypoint {wp.index} ({wp.label}).")

            dispatched_indices.append(wp.index)

            # Conservative notifications
            transport.send_command(
                f'title "{v_player}" actionbar §bWaypoint [{wp.index}/{total_waypoints}] §7({wp.label})'
            )
            transport.send_command(f'playsound random.orb "{v_player}"')

            if is_live:
                # Operator step confirmation: positive 'ok' ACK required, EOF/blank/uncertain rejected
                sys.stdout.write(
                    f"  --> Waypoint {wp.index:02d} dispatched. Inspect map in-game. "
                    "Type 'ok' to confirm visited, or 'q' to pause: "
                )
                sys.stdout.flush()
                raw_in = sys.stdin.readline()
                if not raw_in:
                    print("\n  --> EOF received. Pausing tour without confirming waypoint.")
                    tour_interrupted = True
                    break
                choice = raw_in.strip()
                if choice.lower() in ("q", "quit"):
                    print("  --> Operator requested pause without confirming waypoint.")
                    tour_interrupted = True
                    break
                if choice.lower() != "ok":
                    print(f"  --> Uncertain operator input '{choice}': explicit 'ok' required. Pausing tour without confirming waypoint.")
                    tour_interrupted = True
                    break

                # Advance confirmed index only after positive confirmation
                confirmed_indices.append(wp.index)

                # Persist progress atomically
                save_progress_atomic(progress_file, {
                    "progress_version": PROGRESS_SCHEMA_VERSION,
                    "status": "IN_PROGRESS",
                    "route_hash": route_hash,
                    "world_identity": v_world_id,
                    "dimension": v_dim,
                    "container_identity": v_container,
                    "player_identity": v_player,
                    "total_waypoints": total_waypoints,
                    "dispatched_indices": sorted(set(dispatched_indices)),
                    "confirmed_indices": sorted(set(confirmed_indices)),
                    "completed_indices": sorted(set(confirmed_indices)),
                    "current_index": wp.index + 1 if wp.index < total_waypoints else total_waypoints,
                    "waypoints_dispatched": len(set(dispatched_indices)),
                    "waypoints_visited_confirmed": len(set(confirmed_indices)),
                    "maps_verified": 0,
                    "safe_return_location": {
                        "x": v_rx,
                        "y": v_ry,
                        "z": v_rz,
                        "dimension": v_dim,
                    },
                    "runtime_world_proof": "PENDING (operator-provided qualification worldID contract; native level.dat UID proof pending)",
                    "chunks_observed_disclaimer": "Chunks loaded via operator simulation distance; not proof of 16,384 chunks.",
                    "qualification_status": "VERIFIED_STAGE_0" if qualification_data else "CANDIDATE_UNQUALIFIED",
                    "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                })
            else:
                # Dry-run: delay if configured, NEVER touch progress file
                if v_delay > 0:
                    time.sleep(v_delay)

    except (KeyboardInterrupt, TransportDeliveryError, Exception) as exc:
        tour_interrupted = True
        print(f"\n✦ Survey tour interrupted: {exc}")
        if is_live:
            save_progress_atomic(progress_file, {
                "progress_version": PROGRESS_SCHEMA_VERSION,
                "status": "INTERRUPTED",
                "route_hash": route_hash,
                "world_identity": v_world_id,
                "dimension": v_dim,
                "container_identity": v_container,
                "player_identity": v_player,
                "total_waypoints": total_waypoints,
                "dispatched_indices": sorted(set(dispatched_indices)),
                "confirmed_indices": sorted(set(confirmed_indices)),
                "completed_indices": sorted(set(confirmed_indices)),
                "current_index": (sorted(confirmed_indices)[-1] + 1) if confirmed_indices else 1,
                "waypoints_dispatched": len(set(dispatched_indices)),
                "waypoints_visited_confirmed": len(set(confirmed_indices)),
                "maps_verified": 0,
                "safe_return_location": {
                    "x": v_rx,
                    "y": v_ry,
                    "z": v_rz,
                    "dimension": v_dim,
                },
                "runtime_world_proof": "PENDING (operator-provided qualification worldID contract; native level.dat UID proof pending)",
                "chunks_observed_disclaimer": "Chunks loaded via operator simulation distance; not proof of 16,384 chunks.",
                "qualification_status": "VERIFIED_STAGE_0" if qualification_data else "CANDIDATE_UNQUALIFIED",
                "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            })
        if return_on_interrupt and return_dispatched is None:
            return_dispatched = execute_return_teleport(transport, v_player, v_rx, v_ry, v_rz, v_dim)
        raise

    # 4. Completion or Interruption Finalization
    if not tour_interrupted and is_live and len(confirmed_indices) == total_waypoints:
        print("\n✦ All 64 candidate waypoints visited and confirmed successfully!")
        save_progress_atomic(progress_file, {
            "progress_version": PROGRESS_SCHEMA_VERSION,
            "status": "COMPLETED",
            "route_hash": route_hash,
            "world_identity": v_world_id,
            "dimension": v_dim,
            "container_identity": v_container,
            "player_identity": v_player,
            "total_waypoints": total_waypoints,
            "dispatched_indices": sorted(set(dispatched_indices)),
            "confirmed_indices": sorted(set(confirmed_indices)),
            "completed_indices": sorted(set(confirmed_indices)),
            "current_index": total_waypoints,
            "waypoints_dispatched": len(set(dispatched_indices)),
            "waypoints_visited_confirmed": len(set(confirmed_indices)),
            "maps_verified": 0,
            "safe_return_location": {
                "x": v_rx,
                "y": v_ry,
                "z": v_rz,
                "dimension": v_dim,
            },
            "runtime_world_proof": "PENDING (operator-provided qualification worldID contract; native level.dat UID proof pending)",
            "chunks_observed_disclaimer": "Chunks loaded via operator simulation distance; not proof of 16,384 chunks.",
            "qualification_status": "VERIFIED_STAGE_0" if qualification_data else "CANDIDATE_UNQUALIFIED",
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
        if return_dispatched is None:
            return_dispatched = execute_return_teleport(transport, v_player, v_rx, v_ry, v_rz, v_dim)
        transport.send_command(f'title "{v_player}" title §a✦ FLIGHT TOUR COMPLETE ✦')
        transport.send_command(
            f'title "{v_player}" subtitle §e64 waypoints visited. Manual map verification pending.'
        )
    elif not tour_interrupted and not is_live:
        print("\n✦ Dry-run flight tour simulation complete! (No live commands executed; progress unchanged)")
        if return_dispatched is None:
            return_dispatched = execute_return_teleport(transport, v_player, v_rx, v_ry, v_rz, v_dim)
    elif tour_interrupted:
        if is_live:
            save_progress_atomic(progress_file, {
                "progress_version": PROGRESS_SCHEMA_VERSION,
                "status": "INTERRUPTED",
                "route_hash": route_hash,
                "world_identity": v_world_id,
                "dimension": v_dim,
                "container_identity": v_container,
                "player_identity": v_player,
                "total_waypoints": total_waypoints,
                "dispatched_indices": sorted(set(dispatched_indices)),
                "confirmed_indices": sorted(set(confirmed_indices)),
                "completed_indices": sorted(set(confirmed_indices)),
                "current_index": (sorted(confirmed_indices)[-1] + 1) if confirmed_indices else 1,
                "waypoints_dispatched": len(set(dispatched_indices)),
                "waypoints_visited_confirmed": len(set(confirmed_indices)),
                "maps_verified": 0,
                "safe_return_location": {
                    "x": v_rx,
                    "y": v_ry,
                    "z": v_rz,
                    "dimension": v_dim,
                },
                "runtime_world_proof": "PENDING (operator-provided qualification worldID contract; native level.dat UID proof pending)",
                "chunks_observed_disclaimer": "Chunks loaded via operator simulation distance; not proof of 16,384 chunks.",
                "qualification_status": "VERIFIED_STAGE_0" if qualification_data else "CANDIDATE_UNQUALIFIED",
                "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            })
        if return_on_interrupt and return_dispatched is None:
            return_dispatched = execute_return_teleport(transport, v_player, v_rx, v_ry, v_rz, v_dim)

    summary = {
        "mode": "LIVE" if is_live else "DRY_RUN",
        "player": v_player,
        "container": v_container,
        "world_identity": v_world_id,
        "dimension": v_dim,
        "waypoints_dispatched": len(set(dispatched_indices)),
        "waypoints_visited_confirmed": len(set(confirmed_indices)),
        "waypoints_visited": len(set(confirmed_indices)),  # Strictly 0 in dry-run
        "total_waypoints": total_waypoints,
        "maps_verified": 0,
        "chunks_observed": f"{len(set(confirmed_indices))} waypoints simulation footprint (NOT 16,384 chunks)" if is_live else "0 chunks (DRY-RUN simulation only)",
        "completed": len(set(confirmed_indices)) == total_waypoints if is_live else (not tour_interrupted),
        "interrupted": tour_interrupted,
        "route_hash": route_hash,
        # The transport acknowledges only command delivery. No native position
        # observation or final operator ACK has established arrival here.
        "operator_returned": False,
        "operator_return_command_dispatched": bool(return_dispatched),
        "operator_return_status": "DISPATCHED_UNVERIFIED" if return_dispatched and is_live else ("DRY_RUN" if return_dispatched else ("FAILED_PENDING" if return_dispatched is False else "NOT_ATTEMPTED")),
    }
    print(f"✦ Tour Summary: {summary['waypoints_visited_confirmed']}/{total_waypoints} waypoints confirmed visited.")
    print(f"✦ Return Status: {summary['operator_return_status']}")
    print("✦ Coverage Limitation: Teleportation loads chunks in simulation radius only; NOT proof of generating all 16,384 chunks.")
    print("✦ Map Status: Maps verified = 0. Native map verification requires physical in-game rendering outside chat.")
    return summary


def build_parser() -> argparse.ArgumentParser:
    """Builds CLI argument parser for auto_surveyor."""
    parser = argparse.ArgumentParser(
        description="Auto-Surveyor: Safe Operator CLI for 64-Grid Realm Map Survey"
    )
    # Target arguments
    parser.add_argument("pos_player", nargs="?", default=None, help="Target player gamertag (positional)")
    parser.add_argument("--player", "-p", dest="player", default=None, help="Target player gamertag")
    parser.add_argument("--container", "-c", default=None, help="Target BDS Docker container name (no default)")
    parser.add_argument("--world-id", default=None, help="Explicit stable world identifier (UUID, level name, or qualification world ID)")

    # Execution Modes
    parser.add_argument(
        "--plan",
        action="store_true",
        help="Display candidate 64-waypoint route and qualification status (unqualified plan inspection)"
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        default=True,
        help="Run in dry-run mode without dispatching live commands (DEFAULT)"
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        default=False,
        help="Execute commands against target container (fails closed without verified qualification proof)"
    )

    # Route and World Parameters
    parser.add_argument("--cx", type=int, default=0, help="World Center X coordinate (default: 0)")
    parser.add_argument("--cz", type=int, default=0, help="World Center Z coordinate (default: 0)")
    parser.add_argument("--y-alt", type=int, default=DEFAULT_Y_ALT, help="Survey altitude (default: 160)")
    parser.add_argument("--rx", type=int, default=None, help="Return X coordinate (explicit approval required for live execute)")
    parser.add_argument("--ry", type=int, default=None, help="Return Y coordinate (explicit approval required for live execute)")
    parser.add_argument("--rz", type=int, default=None, help="Return Z coordinate (explicit approval required for live execute)")
    parser.add_argument("--return-dim", default=None, help=f"Return dimension (default for dry-run: {DEFAULT_RETURN_DIM})")
    parser.add_argument(
        "--no-return-on-interrupt",
        action="store_false",
        dest="return_on_interrupt",
        default=True,
        help="Do not return operator to base on interruption"
    )

    # Execution Flow & Controls
    parser.add_argument("--delay", type=float, default=DEFAULT_DELAY, help="Delay between teleports in seconds (default: 2.0)")
    parser.add_argument(
        "--step-confirm",
        action="store_true",
        default=False,
        help="Require operator confirmation after each waypoint outside player chat (REQUIRED for --execute)"
    )
    parser.add_argument(
        "--progress-file",
        default=DEFAULT_PROGRESS_FILE,
        help=f"Path to progress tracking JSON file (default: {DEFAULT_PROGRESS_FILE})"
    )
    parser.add_argument(
        "--reset-progress",
        action="store_true",
        default=False,
        help="Reset and discard existing progress for this route"
    )

    # Qualification Gate
    parser.add_argument(
        "--qualification-file",
        default=None,
        help="Path to JSON file containing Stage 0 verified native grid qualification proof"
    )

    return parser


def main(argv=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    target_player = args.player or args.pos_player

    # Route generation
    waypoints = generate_candidate_route(args.cx, args.cz, args.y_alt)
    route_hash = compute_route_hash(waypoints, args.cx, args.cz, args.y_alt)

    # Return coords setup (dry-run fallback to defaults, live strictly requires explicit review)
    rx = args.rx if args.rx is not None else DEFAULT_RETURN_X
    ry = args.ry if args.ry is not None else DEFAULT_RETURN_Y
    rz = args.rz if args.rz is not None else DEFAULT_RETURN_Z
    rdim = args.return_dim if args.return_dim is not None else DEFAULT_RETURN_DIM

    # 1. Plan Mode: Inspect route without executing
    if args.plan:
        print("=======================================================")
        print("✦ 64-GRID REALM SURVEY: CANDIDATE PLAN INSPECTION")
        print(f"✦ World Center:      ({args.cx}, {args.cz})")
        print(f"✦ Realm Boundary:    X [{args.cx - 1024} to {args.cx + 1024}], Z [{args.cz - 1024} to {args.cz + 1024}] (Fixed 2048x2048)")
        print(f"✦ Survey Altitude:   Y={args.y_alt}")
        print(f"✦ Total Waypoints:   {len(waypoints)} (8x8 Grid)")
        print(f"✦ Route Hash:        {route_hash}")
        print("✦ Qualification:     CANDIDATE_UNQUALIFIED (Stage 0 grid qualification pending)")
        print(f"✦ Return Target:     ({rx}, {ry}, {rz}) in {rdim}")
        print("=======================================================")
        print("Candidate Tile Midpoints:")
        for wp in waypoints:
            print(f"  [{wp.index:02d}/64] {wp.label:15s} -> X={wp.x:5d}, Y={wp.y:3d}, Z={wp.z:5d}")
        print("\nNotice: Execution fail-closed until Stage 0 native grid qualification proof is provided.")
        print("Limitation: Waypoints visited != maps verified != 16,384 chunks generated.")
        return 0

    # 2. Execution Mode Qualification Gate
    if args.execute:
        # Require explicit container
        if not args.container:
            print("ERROR: --container is required for live execution. Default production container removed for safety.", file=sys.stderr)
            return 1

        # Require explicit player (no autochoosing)
        if not target_player:
            print("ERROR: --player is required for live execution. Player auto-detection disabled for safety.", file=sys.stderr)
            return 1

        # Require operator step confirmation (delay alone not proof)
        if not args.step_confirm:
            print("ERROR: --step-confirm is required for live execution. Live execution cannot rely on --delay alone until trusted runtime ACK exists.", file=sys.stderr)
            return 1

        # Require explicit return coordinates (defaults are not approved targets without explicit review)
        if args.rx is None or args.ry is None or args.rz is None or args.return_dim is None:
            print(
                "ERROR: --execute requires explicit return coordinates (--rx, --ry, --rz, --return-dim) "
                "matching the reviewed safe_return_location in the qualification manifest. "
                "Hardcoded default coordinates are not an approved target without explicit review.",
                file=sys.stderr
            )
            return 1

        # Gate on qualification proof & route binding
        try:
            qualification_data = verify_qualification(
                qualification_file=args.qualification_file,
                route_hash=route_hash,
                waypoints=waypoints,
                container=args.container,
                world_id=args.world_id,
                dimension=args.return_dim,
                return_coords=(args.rx, args.ry, args.rz, args.return_dim),
                border_center_x=args.cx,
                border_center_z=args.cz,
            )
        except QualificationError as e:
            print(f"EXECUTION BLOCKED: {e}", file=sys.stderr)
            return 1

        target_world_id = args.world_id or qualification_data["world_id"]
        transport = DockerBdsStdinTransport(args.container)
    else:
        # DRY-RUN by default
        qualification_data = None
        transport = DryRunTransport()
        if not target_player:
            target_player = "OperatorDryRun"
        if not args.container:
            args.container = "dry-run-container"
        target_world_id = args.world_id or "dry-run-world"

    # 3. Tour Execution
    try:
        summary = run_tour(
            player=target_player,
            container=args.container,
            center_x=args.cx,
            center_z=args.cz,
            y_alt=args.y_alt,
            return_x=rx,
            return_y=ry,
            return_z=rz,
            return_dim=rdim,
            delay_seconds=args.delay,
            step_confirm=args.step_confirm,
            progress_file=args.progress_file,
            reset_progress=args.reset_progress,
            transport=transport,
            return_on_interrupt=args.return_on_interrupt,
            qualification_data=qualification_data,
            world_id=target_world_id,
        )
        if summary.get("operator_return_status") == "FAILED_PENDING":
            print("ERROR: Tour finished but operator return teleport delivery failed (PENDING).", file=sys.stderr)
            return 1
        return 0
    except ValidationError as e:
        print(f"VALIDATION ERROR: {e}", file=sys.stderr)
        return 1
    except SurveyorError as e:
        print(f"SURVEYOR ERROR: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nSurvey tour interrupted by operator.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())

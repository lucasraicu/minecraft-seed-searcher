#!/usr/bin/env python3
"""
Unit tests for Bedrock Economy Addon Headless Verification Test Harness.
"""
import pathlib
import sys
import unittest

# Ensure harness module is importable
tools_dir = pathlib.Path(__file__).resolve().parent.parent.parent / "tools" / "bedrock"
if str(tools_dir) not in sys.path:
    sys.path.insert(0, str(tools_dir))

from harness import (  # noqa: E402
    DISPOSABLE_MARKER,
    IMAGE_NAME,
    LOCK_FILE_PATH,
    MAX_TIMEOUT_SECONDS,
    RECEIPT_PREFIX,
    GlobalBDSLock,
    cleanup_owned_container,
    generate_manifest,
    generate_server_properties,
    generate_world_behavior_packs,
    parse_logs_for_receipt,
    setup_staging,
    validate_disposable_root,
    HarnessSelfTest,
)

if __name__ == "__main__":
    unittest.main()

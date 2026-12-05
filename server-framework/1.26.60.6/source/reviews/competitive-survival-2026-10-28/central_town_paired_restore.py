"""Verify a whole paired backup, or restore it into a fresh location and verify it.

  verify  BACKUP                       complete-set check, no writes
  restore BACKUP DESTINATION           DESTINATION must not exist; exact copy + recheck
          [--manifest RELEASE_STACK.json --world NAME]
                                       also prove the restored packs (both VCMC trees
                                       included) and load lists equal the candidate

Accepts the installer's central-town-paired-backup-v1 and the native harness's
STOPPED_PAIRED_BACKUP format. It never writes into a backup or an existing
directory. Swapping a restored root into service is a separate, stopped,
operator step (see CENTRAL_TOWN_UPGRADE_AND_ROLLBACK.md).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import central_town_release as release  # noqa: E402


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    verify = sub.add_parser("verify")
    verify.add_argument("backup", type=Path)
    restore = sub.add_parser("restore")
    restore.add_argument("backup", type=Path)
    restore.add_argument("destination", type=Path)
    restore.add_argument("--manifest", type=Path)
    restore.add_argument("--base", type=Path)
    restore.add_argument("--world")
    args = parser.parse_args(argv)
    try:
        if args.command == "verify":
            metadata = release.verify_paired_backup(args.backup)
            print(json.dumps({"status": "VERIFIED", "files": len(metadata["files"]), "format": metadata.get("format", release.NATIVE_FORMAT_STATUS),
                              "world": metadata.get("world"), "runtimeRevision": metadata.get("runtimeRevision")}))
            return 0
        result = release.restore_paired_backup(args.backup, args.destination)
        if args.manifest:
            summary = release.verify_release_stack(args.manifest, args.base)
            result["stack"] = release.verify_restored_stack(args.destination, summary, args.world)
        print(json.dumps({"status": "RESTORED_AND_VERIFIED", **result}))
        return 0
    except release.Refusal as error:
        print(json.dumps({"status": "REFUSED", "reason": str(error)}))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

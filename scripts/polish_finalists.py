"""Re-rank the published winners and reserves on the full eligible 8-block grid."""
import argparse
from pathlib import Path

from seed_search.realm.polish import polish


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--output', type=Path, help='Destination polished.json')
    args = parser.parse_args()
    directory = args.source if args.source.is_dir() else args.source.parent
    result = polish(args.source, args.output or directory / 'polished.json')
    print(f"Polished {len(result['records'])} published seeds")


if __name__ == '__main__':
    main()

"""Read-only development evidence and frozen, independent ranking inputs."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

DIGESTS = {
    'v64.npy': '9d38b1bcde9719b5655600d51e9844cf5f13ddd04b6729e6c68b9732f66ca3a6',
    'v64.u32': 'f5f9977335c890c13e4296c3a6f8ba69f86ef027d55200371d3e386b2c3fef10',
    'positives_all.json': '4ba24e725499afe130be86e5f66d43c9b80a0a0f4b4f2c5f7df51c3d7b05e45e',
}
PARITY = '02517e12467f5e937e5bd4c0aafdd6375a7b98edd40bcb669dc1aa4aa68fe918'


def fixtures(root):
    for name, expected in DIGESTS.items():
        with (root / name).open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
                raise ValueError('Development fixture drift: ' + name)
    ids = np.fromfile(root / 'v64.u32', dtype='<u4')
    columns = np.load(root / 'v64.npy', allow_pickle=False)
    positives = json.loads((root / 'positives_all.json').read_bytes())
    mask = np.array([p[0].split(':')[0].split('-')[0] in ('A', 'Bh', 'b') and
                     p[3] >= 550 for p in positives])
    if columns.shape != (102514, 8) or ids.shape != (102514,) or mask.sum() != 146:
        raise ValueError('Unexpected archive counts')
    positive_ids = ids[100000:][mask]
    # The historical calculation counts seeds. Parity and the grid test use distinct families.
    order = list(dict.fromkeys(positive_ids.tolist() + ids[:100000].tolist()))
    sample = np.asarray(order[:4096], dtype='<u4')
    if hashlib.sha256(sample.tobytes()).hexdigest() != PARITY:
        raise ValueError('Parity sample drift')
    return ids, columns, mask, sample


def capture(columns, mask):
    hits = columns[100000:][mask] >= np.quantile(columns[:100000], .9, axis=0)
    return dict(mean=int(hits[:, 0].sum()), peak=int(hits[:, 1].sum()),
                without_strongholds=int(hits[:, 2].sum()),
                mean_only=int((hits[:, 0] & ~hits[:, 1]).sum()),
                peak_only=int((hits[:, 1] & ~hits[:, 0]).sum()))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures', type=Path)
    ids, columns, mask, sample = fixtures(parser.parse_args().fixtures)
    counts = capture(columns, mask)
    if list(counts.values()) != [54, 38, 45, 25, 9]:
        raise ValueError('Historical capture drift')
    print(json.dumps(dict(capture=counts, families=len(set(ids[100000:][mask])),
                          parity=len(sample), parity_digest=PARITY), sort_keys=True))

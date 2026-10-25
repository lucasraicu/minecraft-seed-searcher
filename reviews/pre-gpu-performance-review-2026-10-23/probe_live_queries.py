"""Bounded read-only HTTP spot check; does not clear caches or change catalog data."""
import hashlib
import json
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent


def main():
    reference = ROOT / 'reviews/pre-gpu-implementation-2026-10-22/SERVING_AFTER.json'
    cases = json.loads(reference.read_text())['cases']
    receipt = {
        'started_utc': datetime.now(timezone.utc).isoformat(),
        'scope': 'Live loopback HTTP, sequential, existing five requests repeated three times; '
                 'cache state observed, not reset; no harvesting or writes; not a load test or p95.',
        'reference_sha256': hashlib.sha256(reference.read_bytes()).hexdigest(),
        'samples': [],
    }
    deadline = time.monotonic() + 100
    for case in cases:
        for attempt in range(3):
            if time.monotonic() >= deadline:
                receipt['stopped'] = '100s cumulative probe wall allowance'
                break
            request = urllib.request.Request(
                'http://127.0.0.1:3001/api/catalog/query',
                data=json.dumps({'request': case['request'], 'page_size': 20}).encode(),
                headers={'Content-Type': 'application/json'}, method='POST')
            started = time.perf_counter()
            try:
                with urllib.request.urlopen(request, timeout=min(15, deadline-time.monotonic())) as response:
                    status, body = response.status, response.read()
            except urllib.error.HTTPError as exc:
                status, body = exc.code, exc.read()
            parsed = json.loads(body)
            sample = dict(name=case['name'], attempt=attempt + 1, status=status,
                          http_seconds=time.perf_counter() - started,
                          response_bytes=len(body), stats=parsed.get('stats'),
                          matched_worlds=parsed.get('matched_worlds'),
                          results_count=len(parsed.get('results', [])),
                          error=parsed.get('error'), code=parsed.get('code'))
            receipt['samples'].append(sample)
            print(json.dumps(sample), flush=True)
            (OUT / 'LIVE_HTTP.json').write_text(json.dumps(receipt, indent=2)+'\n')
        if receipt.get('stopped'):
            break
    receipt['finished_utc'] = datetime.now(timezone.utc).isoformat()
    (OUT / 'LIVE_HTTP.json').write_text(json.dumps(receipt, indent=2)+'\n')


if __name__ == '__main__':
    main()

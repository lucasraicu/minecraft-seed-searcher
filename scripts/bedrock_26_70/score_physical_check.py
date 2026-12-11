#!/usr/bin/env python3
"""Score the physical block check (fixtures/bedrock-26.70/physical-check/cases.json).

Reads the observed 1.26.70.3 report made from that exact case file (matched by SHA-256 in the
budget ledger, or --report). It applies the frozen presence rules to every probe block of each
site, compares /locate with the calibration labels and each Ice Caves read with its predicted
biome, and writes results.json next to the case file.
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

from paired_worlds import ROOT, load_ledger
from score_verification import aliases, aligned_locates, locate_result, validate_points

CASES = ROOT / 'fixtures/bedrock-26.70/physical-check/cases.json'


def find_report(digest):
    found = [Path(a['report']) for a in load_ledger()['attempts']
             if a['status'] == 'observed' and a['version'] == '1.26.70.3' and a.get('report') and Path(a['report']).exists()
             and json.loads(Path(a['report']).read_text())['cases_sha256'] == digest]
    if len(found) != 1:
        raise SystemExit(f'expected one report for this case file, found {len(found)}')
    return found[0]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--cases', type=Path, default=CASES)
    ap.add_argument('--report', type=Path)
    args = ap.parse_args()
    raw = args.cases.read_bytes()
    cases, digest = json.loads(raw), hashlib.sha256(raw).hexdigest()
    report_path = args.report or find_report(digest)
    report = json.loads(report_path.read_text())
    if report['cases_sha256'] != digest:
        raise SystemExit('report was made from another case file')
    entry, = cases['seeds']
    rules = cases['presence']
    wood = re.compile(rules['shipwreck']['regex'])

    def is_structure(st, block):
        if not block:
            return False
        if st == 'monument':
            return any(s in block for s in rules['monument']['contains']) or block in rules['monument']['ids']
        return bool(wood.match(block)) or block in rules['shipwreck']['ids']

    names = aliases()
    sites = {s['id']: dict(s, locate=None, probes=0, probe_errors=0, hits=0, hit_blocks=Counter(),
                           blocks=Counter(), mineshaft_flags=0, ice_reads=[]) for s in entry['sites']}
    if report['seed'] != entry['seed'] or report['version'] != '1.26.70.3' or report['status'] != 'observed':
        raise ValueError('Wrong physical report identity')
    for q, got in zip(entry['locates'], aligned_locates(entry['locates'], report['locates']), strict=True):
        if (got['structure'], got['origin']) != (q['structure'], q['origin']):
            raise SystemExit('report locate order differs from the frozen case')
        answer, dist, found = locate_result(got, q['origin'], cases['method']['match_distance'][q['structure']])
        sites[q['site']]['locate'] = dict(answer=answer, distance=dist, output=got['output'], found=found)
    rows, offset, done = report.get('points') or [], 0, []
    batches = report['batches']
    skipped = report.get('skipped_requests', 0)
    if type(skipped) is not int or skipped < 0 or len(batches) + skipped != len(entry['requests']):
        raise ValueError('Undeclared or inconsistent skipped request tail')
    for req, batch in zip(entry['requests'][:len(batches)], batches, strict=True):
        if batch['rows'] != len(req['points']):
            raise ValueError('Truncated request')
        part = rows[offset:offset + batch['rows']]
        offset += batch['rows']
        validate_points(req['points'], part)
        done.append(dict(site=req['site'], kind=req['kind'], seconds=batch['seconds']))
        s = sites[req['site']]
        if req['kind'] == 'probe':
            for r in part:
                s['probes'] += 1
                if 'error' in r or not isinstance(r.get('block'), str) or not r['block']:
                    s['probe_errors'] += 1
                    continue
                s['blocks'][r['block']] += 1
                s['mineshaft_flags'] += r['block'] in rules['mineshaft_flags']
                if is_structure(s['structure'], r['block']):
                    s['hits'] += 1
                    s['hit_blocks'][r['block']] += 1
        else:
            for r, want in zip(part, req['predicted'], strict=True):
                game = None if 'error' in r or not r.get('biome') else r['biome'].removeprefix('minecraft:')
                game = names.get(game, game)
                s['ice_reads'].append(dict(point=[r['x'], r['y'], r['z']], predicted=want, game=game, match=None if game is None else game == want))
    if offset != len(rows):
        raise ValueError('Report has rows beyond its recorded requests')
    expected_probes = Counter()
    for request in entry['requests']:
        if request['kind'] == 'probe':
            expected_probes[request['site']] += len(request['points'])
    controls = [s for s in sites.values() if s['role'] == 'present']
    sensitive_structures = {s['structure'] for s in controls} - {s['structure'] for s in controls if not s['hits']}
    out_sites = []
    for s in sites.values():
        observed = s['probes'] - s['probe_errors']
        if s['hits']:
            s['physically'] = 'present'
        elif not observed:
            s['physically'] = None
        elif observed != expected_probes[s['id']] or s['structure'] not in sensitive_structures:
            s['physically'] = 'inconclusive'
        else:
            s['physically'] = 'absent'
        s['as_expected'] = None if s['expected'] is None or s['physically'] in (None, 'inconclusive') else s['physically'] == s['expected']
        s['mineshaft_possible'] = bool(s['hits'] and s['mineshaft_flags'] and s['structure'] == 'shipwreck')
        if s['locate']:
            s['locate_as_labelled'] = None if s['locate']['found'] is None else s['locate']['found'] == s['found_1_26_70_3']
        s['blocks'] = dict(s['blocks'].most_common())
        s['hit_blocks'] = dict(s['hit_blocks'].most_common())
        out_sites.append(s)
    summary = {}
    for st in ('monument', 'shipwreck'):
        of = [s for s in out_sites if s['structure'] == st]
        controls = [s for s in of if s['role'] == 'present']
        missing = [s for s in of if s['role'] == 'missing']
        sensitive = bool(controls) and all(s['physically'] == 'present' for s in controls)
        resolved = [s for s in missing if s['physically'] in ('absent', 'present')]
        detected = [s['id'] for s in missing if s['physically'] == 'present']
        reading = 'inconclusive'
        if sensitive:
            if detected:
                reading = 'structure blocks at a missing site'
            elif len(resolved) == len(missing):
                reading = 'absent'
        summary[st] = dict(
            controls_seen=f"{sum(s['physically'] == 'present' for s in controls)}/{len(controls)}",
            missing_absent=f"{sum(s['physically'] == 'absent' for s in missing)}/{len(resolved)}",
            missing_with_blocks=detected,
            not_observed=[s['id'] for s in of if s['physically'] is None],
            reading=reading)
        if len(resolved) != len(missing):
            summary[st]['missing_inconclusive'] = [s['id'] for s in missing if s not in resolved]
    reads = [r for s in out_sites for r in s['ice_reads']]
    summary['ice_reads'] = f"{sum(r['match'] is True for r in reads)}/{sum(r['match'] is not None for r in reads)}"
    summary['locates_as_labelled'] = f"{sum(s.get('locate_as_labelled') is True for s in out_sites)}/{sum(s.get('locate_as_labelled') is not None for s in out_sites)}"
    summary['requests_run'] = f"{len(done)}/{len(entry['requests'])}"
    result = dict(cases_sha256=digest, report=str(report_path), status=report['status'],
                  wall_seconds=report.get('wall_seconds'), skipped_requests=report.get('skipped_requests', 0),
                  summary=summary, sites=out_sites, requests=done,
                  skipped_tail=[dict(index=i, site=req['site'], kind=req['kind'])
                                for i,req in enumerate(entry['requests']) if i >= len(done)])
    out = args.cases.with_name('results.json')
    out.write_text(json.dumps(result, indent=1) + '\n')
    print(json.dumps(summary, indent=1))
    for s in out_sites:
        loc = s['locate']['found'] if s['locate'] else None
        print(f"{s['id']} {s['structure']:9} {s['role']:8} locate={loc!s:5} probes={s['probes']:3} hits={s['hits']:3} "
              f"physically={s['physically']} ice={sum(r['match'] is True for r in s['ice_reads'])}/{len(s['ice_reads'])} "
              f"top={list(s['blocks'])[:4]}")


if __name__ == '__main__':
    main()

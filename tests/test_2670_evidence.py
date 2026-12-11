import importlib
import json
from pathlib import Path
import sys

import pytest


@pytest.fixture
def scorers(monkeypatch):
    root = Path(__file__).resolve().parents[1]
    monkeypatch.syspath_prepend(str(root / 'scripts/bedrock_26_70'))
    return tuple(importlib.import_module(name) for name in
                 ('score_verification', 'score_physical_check', 'compare_models'))


def test_keyed_locates_and_unknown(scorers):
    scoring, _, _ = scorers
    a = dict(dimension='overworld', structure='temple', origin=[1,2])
    queries = [dict(a, type='jungle_temple'), dict(a, type='desert_pyramid'),
               dict(a, dimension='nether', structure='fortress')]
    rows = [dict(q, output='Could not find that structure nearby') for q in queries]
    assert list(scoring.aligned_locates(queries, [rows[2], *rows[:2]])) == rows
    for invalid in (rows[:2], [rows[1],rows[0],rows[2]], rows + rows[:1]):
        with pytest.raises(ValueError):
            list(scoring.aligned_locates(queries, invalid))
    assert scoring.locate_result(rows[0], [1,2], 32)[2] is False
    assert scoring.locate_result({'output':'Syntax error'}, [1,2], 32)[2] is None
    with pytest.raises(ValueError):
        scoring.validate_points([['overworld',1,2,3]], [dict(dimension='nether',x=1,y=2,z=3)])


def test_report_selection_rejects_duplicate_and_wrong_identity(scorers, tmp_path, monkeypatch):
    scoring, _, _ = scorers
    report = tmp_path / 'report'
    row = dict(seed='1', version='new', status='observed')
    report.write_text(json.dumps(dict(row, cases_sha256='target')))
    attempt = dict(row, report=str(report))
    for attempts in ([attempt, attempt], [dict(attempt,seed='2')]):
        monkeypatch.setattr(scoring, 'load_ledger', lambda: dict(attempts=attempts))
        with pytest.raises(ValueError):
            scoring.selected_reports('target')


def test_declared_tail_and_parallel_arrays(scorers, tmp_path, monkeypatch):
    _, physical, models = scorers
    entry = dict(seed='1', sites=[], locates=[], requests=[dict(points=[['overworld',0,1,2]])])
    cases = tmp_path / 'cases.json'
    cases.write_text(json.dumps(dict(seeds=[entry],presence={'shipwreck':{'regex':'wood'}})))
    import hashlib
    report = dict(seed='1', version='1.26.70.3', status='observed', cases_sha256=hashlib.sha256(cases.read_bytes()).hexdigest(),
                  locates=[], batches=[], points=[])
    reply = tmp_path / 'report.json'
    monkeypatch.setattr(sys, 'argv', ['score', '--cases', str(cases), '--report', str(reply)])
    for change in ({}, {'skipped_requests':2}, {'batches':[{'rows':0}]}):
        reply.write_text(json.dumps({**report, **change}))
        with pytest.raises(ValueError):
            physical.main()
    with pytest.raises(ValueError, match='length'):
        models.run_probe('/usr/bin/true', ['B 1 0 0 0 0'])


def test_unknown_never_enters_accuracy_denominator(scorers, monkeypatch, tmp_path):
    scoring, _, _ = scorers
    q = dict(dimension='overworld', structure='monument', type='monument', role='control', origin=[0,0],
             predicted_2652='raw', predicted_2670='viable')
    case = dict(seed='1', locates=[q], points=[['overworld',0,63,0]], point_kinds=['surface'],
                points_predicted_2652=['river'], points_predicted_2670=['river'])
    cases = tmp_path / 'cases.json'
    cases.write_text(json.dumps(dict(method=dict(match_distance=dict(monument=4)), seeds=[case])))
    r = dict(locates=[dict(q, output='Unknown command')], points=[dict(dimension='overworld',x=0,y=63,z=0,error='timeout')])
    monkeypatch.setattr(scoring, 'selected_reports', lambda digest: {('1.26.70.3','1'):r})
    monkeypatch.setattr(sys, 'argv', ['score', '--cases', str(cases)])
    scoring.main()
    result = json.loads((tmp_path / 'results.json').read_text())
    assert result['sites'][0]['found'] is None and result['points'][0]['right_2670'] is None
    assert result['summary']['monument | control'] == result['points_summary']['surface'] == {'unknown':1}
    assert result['wrong_2670'] == result['wrong_points_2670'] == []
    r['points'] = []
    with pytest.raises(ValueError):
        scoring.main()


@pytest.mark.parametrize('probe', ['skipped', 'partial_error', 'missing_block', 'no_control', 'all_clear'])
def test_physical_negatives_require_complete_probe(scorers, monkeypatch, tmp_path, probe):
    import hashlib
    _, physical, _ = scorers
    requests = [
        dict(site='positive', kind='probe', points=[['overworld', 0, 63, 0]]),
        dict(site='positive', kind='ice', points=[['overworld', 0, 0, 0]], predicted=['ice_caves']),
        dict(site='unknown', kind='probe', points=[['overworld', 8, 63, 8], ['overworld', 8, 64, 8]]),
    ]
    entry = dict(seed='1', locates=[], requests=requests, sites=[
        dict(id='positive', structure='monument', role='present', expected='present'),
        dict(id='unknown', structure='monument', role='missing', expected='absent'),
    ])
    if probe == 'no_control':
        entry['sites'][0]['role'] = 'unlabelled'
    cases = tmp_path / 'cases.json'
    cases.write_text(json.dumps(dict(seeds=[entry], presence={
        'shipwreck':{'regex':'wood'}, 'monument':{'contains':['prismarine'], 'ids':[]}, 'mineshaft_flags':[],
    })))
    report = tmp_path / 'report.json'
    report.write_text(json.dumps(dict(seed='1', version='1.26.70.3', status='observed',
        cases_sha256=hashlib.sha256(cases.read_bytes()).hexdigest(), locates=[], skipped_requests=1,
        batches=[dict(rows=1, seconds=1), dict(rows=1, seconds=1)],
        points=[dict(dimension='overworld', x=0,y=63,z=0,block='prismarine'),
                dict(dimension='overworld', x=0,y=0,z=0,biome=None)])))
    monkeypatch.setattr(sys, 'argv', ['physical', '--cases', str(cases), '--report', str(report)])
    if probe != 'skipped':
        data = json.loads(report.read_text())
        data['skipped_requests'] = 0
        data['batches'].append(dict(rows=2, seconds=1))
        last = dict(dimension='overworld', x=8, y=64, z=8, block='water')
        if probe == 'partial_error':
            last['error'] = 'read failed'
        elif probe == 'missing_block':
            del last['block']
        data['points'].extend([dict(dimension='overworld', x=8, y=63, z=8, block='water'), last])
        report.write_text(json.dumps(data))
    physical.main()
    result = json.loads((tmp_path / 'results.json').read_text())
    assert result['summary']['monument']['reading'] == ('absent' if probe == 'all_clear' else 'inconclusive')
    if probe == 'no_control':
        assert result['sites'][1]['physically'] == 'inconclusive'
    assert result['summary']['monument']['missing_with_blocks'] == []
    assert result['summary']['ice_reads'] == '0/0'

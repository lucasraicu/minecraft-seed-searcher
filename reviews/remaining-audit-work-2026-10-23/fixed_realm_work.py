"""Benchmark-only Realm work capture; production source and clocks stay unchanged.

Run in a separately bounded process: event checks cannot interrupt native calls.
Timing includes instrumentation and is not uninstrumented production throughput.
"""
import hashlib
import json
import time
import types


def encoded(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def digest(value):
    return hashlib.sha256(encoded(value)).hexdigest()


class WorkLimit(RuntimeError):
    pass


class Recorder:
    def __init__(self, max_events=200000, seconds=30):
        if type(max_events) is not int or not 1 <= max_events <= 2000000:
            raise ValueError('Invalid event allowance')
        if type(seconds) not in (int, float) or not 0 < seconds <= 600:
            raise ValueError('Invalid wall allowance')
        self.events = []
        self.max_events = max_events
        self.deadline = time.monotonic() + seconds

    def emit(self, *event):
        if len(self.events) >= self.max_events or time.monotonic() >= self.deadline:
            raise WorkLimit('Fixed work aborted; no timing result is valid')
        self.events.append(json.loads(encoded(event)))

def isolated(source, recorder):
    """Instrument exact expressions; source drift requires explicit review."""
    text = source.decode('utf-8')
    replacements = (
        ('            if work%128==0', "            _emit('pair', work, i, j)\n            if work%128==0"),
        ('                common=[n for n in edges[i]&edges[j] if n>j]',
         "                _emit('triangle_edge', i, j)\n"
         "                common=[n for n in edges[i]&edges[j] if _emit('triangle_member', i, j, n) is None and n>j]"),
    )
    for old, new in replacements:
        if text.count(old) != 1:
            raise ValueError('Realm instrumentation source changed')
        text = text.replace(old, new)
    module = types.ModuleType('seed_search.catalog._fixed_work')
    module.__package__ = 'seed_search.catalog'
    module.__file__ = '<fixed-realm-work>'
    exec(compile(text, module.__file__, 'exec'), module.__dict__)
    module.time = types.SimpleNamespace(monotonic=lambda: 0.0)
    module._emit = recorder.emit
    original = module.RealmScene.evaluate

    def evaluate(scene, center, side, deadline):
        recorder.emit('center', side, center)
        try:
            result = original(scene, center, side, deadline)
        except module.EvaluationBudget:
            recorder.emit('center_budget', side, center)
            raise
        recorder.emit('center_result', side, center, result)
        return result

    module.RealmScene.evaluate = evaluate
    return module


def capture(source, observation, calibration, *, max_centers=81, max_events=200000, seconds=30):
    recorder = Recorder(max_events, seconds)
    module = isolated(source, recorder)
    started = time.monotonic()
    output = module.evaluate_large_realms(observation, calibration, max_centers=max_centers, seconds=30)
    recorder.emit('complete', output)
    return dict(revision='fixed-realm-work-v1', source_sha256=hashlib.sha256(source).hexdigest(),
                observation_sha256=digest(observation), calibration_sha256=digest(calibration),
                max_centers=max_centers, events=recorder.events, trace_sha256=digest(recorder.events),
                output=output, wall_seconds=time.monotonic()-started)


def replay(source, observation, calibration, expected, **limits):
    actual = capture(source, observation, calibration, max_centers=expected['max_centers'], **limits)
    for key in ('revision', 'source_sha256', 'observation_sha256', 'calibration_sha256',
                'max_centers', 'events', 'trace_sha256', 'output'):
        if actual[key] != expected[key]:
            raise ValueError('Fixed-work replay mismatch: ' + key)
    return actual

"""Finite real-native trace with recorded local clocks; benchmark processes only."""
import ast
from contextlib import contextmanager
import copy
import hashlib
import importlib
import inspect
import json
import textwrap
import types
import struct


class TraceMismatch(BaseException):
    """Cannot be swallowed by extraction's recoverable predictor exceptions."""


def normalized(value):
    if hasattr(value, 'tolist'):
        return normalized(value.tolist())
    if isinstance(value, dict):
        return {k: normalized(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [normalized(v) for v in value]
    if value is None or type(value) in (str, int, bool, float):
        return value
    raise TraceMismatch(f'Unsupported trace type {type(value).__name__}')


def encoded(value):
    return json.dumps(normalized(value), sort_keys=True, separators=(',', ':'),
                      allow_nan=False).encode()


def hashed(value):
    return hashlib.sha256(encoded(value)).hexdigest()


class Trace:
    def __init__(self, mode='record', expected=None, max_events=2000000):
        if mode not in ('record', 'replay') or type(max_events) is not int or not 1 <= max_events <= 2000000:
            raise ValueError('Invalid trace mode/event allowance')
        self.mode, self.max_events = mode, max_events
        self.events, self.index, self.bytes = [], 0, 0
        self.work_count = 0
        self.hot_hash, self.hot_count = hashlib.sha256(), 0
        if mode == 'replay':
            if (not isinstance(expected, dict) or set(expected) != {'revision', 'events', 'sha256', 'event_count'}
                    or expected['revision'] != 'full-production-work-trace-v2'
                    or hashed(expected['events']) != expected['sha256']):
                raise TraceMismatch('Invalid expected trace identity')
            if len(expected['events']) > max_events:
                raise TraceMismatch('Expected trace event allowance')
            self.expected = copy.deepcopy(expected['events'])
            self.expected_count = expected['event_count']
            if type(self.expected_count) is not int or not 0 <= self.expected_count <= max_events:
                raise TraceMismatch('Invalid expected individual work count')

    def _flush(self):
        if self.hot_count:
            value = [self.hot_count, self.hot_hash.hexdigest()]
            self.hot_hash, self.hot_count = hashlib.sha256(), 0
            self._row('ordered_work_block', value)

    def _row(self, label, value):
        row = [label, normalized(value)]
        raw = encoded(row)
        self.bytes += len(raw)
        if self.index >= self.max_events or self.bytes > 256 << 20:
            raise TraceMismatch('Trace event/byte allowance exceeded')
        if self.mode == 'replay':
            if self.index >= len(self.expected) or self.expected[self.index] != row:
                exp = self.expected[self.index] if self.index < len(self.expected) else '<end>'
                raise TraceMismatch(f'Trace mismatch at {self.index}: expected {exp!r}, actual {row!r}')
        else:
            self.events.append(json.loads(raw))
        self.index += 1

    def event(self, label, value):
        self.work_count += 1
        if self.work_count > self.max_events:
            raise TraceMismatch('Individual work event allowance exceeded')
        tags = {'spread_pair': 1, 'spread_triangle_edge': 2, 'spread_triangle_member': 3}
        raw = None
        if label == 'logical_biome_point':
            raw = struct.pack('<Bqiiiii',6,*value)
        elif label in tags:
            raw = struct.pack('<BB'+'q'*len(value), tags[label], len(value), *value)
        elif label == 'native_input' and value[0] == 'biome':
            raw = struct.pack('<Bq', 4, int(value[1])) + bytes.fromhex(value[2])
        elif label == 'native_output' and value[0] == 'biome':
            raw = b'\x05'+bytes.fromhex(value[1])
        if raw is not None:
            self.hot_hash.update(raw); self.hot_count += 1
            if self.hot_count >= 4096:
                self._flush()
            return
        self._flush()
        self._row(label, value)

    def clock(self, module, name, actual):
        label = f'clock:{module}:{name}'
        self._flush()
        if self.mode == 'replay':
            if self.index >= len(self.expected) or self.expected[self.index][0] != label:
                raise TraceMismatch(f'Clock sequence mismatch at {self.index}: {label}')
            value = self.expected[self.index][1]
        else:
            value = actual()
        self.event(label, value)
        return value

    def finish(self):
        self._flush()
        if self.mode == 'replay' and self.index != len(self.expected):
            raise TraceMismatch(f'Missing events: {self.index}/{len(self.expected)}')
        if self.mode == 'replay' and self.work_count != self.expected_count:
            raise TraceMismatch('Individual work count mismatch')
        events = copy.deepcopy(self.expected if self.mode == 'replay' else self.events)
        return dict(revision='full-production-work-trace-v2', events=events,
                    event_count=self.work_count, sha256=hashed(events))


class ClockProxy:
    def __init__(self, original, trace, module):
        self.original, self.trace, self.module = original, trace, module

    def __getattr__(self, name):
        fn = getattr(self.original, name)
        if name in ('monotonic', 'perf_counter', 'process_time'):
            return lambda: self.trace.clock(self.module, name, fn)
        return fn


class SpreadTransformer(ast.NodeTransformer):
    def __init__(self):
        self.counts = [0, 0, 0]

    @staticmethod
    def emit(label, names):
        return ast.Call(ast.Name('_production_trace_emit', ast.Load()),
            [ast.Constant(label), ast.List([ast.Name(n, ast.Load()) for n in names], ast.Load())], [])

    def visit_For(self, node):
        self.generic_visit(node)
        if isinstance(node.target, ast.Tuple) and isinstance(node.target.elts[0], ast.Name) and node.target.elts[0].id == 'work':
            node.body.insert(0, ast.Expr(self.emit('spread_pair', ('work', 'i', 'j'))))
            self.counts[0] += 1
        elif isinstance(node.target, ast.Name) and node.target.id == 'j':
            node.body.insert(0, ast.Expr(self.emit('spread_triangle_edge', ('i', 'j'))))
            self.counts[1] += 1
        return node

    def visit_ListComp(self, node):
        self.generic_visit(node)
        gen = node.generators[0]
        if isinstance(gen.target, ast.Name) and gen.target.id == 'n' and isinstance(gen.iter, ast.BinOp) and isinstance(gen.iter.op, ast.BitAnd):
            gen.ifs.insert(0, ast.Compare(self.emit('spread_triangle_member', ('i', 'j', 'n')),
                                       [ast.Is()], [ast.Constant(None)]))
            self.counts[2] += 1
        return node


@contextmanager
def install(trace):
    """All wrapped native functions execute; no prerecorded native answers are used."""
    restore = []
    def replace(obj, name, value):
        restore.append((obj, name, getattr(obj, name)))
        setattr(obj, name, value)
    try:
        modules = {}
        for name in ('harvest_native', 'extract', 'realm_evaluation', 'realm_evaluation_fast',
                     'realm_observations', 'biome_extension'):
            mod = importlib.import_module('seed_search.catalog.'+name)
            modules[name] = mod
            if hasattr(mod, 'time'):
                replace(mod, 'time', ClockProxy(mod.time, trace, name.removesuffix('_fast')))
        from seed_search.backend import Backend
        for name in ('structures', 'biome_points', 'attempt', 'biome'):
            original = getattr(Backend, name)
            def call(self, *args, _fn=original, _name=name, **kwargs):
                if _name in ('biome','biome_points'):
                    # Expanded row-major logical work, independent of CFFI grouping.
                    result = _fn(self, *args, **kwargs)
                    if _name == 'biome':
                        xyz=[args[:3]]; values=[result];dimension=kwargs.get('dimension',args[3] if len(args)>3 else 0)
                    else:
                        xyz=args[0];values=result;dimension=kwargs.get('dimension',args[1] if len(args)>1 else 0)
                    if len(xyz)!=len(values):raise TraceMismatch('Logical native batch truncated')
                    seed=int(self.seed);seed=seed-(1<<64) if seed>=(1<<63) else seed
                    for point,raw in zip(xyz,values):
                        trace.event('logical_biome_point',[seed,int(dimension),*map(int,point),int(raw)])
                    return result
                scalar = False
                request_hash = (hashlib.sha256(json.dumps([args, kwargs], sort_keys=True,
                    separators=(',', ':'), allow_nan=False).encode()).hexdigest()
                    if scalar else hashed([args, kwargs]))
                trace.event('native_input', [_name, str(self.seed), request_hash])
                result = _fn(self, *args, **kwargs)
                output_hash = hashlib.sha256(str(result).encode()).hexdigest() if scalar and type(result) is int else hashed(result)
                trace.event('native_output', [_name, output_hash])
                return result
            replace(Backend, name, call)
        for name, clsname in (('realm_evaluation', 'RealmScene'), ('realm_evaluation_fast', 'FastRealmScene')):
            mod, cls = modules[name], getattr(modules[name], clsname)
            original = cls.evaluate
            def evaluate(self, center, side, deadline, _fn=original):
                trace.event('realm_center', [side, center])
                result = _fn(self, center, side, deadline)
                trace.event('realm_result', result)
                return result
            replace(cls, 'evaluate', evaluate)
            tree = ast.parse(textwrap.dedent(inspect.getsource(cls._spread)))
            node = tree.body[0]
            node.name, node.decorator_list = '_production_trace_spread', []
            transformer = SpreadTransformer()
            tree = transformer.visit(tree)
            if transformer.counts != [1, 1, 1]:
                raise TraceMismatch(f'Unexpected spread source: {transformer.counts}')
            namespace = dict(mod.__dict__)
            namespace['_production_trace_emit'] = trace.event
            exec(compile(ast.fix_missing_locations(tree), '<production-spread-trace>', 'exec'), namespace)
            descriptor = cls.__dict__['_spread']
            restore.append((cls, '_spread', descriptor))
            cls._spread = staticmethod(namespace['_production_trace_spread'])
        yield
    finally:
        for obj, name, old in reversed(restore):
            setattr(obj, name, old)

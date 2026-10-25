import time
import unittest
from production_trace import Trace, TraceMismatch, ClockProxy, install


class TraceTests(unittest.TestCase):
    def test_roundtrip_clocks_and_ownership(self):
        t = Trace()
        value = {'nested': [1]}
        t.event('x', value)
        value['nested'].append(2)
        original = time.monotonic
        proxy = ClockProxy(time, t, 'test')
        stamp = proxy.monotonic()
        self.assertIs(time.monotonic, original)
        receipt = t.finish()
        replay = Trace('replay', receipt)
        replay.event('x', {'nested': [1]})
        self.assertEqual(replay.clock('test', 'monotonic', lambda: 999), stamp)
        self.assertEqual(replay.finish(), receipt)

    def test_missing_extra_and_changed_work(self):
        t = Trace(); t.event('x', 1)
        receipt = t.finish()
        with self.assertRaises(TraceMismatch):
            Trace('replay', receipt).finish()
        replay = Trace('replay', receipt)
        with self.assertRaises(TraceMismatch):
            replay.event('x', 2)
        replay = Trace('replay', receipt)
        replay.event('x', 1)
        with self.assertRaises(TraceMismatch):
            replay.event('extra', 1)

    def test_bounds_and_corruption(self):
        t = Trace(max_events=1); t.event('x', 1)
        with self.assertRaises(TraceMismatch): t.event('x', 1)
        receipt = t.finish(); receipt['events'][0][1] = 3
        with self.assertRaises(TraceMismatch): Trace('replay', receipt)

    def test_real_native_forwarding_spread_and_restore(self):
        from seed_search.backend import Backend
        from seed_search.catalog import realm_evaluation as realm
        from seed_search.catalog import realm_evaluation_fast as fast
        old_clock = time.monotonic
        old_method = Backend.attempt
        old_spread = realm.RealmScene.__dict__['_spread']
        points = [(-300, -300), (300, -300), (0, 300)]
        trace = Trace()
        with install(trace):
            with Backend(17) as backend:
                actual = backend.attempt('village', 0, 0)
            result = realm.RealmScene._spread(points, (0, 0), 10**12)
        self.assertTrue(result[0])
        self.assertIs(time.monotonic, old_clock)
        self.assertIs(Backend.attempt, old_method)
        self.assertIs(realm.RealmScene.__dict__['_spread'], old_spread)
        receipt = trace.finish()
        self.assertTrue(any(x[0]=='ordered_work_block' for x in receipt['events']))
        replay = Trace('replay', receipt)
        with install(replay):
            with Backend(17) as backend:
                self.assertEqual(backend.attempt('village', 0, 0), actual)
            self.assertEqual(fast.FastRealmScene._spread(points, (0, 0), 10**12), result)
        self.assertEqual(replay.finish(), receipt)

    def test_nested_order_checked_inside_compact_blocks(self):
        trace = Trace()
        trace.event('spread_pair', [0, 1, 2])
        trace.event('spread_pair', [1, 2, 3])
        receipt = trace.finish()
        replay = Trace('replay', receipt)
        replay.event('spread_pair', [1, 2, 3])
        replay.event('spread_pair', [0, 1, 2])
        with self.assertRaises(TraceMismatch): replay.finish()

    def test_restore_after_unswallowable_native_mismatch(self):
        from seed_search.backend import Backend
        from seed_search.catalog import harvest_native
        old_method, old_time = Backend.attempt, harvest_native.time
        with self.assertRaises(TraceMismatch):
            with install(Trace(max_events=1)):
                with Backend(17) as backend:
                    backend.attempt('village', 0, 0)
        self.assertIs(Backend.attempt, old_method)
        self.assertIs(harvest_native.time, old_time)


if __name__ == '__main__': unittest.main()

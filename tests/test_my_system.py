"""Independent analytical fixtures and malformed real-world capture boundaries."""
import importlib.util
import math
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('my_system', ROOT / 'python/my_system.py')
motor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(motor)


def fixture(gain=4, tau=.4, cpr=10000, run_seconds=8):
    rows = []
    for ms in range(0, int((run_seconds + 2) * 1000) + 1, 20):
        after_step = max(0, ms / 1000 - 1)
        on_time = min(after_step, run_seconds)
        # Integral of an independently specified first-order speed response.
        revolutions = gain * 40 / 60 * (on_time - tau * (1 - math.exp(-on_time / tau)))
        if after_step > run_seconds:
            final_speed = gain * 40 * (1 - math.exp(-run_seconds / tau))
            revolutions += final_speed / 60 * tau * (1 - math.exp(-(after_step - run_seconds) / tau))
        rows.append([ms, 40 if 1000 <= ms < (run_seconds + 1) * 1000 else 0, round(revolutions * cpr)])
    return rows


class CalibrationTests(unittest.TestCase):
    def test_known_reference_turns(self):
        self.assertEqual(motor.calibrate(20, 720, 5)['counts_per_rev'], 140)

    def test_fractional_output_shaft_resolution_is_allowed(self):
        self.assertAlmostEqual(motor.calibrate(302, 715, 3)['counts_per_rev'], 137.6666666667)

    def test_invalid_calibrations_are_rejected(self):
        for args in [(0, 0, 1), (50, 20, 1), (0, 20, 0), (0, 20, float('nan')), (0, 20.5, 1)]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                motor.calibrate(*args)


class RawCaptureTests(unittest.TestCase):
    def test_legacy_rpm_does_not_define_measured_speed(self):
        d = motor.parse_capture('time_ms,pwm_percent,count_A,rpm\n0,0,0,9999\n1000,40,280,9999\n# Finished')
        speed = motor.speed_series(d['runs'][0]['rows'], 140)
        self.assertEqual(speed['rpm_raw'][-1], 120)

    def test_change_calibration_recalculates_same_raw_data(self):
        rows = [[0, 0, 0], [1000, 40, 280]]
        self.assertEqual(motor.speed_series(rows, 280)['latest_rpm'], 60)
        self.assertEqual(motor.speed_series(rows, 140)['latest_rpm'], 120)

    def test_segments_are_not_joined_across_resets(self):
        d = motor.parse_capture('20,0,0\n40,40,2\n20,0,0\n40,40,3\n# Finished')
        self.assertEqual([len(r['rows']) for r in d['runs']], [2, 2])
        self.assertEqual(d['selected'], 1)

    def test_malformed_capture_not_silently_clean(self):
        d = motor.parse_capture('time_ms,pwm_percent,count_A\n0,0,0\n20,40,1\ncorrupt\n# Finished')
        self.assertEqual(d['runs'][0]['malformed'], 1)

    def test_counter_reset_splits_even_when_time_increases(self):
        d = motor.parse_capture('20,0,10\n40,40,20\n60,40,0\n80,40,1')
        self.assertEqual(len(d['runs']), 2)

    def test_nonfinite_and_invalid_raw_values(self):
        for line in ['nan,0,0', '20,101,0', '20,-1,0', '20,40,-1', '20.1,40,1', '20,40,1.1']:
            with self.subTest(line=line), self.assertRaises(ValueError):
                motor.parse_row(line)

    def test_complete_and_partial_csv_roundtrip(self):
        text = '# metadata {"profile":{"counts_per_rev":140}}\ntime_ms,pwm_percent,count_A\n0,0,0\n20,40,2\n# Finished\n'
        d = motor.parse_capture(text)
        self.assertTrue(d['runs'][0]['complete'])
        self.assertEqual(d['metadata']['profile']['counts_per_rev'], 140)
        self.assertFalse(motor.parse_capture(text.replace('# Finished', '# Stopped'))['runs'][0]['complete'])

    def test_real_supplied_recording_retains_clean_run(self):
        text = (ROOT / 'data/my-system/bench-2026-11-30.csv').read_text()
        d = motor.parse_capture(text)
        r = d['runs'][0]
        self.assertEqual(len(r['rows']), 3099)
        self.assertTrue(r['complete'])
        self.assertEqual(r['rows'][0], [20, 0, 0])
        self.assertEqual(r['rows'][-1], [61982, 0, 25075])
        self.assertEqual(r['malformed'], 0)


class IdentificationTests(unittest.TestCase):
    def test_recovers_known_gain_and_tau_from_interval_counts(self):
        result = motor.estimate(fixture(), 10000, complete=True)
        self.assertAlmostEqual(result['K'], 4, delta=.01)
        self.assertAlmostEqual(result['tau'], .4, delta=.005)
        self.assertEqual(result['K_units'], 'RPM per PWM percentage point')

    def test_cpr_changes_gain_scale_not_time_constant(self):
        a = motor.estimate(fixture(), 10000, complete=True)
        b = motor.estimate(fixture(), 20000, complete=True)
        self.assertAlmostEqual(b['K'], a['K'] / 2, places=6)
        self.assertAlmostEqual(b['tau'], a['tau'], places=6)

    def test_missing_baseline_and_no_step(self):
        for rows in [fixture()[50:], [[i * 20, 0, 0] for i in range(100)]]:
            with self.assertRaises(ValueError):
                motor.estimate(rows, 10000)

    def test_no_motion_does_not_create_a_model(self):
        rows = [[i * 20, 0 if i < 50 else 40, 0] for i in range(300)]
        with self.assertRaises(ValueError):
            motor.estimate(rows, 140)

    def test_incomplete_and_corrupt_captures_have_warnings(self):
        result = motor.estimate(fixture(), 10000, complete=False, malformed=2)
        self.assertTrue(any('partial' in w for w in result['warnings']))
        self.assertTrue(any('Malformed' in w for w in result['warnings']))

    def test_display_window_does_not_change_estimation(self):
        rows = fixture()
        before = motor.estimate(rows, 10000, complete=True)
        motor.speed_series(rows, 10000, 500)
        after = motor.estimate(rows, 10000, complete=True)
        self.assertEqual(before['K'], after['K'])
        self.assertEqual(before['tau'], after['tau'])

    def test_sampling_resolution_warning(self):
        result = motor.estimate(fixture(tau=.01, cpr=100000), 100000, complete=True)
        self.assertTrue(any('sampling' in w for w in result['warnings']))

    def test_real_recording_drift_is_not_hidden(self):
        d = motor.parse_capture((ROOT / 'data/my-system/bench-2026-11-30.csv').read_text())
        r = d['runs'][0]
        result = motor.estimate(r['rows'], 140, complete=True)
        self.assertTrue(any('drift' in w for w in result['warnings']))


if __name__ == '__main__':
    unittest.main()


class TestPiStartingPoint(unittest.TestCase):
    def test_percent_to_byte_units_and_closed_loop_time(self):
        from python.my_system import suggest_pi
        result = suggest_pi(2.4436119785627075, .5209470853885847)
        self.assertAlmostEqual(result['gain_byte'], 2.4436119785627075 * 100 / 255)
        self.assertAlmostEqual(result['kp'] / result['ki'], .5209470853885847)
        self.assertAlmostEqual(result['gain_byte'] * result['ki'] * result['response_time'], 1)

    def test_pi_invalid_inputs(self):
        from python.my_system import suggest_pi
        for gain, tau in [(0,1), (1,0), (float('nan'),1), (1,float('inf')), (1e-9,1)]:
            with self.assertRaises(ValueError):
                suggest_pi(gain, tau)

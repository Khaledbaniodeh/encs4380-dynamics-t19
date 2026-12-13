"""Motor bench measurements. Standard Python, also run in-browser with Pyodide.

Transport sends time_ms, PWM in percent (0..100), and cumulative A CHANGE
counts at the gearbox output. Logged legacy RPM is deliberately ignored.
CPR means counts per *output-shaft* revolution with this exact counting mode.
The first-order fit is a candidate model, never an automatic hardware pass.
"""
import json
import math
import statistics


def positive(value, label):
    value = float(value)
    if not math.isfinite(value) or value <= 0:
        raise ValueError(label + ' must be finite and greater than zero.')
    return value


def calibrate(start_count, end_count, revolutions):
    turns = positive(revolutions, 'Completed revolutions')
    start, end = int(start_count), int(end_count)
    if start != float(start_count) or end != float(end_count) or start < 0 or end <= start:
        raise ValueError('Calibration needs increasing whole-number counts.')
    return {'counts_per_rev': (end - start) / turns,
            'counts': end - start, 'revolutions': turns,
            'method': 'Manual reference: completed output-shaft revolutions; A CHANGE counting.'}


def parse_row(line):
    fields = line.strip().split(',')
    if len(fields) not in (3, 4):
        raise ValueError('Expected time_ms,pwm_percent,count_A[,legacy_rpm].')
    t, u, count = map(float, fields[:3])
    if not all(math.isfinite(v) for v in (t, u, count)):
        raise ValueError('Nonfinite reading.')
    if t < 0 or t != int(t) or not 0 <= u <= 100 or count < 0 or count != int(count):
        raise ValueError('Invalid timestamp, PWM percentage or cumulative count.')
    return [int(t), u, int(count)]


def parse_capture(text):
    """Split mixed sessions; never stitch across headers/resets/counter resets."""
    if len(text) > 4_000_000:
        raise ValueError('File is too large. Import a log below 4 MB.')
    runs, current, skipped, total_rows = [], None, 0, 0
    metadata = {}
    def new_run():
        run = {'rows': [], 'complete': False, 'malformed': 0, 'reason': ''}
        runs.append(run)
        return run
    for original in text.splitlines():
        line = original.strip().lstrip('\ufeff')
        if not line:
            continue
        if line.startswith('# metadata '):
            try:
                candidate = json.loads(line[11:])
                if isinstance(candidate, dict):
                    metadata = candidate
            except (ValueError, TypeError):
                skipped += 1
            continue
        if line.lower().startswith('time_ms,'):
            current = new_run()
            continue
        if line.startswith('#'):
            tag = line[1:].strip().lower()
            if tag.startswith('finished') and current:
                current['complete'] = True
            elif tag.startswith(('stopped', 'watchdog', 'disconnected')) and current:
                current['reason'] = tag
            elif tag.startswith(('ready', 'send s')):
                current = None
            continue
        try:
            row = parse_row(line)
        except (ValueError, OverflowError):
            skipped += 1
            if current and not current['complete']:
                current['malformed'] += 1
            continue
        if current is None or current['complete']:
            current = new_run()
        if current['rows'] and (row[0] <= current['rows'][-1][0] or row[2] < current['rows'][-1][2]):
            current['reason'] = 'Timestamp/counter reset before the next segment.'
            current = new_run()
        current['rows'].append(row)
        total_rows += 1
        if total_rows > 25000:
            raise ValueError('Import is limited to 25,000 readings.')
    runs = [r for r in runs if r['rows']]
    if not runs:
        raise ValueError('No valid raw readings were found.')
    completed = [i for i, r in enumerate(runs) if r['complete'] and not r['malformed']]
    return {'runs': runs, 'selected': completed[-1] if completed else len(runs) - 1,
            'skipped': skipped, 'metadata': metadata}


def validate_rows(rows):
    if not rows or len(rows) > 25000:
        raise ValueError('A capture needs 1..25,000 readings.')
    previous = None
    for row in rows:
        if len(row) < 3:
            raise ValueError('A reading is missing a raw field.')
        checked = parse_row(','.join(str(v) for v in row[:3]))
        if previous and (checked[0] <= previous[0] or checked[2] < previous[2]):
            raise ValueError('Time/counter reset detected. Select a single continuous capture.')
        previous = checked


def speed_series(rows, counts_per_rev, window_ms=200):
    """Raw interval speed and a trailing-window display; no speed is assumed."""
    cpr = positive(counts_per_rev, 'Counts per revolution')
    window_ms = positive(window_ms, 'Display window')
    validate_rows(rows)
    time, raw, display = [], [], []
    left = 0
    for i, row in enumerate(rows):
        time.append(row[0] / 1000)
        if i == 0:
            raw.append(None)
            display.append(None)
            continue
        last = rows[i - 1]
        raw.append((row[2] - last[2]) * 60000 / (cpr * (row[0] - last[0])))
        while left + 1 < i and rows[left + 1][0] <= row[0] - window_ms:
            left += 1
        display.append((row[2] - rows[left][2]) * 60000 / (cpr * (row[0] - rows[left][0])))
    return {'time': time, 'rpm_raw': raw, 'rpm_display': display,
            'pwm': [r[1] for r in rows], 'count': rows[-1][2],
            'latest_rpm': display[-1], 'samples': len(rows)}


def _mean(values):
    return statistics.mean(values) if values else 0.0


def estimate(rows, counts_per_rev, fit_seconds=5, complete=False, malformed=0):
    """Fit the taught y=y0+delta_y*(1-exp(-t/tau)) model at one PWM step.

    Each observed speed is a count difference over a time interval. Average
    the candidate exponential over that SAME interval (its elementary
    integral), rather than treating the interval average as an instant.
    A bounded one-dimensional search chooses tau; amplitude is linear LS.
    This is our own small standard-library estimator, not a solver library.
    """
    cpr = positive(counts_per_rev, 'Counts per revolution')
    fit_seconds = positive(fit_seconds, 'Startup fitting window')
    validate_rows(rows)
    if len(rows) < 10:
        raise ValueError('Record more samples before estimating a model.')
    base_u = statistics.median(r[1] for r in rows[:5])
    step = next((i for i in range(5, len(rows)) if rows[i][1] - base_u > .1), None)
    if step is None:
        raise ValueError('No rising PWM step was found. Speed can still be displayed.')
    t0 = rows[step][0] / 1000
    if step < 8 or rows[step - 1][0] - rows[0][0] < 300:
        raise ValueError('The PWM step needs at least 0.3 s of baseline readings.')
    target_u = rows[step][1]
    end = next((i for i in range(step + 1, len(rows)) if abs(rows[i][1] - target_u) > .1), len(rows))
    active_seconds = (rows[end - 1][0] - rows[step][0]) / 1000
    horizon = min(fit_seconds, active_seconds)
    if horizon < .5:
        raise ValueError('At least 0.5 s of step response is needed.')
    baseline = rows[:step]
    y0 = (baseline[-1][2] - baseline[0][2]) * 60000 / (cpr * (baseline[-1][0] - baseline[0][0]))
    intervals = []
    for i in range(step + 1, end):
        a, b = rows[i - 1], rows[i]
        ta, tb = a[0] / 1000 - t0, b[0] / 1000 - t0
        if tb > horizon:
            break
        y = (b[2] - a[2]) * 60000 / (cpr * (b[0] - a[0]))
        intervals.append((ta, tb, y))
    if len(intervals) < 10:
        raise ValueError('Too few response samples in the selected fitting window.')

    def fit(log_tau):
        tau = math.exp(log_tau)
        factors = [1 - tau * (math.exp(-a / tau) - math.exp(-b / tau)) / (b - a)
                   for a, b, _ in intervals]
        denominator = sum(v * v for v in factors)
        amplitude = sum(v * (p[2] - y0) for v, p in zip(factors, intervals)) / denominator
        error = sum((p[2] - y0 - amplitude * v) ** 2 for v, p in zip(factors, intervals))
        return error, amplitude, tau

    median_dt = statistics.median(b - a for a, b, _ in intervals)
    lower = math.log(max(.001, median_dt / 4))
    upper = math.log(horizon * 5)
    grid = [lower + (upper - lower) * i / 80 for i in range(81)]
    best = min(range(len(grid)), key=lambda i: fit(grid[i])[0])
    lo, hi = grid[max(0, best - 1)], grid[min(80, best + 1)]
    for _ in range(28):
        a, b = lo + (hi - lo) / 3, hi - (hi - lo) / 3
        if fit(a)[0] < fit(b)[0]:
            hi = b
        else:
            lo = a
    error, amplitude, tau = fit((lo + hi) / 2)
    delta_u = target_u - base_u
    gain = amplitude / delta_u
    if gain <= 0 or abs(amplitude) < 1e-6:
        raise ValueError('The response does not support a positive motor gain. Check motion and counts.')
    rmse = math.sqrt(error / len(intervals))
    fit_mean = _mean(p[2] for p in intervals)
    total_error = sum((p[2] - fit_mean) ** 2 for p in intervals)
    r_squared = 1 - error / total_error if total_error else None
    warnings = []
    if not complete:
        warnings.append('The capture has no normal completion marker; this is a partial-recording estimate.')
    if malformed:
        warnings.append('Malformed lines occurred inside this capture. Inspect the original log.')
    if tau < 3 * median_dt:
        warnings.append('The estimated time constant is close to the sampling interval; faster measurements are needed.')
    if horizon < 4 * tau:
        warnings.append('The fitting window is too short to show a clear final value (less than 4 tau).')
    if tau >= horizon * 4.5:
        warnings.append('The fit reached its search boundary; do not accept this time constant.')
    if rmse / abs(amplitude) > .15:
        warnings.append('Large residuals: this first-order model may not describe the measured startup adequately.')
    if r_squared is not None and r_squared < .75:
        warnings.append('Low fit R-squared. Encoder quantization and model mismatch can both contribute.')
    gaps = [b[0] - a[0] for a, b in zip(rows, rows[1:])]
    if max(gaps) > 3 * statistics.median(gaps):
        warnings.append('Missing or delayed samples were detected.')
    if active_seconds > horizon * 1.5:
        def interval_rpm(start, stop):
            points = [r for r in rows[step:end] if start <= r[0] / 1000 - t0 <= stop]
            if len(points) < 2:
                return None
            return (points[-1][2] - points[0][2]) * 60000 / (cpr * (points[-1][0] - points[0][0]))
        early = interval_rpm(max(horizon * .8, 3 * tau), horizon)
        later_windows = [interval_rpm(a, min(a + horizon, active_seconds))
                         for a in range(math.ceil(horizon), math.floor(active_seconds), max(1, math.ceil(horizon)))]
        if early is not None and any(v is not None and abs(v - early) > .1 * abs(amplitude) for v in later_windows):
            warnings.append('A later speed window differs from the startup plateau by over 10%; review supply/load drift.')
    model = [y0 + amplitude * (1 - math.exp(-max(0, r[0] / 1000 - t0) / tau))
             if step <= i < end else None for i, r in enumerate(rows)]
    return {'K': gain, 'K_units': 'RPM per PWM percentage point', 'tau': tau,
            'baseline_rpm': y0, 'final_rpm': y0 + amplitude, 'step_time': t0,
            'delta_pwm': delta_u, 'fit_seconds': horizon, 'active_seconds': active_seconds,
            'rmse_rpm': rmse, 'r_squared': r_squared, 'samples_used': len(intervals),
            'warnings': warnings, 'status': 'Review required' if warnings else 'Candidate model',
            'model_rpm': model,
            'note': 'An estimate, not a validated controller or a hardware safety certificate.'}


def inspect_json(payload):
    p = json.loads(payload)
    return json.dumps(speed_series(p['rows'], p['cpr'], p.get('window_ms', 200)), allow_nan=False)


def estimate_json(payload):
    p = json.loads(payload)
    return json.dumps(estimate(p['rows'], p['cpr'], p.get('fit_seconds', 5),
                               p.get('complete', False), p.get('malformed', 0)), allow_nan=False)


def parse_capture_json(text):
    return json.dumps(parse_capture(text), allow_nan=False)


def calibrate_json(payload):
    return json.dumps(calibrate(**json.loads(payload)), allow_nan=False)


def suggest_pi(gain_percent, tau, response_time=None):
    """Conservative first-order PI pole-cancellation starting point.

    G(s)=K/(tau*s+1), C(s)=Kp+Ki/s. With Ti=tau, lambda sets
    the ideal closed-loop time constant. Firmware uses duty bytes, so
    K_byte=K_percent*100/255. Saturation, friction and delay are not modelled.
    """
    gain = positive(gain_percent, 'Plant gain') * 100 / 255
    tau = positive(tau, 'Time constant')
    response = positive(response_time if response_time is not None else max(tau, .5), 'Response time')
    kp = tau / (gain * response)
    ki = 1 / (gain * response)
    if kp > 50 or ki > 100:
        raise ValueError('Suggested gains exceed the bench limits. Review the model and choose slower tuning.')
    return {'kp': kp, 'ki': ki, 'response_time': response,
            'gain_byte': gain, 'sample_seconds': .1,
            'note': 'First-order model starting point. Validate tracking on hardware; saturation, friction and delays are not included.'}


def suggest_pi_json(payload):
    p = json.loads(payload)
    return json.dumps(suggest_pi(p['K'], p['tau'], p.get('response_time')), allow_nan=False)

def summarize_sweep(rows, counts_per_rev, segments, complete=False):
    """Compare measured end-window means; never infer a manufacturer rating.

    Each mean is total counts / total elapsed time in valid intervals of the
    actual reported PWM segment. Agreement compares the last two 2 s windows,
    with tolerance max(5 RPM, 5% of the final mean). This is a screening rule,
    not proof of a perfectly stationary speed or an independent accuracy check.
    """
    cpr = positive(counts_per_rev, 'Counts per revolution')
    validate_rows(rows)
    if not isinstance(segments, list) or len(segments) > 8:
        raise ValueError('Expected at most eight motor-test segments.')
    results = []
    for segment in segments:
        if not isinstance(segment, dict):
            raise ValueError('Invalid motor-test segment.')
        duty = segment.get('duty')
        if not isinstance(duty, int) or isinstance(duty, bool) or not 1 <= duty <= 255:
            raise ValueError('Invalid tested PWM duty.')
        start, end = segment.get('start_ms'), segment.get('end_ms')
        expected = duty * 100 / 255
        if start is not None and (not isinstance(start, (int, float)) or not math.isfinite(start) or start < 0):
            raise ValueError('Invalid test segment start.')
        if end is not None and (start is None or not isinstance(end, (int, float)) or not math.isfinite(end) or end < start):
            raise ValueError('Invalid test segment end.')

        def window(a, b):
            if start is None or end is None:
                return None
            pairs = [(x, y) for x, y in zip(rows, rows[1:])
                     if x[0] >= max(start, a) and y[0] <= min(end, b)
                     and abs(x[1] - expected) < .02 and abs(y[1] - expected) < .02]
            if len(pairs) < 5:
                return None
            gaps = [y[0] - x[0] for x, y in pairs]
            span = sum(gaps)
            if span < 500:
                return None
            count = sum(y[2] - x[2] for x, y in pairs)
            return {'rpm': count * 60000 / (cpr * span), 'counts': count,
                    'span_ms': span, 'samples': len(pairs), 'max_gap_ms': max(gaps)}

        final = window(end - 2000, end) if end is not None else None
        previous = window(end - 4000, end - 2000) if end is not None else None
        done = bool(segment.get('duration_met') and segment.get('acknowledged') and
                    start is not None and end is not None and end - start >= 4000)
        tolerance = max(5.0, abs(final['rpm']) * .05) if final else None
        drift = final['rpm'] - previous['rpm'] if final and previous else None
        adequate = bool(final and previous and final['span_ms'] >= 1500 and previous['span_ms'] >= 1500
                        and final['max_gap_ms'] <= 100 and previous['max_gap_ms'] <= 100)
        agreement = bool(done and adequate and abs(drift) <= tolerance)
        if not done:
            label = 'Partial level'
        elif not adequate:
            label = 'Insufficient or delayed samples'
        elif agreement:
            label = 'Window agreement'
        else:
            label = 'Still changing / review'
        results.append({'pwm_byte': duty, 'pwm_percent': expected,
                        'start_ms': start, 'end_ms': end, 'completed': done,
                        'mean_rpm': final['rpm'] if final else None,
                        'previous_mean_rpm': previous['rpm'] if previous else None,
                        'drift_rpm': drift, 'tolerance_rpm': tolerance,
                        'window_agreement': agreement, 'status': label,
                        'window_span_ms': final['span_ms'] if final else 0,
                        'samples': final['samples'] if final else 0,
                        'motion_detected': bool(final and final['counts'] >= 2)})
    valid = [r for r in results if r['completed'] and r['mean_rpm'] is not None]
    moving = [r['pwm_byte'] for r in valid if r['motion_detected']]
    warnings = []
    if not complete:
        warnings.append('The planned test is incomplete; completed levels can still be reviewed individually.')
    if any(not r['window_agreement'] for r in results):
        warnings.append('Review levels without window agreement before treating their means as steady speeds.')
    warnings.append('Highest mean is only among tested levels under this supply/load; it is not a rated or absolute maximum RPM.')
    warnings.append('Lowest duty with detected motion is not a measured breakaway threshold; later levels start from an already moving motor.')
    return {'levels': results, 'highest_mean_rpm': max((r['mean_rpm'] for r in valid), default=None),
            'lowest_tested_duty_with_motion': min(moving, default=None),
            'completed_levels': len(valid), 'window_seconds': 2,
            'agreement_rule': 'Last two 2 s windows differ by at most max(5 RPM, 5% of final mean), with adequate samples.',
            'warnings': warnings}


def sweep_json(payload):
    p = json.loads(payload)
    return json.dumps(summarize_sweep(p['rows'], p['cpr'], p['segments'], p.get('complete', False)), allow_nan=False)

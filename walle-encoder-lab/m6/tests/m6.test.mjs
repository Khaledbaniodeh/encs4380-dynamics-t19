import test from 'node:test';
import assert from 'node:assert/strict';

import { advancePose, simulateMove } from '../moves.mjs';
import { rehearse } from '../acceptance.mjs';
import { evaluate, recordsCsv } from '../physical.mjs';

test('Forward motion and raw encoder signs', () => {
    const d = simulateMove('forward', 82, 82);

    assert.ok(d.rawL > 0 && d.rawR < 0);

    const p = advancePose(
        { x: 0, y: 0, heading: 0 },
        d.left,
        d.right,
        82
    );

    assert.ok(Math.abs(p.x - 180) < 0.1);
    assert.ok(Math.abs(p.y) < 0.1);
});

test('Left, right and turnaround geometry', () => {

    for (const [move, expected] of [
        ['left', 90],
        ['right', -90],
        ['around', -180]
    ]) {

        const d = simulateMove(move, 82, 82);

        const p = advancePose(
            { x: 0, y: 0, heading: 0 },
            d.left,
            d.right,
            82
        );

        assert.ok(
            Math.abs(
                p.heading * 180 / Math.PI - expected
            ) < 0.1
        );

        assert.ok(Math.hypot(p.x, p.y) < 0.1);
    }
});

test('Invalid motion inputs rejected', () => {

    assert.throws(() =>
        simulateMove('right', 0, 82)
    );

    assert.throws(() =>
        simulateMove('unknown', 82, 82)
    );

    assert.throws(() =>
        simulateMove('forward', 82, 82, -1)
    );
});

test('Eight turns detect track width mismatch', () => {

    assert.equal(
        rehearse('eight', 82, 82).meetsModelLimit,
        true
    );

    assert.equal(
        rehearse('eight', 82, 80).meetsModelLimit,
        false
    );
});

test('2x2 loop uses configured cell pitch', () => {

    const r = rehearse('loop', 82, 82, 182);

    assert.ok(
        Math.abs(r.rows[1].pose.x - 182) < 0.1
    );

    assert.ok(r.closure < 20);

    assert.equal(r.meetsModelLimit, true);

    assert.equal(
        rehearse('loop', 82, 75, 182).meetsModelLimit,
        false
    );
});

test('Dead-end simulation cannot verify wall clearance', () => {

    assert.equal(
        rehearse('dead', 82, 82).meetsModelLimit,
        null
    );
});

test('Ten-spin calibration geometry and validation', () => {

    const scaleLeft = 19.6422;
    const scaleRight = 19.5134;

    const travel = 10 * Math.PI * 82;

    const d = {
        spins: 10,
        scaleLeft,
        scaleRight,
        rawLeft: Math.round(travel * scaleLeft),
        rawRight: Math.round(travel * scaleRight)
    };

    assert.ok(
        Math.abs(
            evaluate('calibration', true, d).track - 82
        ) < 0.01
    );

    assert.throws(() =>
        evaluate('calibration', true, {
            ...d,
            spins: 9
        })
    );

    assert.throws(() =>
        evaluate('calibration', true, {
            ...d,
            rawRight: -d.rawRight
        })
    );
});

test('Physical acceptance boundaries', () => {

    assert.equal(
        evaluate('eight', true, {
            turns: 8,
            headingError: -5
        }).status,
        'Criterion met'
    );

    assert.equal(
        evaluate('eight', true, {
            turns: 8,
            headingError: 5.01
        }).status,
        'Criterion not met'
    );

    assert.equal(
        evaluate('loop', true, {
            dx: 12,
            dy: 16
        }).status,
        'Criterion met'
    );

    assert.equal(
        evaluate('loop', true, {
            dx: 20,
            dy: 1
        }).status,
        'Criterion not met'
    );
});

test('Incomplete and uncertain physical tests are not passes', () => {

    assert.equal(
        evaluate('eight', false, {}).status,
        'Incomplete'
    );

    assert.equal(
        evaluate('eight', true, {
            turns: 7,
            headingError: 0
        }).status,
        'Incomplete'
    );

    assert.equal(
        evaluate('dead', true, {
            contact: 'unknown',
            recenter: 'yes'
        }).status,
        'Needs review'
    );

    assert.equal(
        evaluate('dead', true, {
            contact: 'yes',
            recenter: 'yes'
        }).status,
        'Criterion not met'
    );
});

test('CSV exports raw readings and escapes evidence text', () => {

    const csv = recordsCsv([{
        test: 'loop',
        source: 'manual-physical',
        data: { dx: 12, dy: 16 },
        evidence: '=1+1',
        notes: 'A "quoted" note'
    }]);

    assert.ok(csv.includes('"dx","dy"'));
    assert.ok(csv.includes("\"'=1+1\""));
    assert.ok(csv.includes('"A ""quoted"" note"'));
});
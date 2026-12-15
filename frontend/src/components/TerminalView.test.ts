import { describe, expect, it } from 'vitest';
import { computeClampedTerminalRows } from './TerminalView';

describe('TerminalView bottom-line overflow clamping', () => {
  it('keeps row count unchanged when rendered screen fits cleanly inside container', () => {
    expect(computeClampedTerminalRows(600, 594, 30)).toBe(30);
    expect(computeClampedTerminalRows(600, 600.4, 30)).toBe(30);
  });

  it('clamps rows down when DPI/lineHeight rounding causes the last line to clip past the bottom', () => {
    // 30 rows rendered at 20.5px each = 615px inside a 600px container -> only 29 full rows fit
    expect(computeClampedTerminalRows(600, 615, 30)).toBe(29);
    // Large font zoom: 30 rows rendered at 30px each = 900px inside a 600px container -> 19 rows fit safely
    expect(computeClampedTerminalRows(600, 900, 30)).toBe(19);
  });

  it('never clamps below 2 rows or alters invalid/tiny dimensions', () => {
    expect(computeClampedTerminalRows(20, 200, 10)).toBe(2);
    expect(computeClampedTerminalRows(0, 500, 24)).toBe(24);
    expect(computeClampedTerminalRows(500, 0, 24)).toBe(24);
    expect(computeClampedTerminalRows(500, 600, 2)).toBe(2);
  });
});

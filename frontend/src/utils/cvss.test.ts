import { describe, it, expect } from 'vitest';
import { computeCvssV31, computeCvssV40, COMMON_CWE_PRESETS, COMMON_MITRE_TECHNIQUES } from './cvss';

describe('CVSS v3.1 & v4.0 Scorers (F-18, F-30)', () => {
  it('computes official CVSS v3.1 vectors accurately', () => {
    expect(computeCvssV31({ av: 'N', ac: 'L', pr: 'N', ui: 'N', s: 'U', c: 'H', i: 'H', a: 'H' })).toEqual({
      version: '3.1',
      score: 9.8,
      severity: 'critical',
      vector: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H',
    });
    expect(computeCvssV31({ av: 'L', ac: 'L', pr: 'L', ui: 'N', s: 'C', c: 'H', i: 'H', a: 'H' }).score).toBe(8.8);
    expect(computeCvssV31({ av: 'L', ac: 'L', pr: 'L', ui: 'N', s: 'U', c: 'H', i: 'H', a: 'H' })).toEqual({
      version: '3.1',
      score: 7.8,
      severity: 'high',
      vector: 'CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H',
    });
  });

  it('matches official FIRST.org CVSS v4.0 reference vectors', () => {
    expect(
      computeCvssV40({ av: 'N', ac: 'L', at: 'N', pr: 'N', ui: 'N', vc: 'H', vi: 'H', va: 'H', sc: 'N', si: 'N', sa: 'N' })
    ).toEqual({
      version: '4.0',
      score: 9.3,
      severity: 'critical',
      vector: 'CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N',
    });
    expect(
      computeCvssV40({ av: 'N', ac: 'L', at: 'N', pr: 'N', ui: 'N', vc: 'H', vi: 'H', va: 'H', sc: 'H', si: 'H', sa: 'H' }).score
    ).toBe(10.0);
    expect(
      computeCvssV40({ av: 'L', ac: 'L', at: 'N', pr: 'L', ui: 'N', vc: 'H', vi: 'H', va: 'H', sc: 'N', si: 'N', sa: 'N' }).score
    ).toBe(8.5);
    expect(
      computeCvssV40({ av: 'N', ac: 'L', at: 'N', pr: 'L', ui: 'P', vc: 'L', vi: 'L', va: 'N', sc: 'L', si: 'L', sa: 'N' }).score
    ).toBe(5.1);
    expect(
      computeCvssV40({ av: 'N', ac: 'L', at: 'N', pr: 'L', ui: 'N', vc: 'H', vi: 'N', va: 'N', sc: 'N', si: 'N', sa: 'N' }).score
    ).toBe(7.1);
    expect(
      computeCvssV40({ av: 'N', ac: 'L', at: 'N', pr: 'N', ui: 'N', vc: 'N', vi: 'N', va: 'N', sc: 'N', si: 'N', sa: 'N' }).score
    ).toBe(0.0);
  });

  it('exposes CWE and MITRE ATT&CK preset lists', () => {
    expect(COMMON_CWE_PRESETS.some((c) => c.startsWith('CWE-89'))).toBe(true);
    expect(COMMON_MITRE_TECHNIQUES.some((t) => t.startsWith('T1003.006'))).toBe(true);
  });
});

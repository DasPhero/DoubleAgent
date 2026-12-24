import { describe, it, expect } from 'vitest';
import { formatEvidenceBadge, isProseEvidence } from './evidenceFormat';

describe('evidenceFormat helpers (F-18, F-30)', () => {
  it('classifies prose vs code consistently', () => {
    expect(isProseEvidence({ type: 'text', contentFormat: 'prose' })).toBe(true);
    expect(isProseEvidence({ type: 'text', contentFormat: 'code' })).toBe(false);
    expect(isProseEvidence({ type: 'text' })).toBe(false);
    expect(isProseEvidence({ type: 'image' })).toBe(true);
    expect(isProseEvidence({ type: 'image', contentFormat: 'code' })).toBe(false);
  });

  it('formats crisp HUD badges without falling back to raw TEXT', () => {
    expect(formatEvidenceBadge({ type: 'text', contentFormat: 'code', codeLanguage: 'bash', content: 'uid=0' })).toBe('CODE · BASH');
    expect(
      formatEvidenceBadge({
        type: 'text',
        contentFormat: 'code',
        codeLanguage: 'bash',
        command: 'id',
        content: 'uid=0',
        imageDataBase64: 'abc',
      })
    ).toBe('CODE · BASH + IMG');
    expect(formatEvidenceBadge({ type: 'text', contentFormat: 'code', content: 'raw' })).toBe('CODE');
    expect(formatEvidenceBadge({ type: 'text', contentFormat: 'prose', content: 'Observed no MFA.' })).toBe('FREE TEXT');
    expect(formatEvidenceBadge({ type: 'table', content: '{}' })).toBe('TABLE');
    expect(formatEvidenceBadge({ type: 'image', content: '', imageDataBase64: 'abc' })).toBe('IMAGE');
    expect(formatEvidenceBadge({ type: 'file', content: '' })).toBe('FILE');
    expect(formatEvidenceBadge({ type: 'credential', content: '' })).toBe('CREDENTIAL');
  });
});

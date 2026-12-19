import { describe, expect, it } from 'vitest';
import { parseFlashOffset } from './CyberdeckFlashModal';

describe('F-50 parseFlashOffset', () => {
  it('accepts 4 KB aligned hex offsets', () => {
    expect(parseFlashOffset('0x10000')).toBe(0x10000);
    expect(parseFlashOffset('0x0')).toBe(0);
    expect(parseFlashOffset(' 8000 ')).toBe(0x8000);
    expect(parseFlashOffset('0X1000')).toBe(0x1000);
  });

  it('rejects typos instead of silently flashing to 0x0 (bootloader)', () => {
    expect(parseFlashOffset('x10000')).toBeNull();
    expect(parseFlashOffset('0x1000g')).toBeNull();
    expect(parseFlashOffset('')).toBeNull();
    expect(parseFlashOffset('0x10001')).toBeNull();
    expect(parseFlashOffset('0x1000000')).toBeNull();
    expect(parseFlashOffset('-0x1000')).toBeNull();
  });
});

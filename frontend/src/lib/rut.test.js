import { describe, expect, it } from 'vitest';
import { formatRutInput, normalizeRut } from './rut';

describe('normalizeRut', () => {
  it('accepts valid check digits with or without dots and normalizes K', () => {
    expect(normalizeRut('12.345.678-5')).toBe('12345678-5');
    expect(normalizeRut('7654321-6')).toBe('7654321-6');
    expect(normalizeRut(' 10000013-k ')).toBe('10000013-K');
  });

  it('rejects wrong check digits and malformed input', () => {
    for (const value of ['12345678-K', '12345678', 'abc', '', null]) {
      expect(normalizeRut(value)).toBeNull();
    }
  });
});

describe('formatRutInput', () => {
  it('keeps only digits and a final K, dotted with the dash before the check digit', () => {
    expect(formatRutInput('123456785')).toBe('12.345.678-5');
    expect(formatRutInput('abc12.345.678-5xyz')).toBe('12.345.678-5');
    expect(formatRutInput('7654321k')).toBe('7.654.321-K');
    expect(formatRutInput('1K2')).toBe('1-2');
    expect(formatRutInput('1')).toBe('1');
    expect(formatRutInput('')).toBe('');
  });

  it('stops at eight body digits plus the check digit', () => {
    expect(formatRutInput('1234567890123')).toBe('12.345.678-9');
  });
});

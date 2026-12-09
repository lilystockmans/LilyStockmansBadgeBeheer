// Tests client-side validators for names, phone numbers, badge codes, addresses, and datacenter address formatting.
import { describe, expect, it } from 'vitest';
import {
  formatDatacenterAddress,
  validateBadgeCode,
  validateCityOrCountry,
  validateHouseNumber,
  validatePersonName,
  validatePhone,
  validatePostalCode,
} from './validators';

describe('validators', () => {
  describe('validatePersonName', () => {
    it('allows empty or valid names including accents, hyphens, and apostrophes', () => {
      expect(validatePersonName('')).toBeNull();
      expect(validatePersonName('   ')).toBeNull();
      expect(validatePersonName('Jean-Luc')).toBeNull();
      expect(validatePersonName("O'Connor")).toBeNull();
      expect(validatePersonName('Renée Van Der Linden')).toBeNull();
    });

    it('rejects digits and invalid symbols', () => {
      expect(validatePersonName('Jan2', 'Voornaam')).toBe('Voornaam mag geen cijfers bevatten.');
      expect(validatePersonName('Jan@Peeters', 'Voornaam')).toBe(
        "Voornaam mag enkel letters, spaties, koppeltekens (-) en apostrofs (') bevatten.",
      );
      expect(validatePersonName('---')).toBe(
        "Naam mag enkel letters, spaties, koppeltekens (-) en apostrofs (') bevatten.",
      );
    });
  });

  describe('validatePhone', () => {
    it('allows empty or valid phone numbers with 6 to 15 digits', () => {
      expect(validatePhone('')).toBeNull();
      expect(validatePhone('  ')).toBeNull();
      expect(validatePhone('+32 475 11 22 33')).toBeNull();
      expect(validatePhone('(02) 555-0100')).toBeNull();
    });

    it('rejects letters, invalid characters, and out-of-range digit counts', () => {
      expect(validatePhone('+32 abc 11 22')).toBe('Telefoonnummer mag geen letters bevatten.');
      expect(validatePhone('+32 475 11/22')).toBe(
        'Gebruik enkel cijfers, spaties, koppeltekens (-), haakjes of een voorafgaande +.',
      );
      expect(validatePhone('12345')).toBe(
        'Telefoonnummer moet tussen 6 en 15 cijfers bevatten (bv. +32 475 11 22 33).',
      );
      expect(validatePhone('1234567890123456')).toBe(
        'Telefoonnummer moet tussen 6 en 15 cijfers bevatten (bv. +32 475 11 22 33).',
      );
    });
  });

  describe('validateBadgeCode', () => {
    it('accepts valid badge codes', () => {
      expect(validateBadgeCode('BADGE-CN-001')).toBeNull();
      expect(validateBadgeCode('  BADGE-ACME-1234  ')).toBeNull();
    });

    it('returns specific actionable errors for malformed badge codes', () => {
      expect(validateBadgeCode('')).toBe(
        'Badgecode is verplicht (formaat: BADGE-XX-001, bv. BADGE-CN-001).',
      );
      expect(validateBadgeCode('BADGE CN 001')).toBe(
        'Badgecode mag geen spaties bevatten. Gebruik het formaat BADGE-XX-001 (bv. BADGE-CN-001).',
      );
      expect(validateBadgeCode('badge-CN-001')).toBe(
        'Badgecode moet beginnen met hoofdletters "BADGE-" (bv. BADGE-CN-001).',
      );
      expect(validateBadgeCode('CN-001')).toBe(
        'Badgecode moet beginnen met "BADGE-" gevolgd door bedrijfscode en nummer (bv. BADGE-CN-001).',
      );
      expect(validateBadgeCode('BADGE-CN-001-EXTRA')).toBe(
        'Gebruik exact drie delen gescheiden door koppeltekens: BADGE-<BEDRIJF>-<NUMMER> (bv. BADGE-CN-001).',
      );
      expect(validateBadgeCode('BADGE-c1-001')).toBe(
        'Het tweede deel ("c1") moet uit 2 tot 4 hoofdletters bestaan als bedrijfscode (bv. CN of FS in BADGE-CN-001).',
      );
      expect(validateBadgeCode('BADGE-CN-12')).toBe(
        'Het laatste deel ("12") moet uit 3 of 4 cijfers bestaan (bv. 001 in BADGE-CN-001).',
      );
    });
  });

  describe('address validators and formatter', () => {
    it('validates house numbers', () => {
      expect(validateHouseNumber('')).toBeNull();
      expect(validateHouseNumber('12')).toBeNull();
      expect(validateHouseNumber('45A')).toBeNull();
      expect(validateHouseNumber('12/B-2')).toBeNull();
      expect(validateHouseNumber('A12')).toBe(
        'Huisnummer moet beginnen met een cijfer (bv. 12 of 45A).',
      );
    });

    it('validates postal codes', () => {
      expect(validatePostalCode('')).toBeNull();
      expect(validatePostalCode('2000')).toBeNull();
      expect(validatePostalCode('1012 AB')).toBeNull();
      expect(validatePostalCode('---')).toBe(
        'Postcode moet een geldige postcode zijn (bv. 2000 of 1012 AB).',
      );
      expect(validatePostalCode('1')).toBe(
        'Postcode moet een geldige postcode zijn (bv. 2000 of 1012 AB).',
      );
    });

    it('validates city and country without digits', () => {
      expect(validateCityOrCountry('Antwerpen', 'Stad')).toBeNull();
      expect(validateCityOrCountry('België', 'Land')).toBeNull();
      expect(validateCityOrCountry('Brussel 1000', 'Stad')).toBe('Stad mag geen cijfers bevatten.');
    });

    it('formats datacenter addresses consistently', () => {
      expect(
        formatDatacenterAddress({
          street: 'Havenlaan',
          house_number: '12',
          postal_code: '2000',
          city: 'Antwerpen',
          country: 'België',
        }),
      ).toBe('Havenlaan 12, 2000 Antwerpen, België');
    });
  });
});

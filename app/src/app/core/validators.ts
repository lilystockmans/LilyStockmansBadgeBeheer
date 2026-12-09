// Provides client-side form validators and datacenter address formatting helpers matching the backend rules.
import { Datacenter } from './models';

const PERSON_NAME_ALLOWED = /^[\p{L}\s'-]+$/u;
const HAS_LETTER = /\p{L}/u;
const PHONE_ALLOWED = /^\+?[\d\s\-()]+$/;
const HOUSE_NUMBER_PATTERN = /^\d+[A-Za-z0-9\s/-]{0,19}$/;
const POSTAL_CODE_PATTERN = /^(?=.*[A-Za-z0-9])[A-Za-z0-9\s-]{2,20}$/;

/**
 * Validates a person name (first name, last name, emergency contact name).
 * Returns `null` when empty so required validation can report empty fields separately.
 */
export function validatePersonName(value: string, fieldLabel = 'Naam'): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  if (/\d/.test(trimmed)) {
    return `${fieldLabel} mag geen cijfers bevatten.`;
  }

  if (!PERSON_NAME_ALLOWED.test(trimmed) || !HAS_LETTER.test(trimmed)) {
    return `${fieldLabel} mag enkel letters, spaties, koppeltekens (-) en apostrofs (') bevatten.`;
  }

  return null;
}

/**
 * Validates an optional phone number string when non-empty.
 */
export function validatePhone(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  if (HAS_LETTER.test(trimmed)) {
    return 'Telefoonnummer mag geen letters bevatten.';
  }

  if (!PHONE_ALLOWED.test(trimmed)) {
    return 'Gebruik enkel cijfers, spaties, koppeltekens (-), haakjes of een voorafgaande +.';
  }

  const digitCount = trimmed.replace(/\D/g, '').length;
  if (digitCount < 6 || digitCount > 15) {
    return 'Telefoonnummer moet tussen 6 en 15 cijfers bevatten (bv. +32 475 11 22 33).';
  }

  return null;
}

/**
 * Validates badge codes against the strict `BADGE-<2-4 UPPERCASE>-<3-4 DIGITS>` format
 * with actionable Dutch error messages.
 */
export function validateBadgeCode(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return 'Badgecode is verplicht (formaat: BADGE-XX-001, bv. BADGE-CN-001).';
  }

  if (/\s/.test(trimmed)) {
    return 'Badgecode mag geen spaties bevatten. Gebruik het formaat BADGE-XX-001 (bv. BADGE-CN-001).';
  }

  if (!trimmed.startsWith('BADGE-') && /^badge-/i.test(trimmed)) {
    return 'Badgecode moet beginnen met hoofdletters "BADGE-" (bv. BADGE-CN-001).';
  }

  if (!trimmed.startsWith('BADGE-')) {
    return 'Badgecode moet beginnen met "BADGE-" gevolgd door bedrijfscode en nummer (bv. BADGE-CN-001).';
  }

  const parts = trimmed.split('-');
  if (parts.length !== 3) {
    return 'Gebruik exact drie delen gescheiden door koppeltekens: BADGE-<BEDRIJF>-<NUMMER> (bv. BADGE-CN-001).';
  }

  if (!/^[A-Z]{2,4}$/.test(parts[1])) {
    return `Het tweede deel ("${parts[1]}") moet uit 2 tot 4 hoofdletters bestaan als bedrijfscode (bv. CN of FS in BADGE-CN-001).`;
  }

  if (!/^\d{3,4}$/.test(parts[2])) {
    return `Het laatste deel ("${parts[2]}") moet uit 3 of 4 cijfers bestaan (bv. 001 in BADGE-CN-001).`;
  }

  return null;
}

/**
 * Validates a datacenter house number (starts with digit, optional suffix like `45A`).
 */
export function validateHouseNumber(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  if (!HOUSE_NUMBER_PATTERN.test(trimmed)) {
    return 'Huisnummer moet beginnen met een cijfer (bv. 12 of 45A).';
  }

  return null;
}

/**
 * Validates a postal code (2-20 alphanumeric characters, spaces, or hyphens).
 */
export function validatePostalCode(value: string): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return null;
  }

  if (!POSTAL_CODE_PATTERN.test(trimmed)) {
    return 'Postcode moet een geldige postcode zijn (bv. 2000 of 1012 AB).';
  }

  return null;
}

/**
 * Validates a city or country name (no digits, only letters and separators).
 */
export function validateCityOrCountry(value: string, fieldLabel = 'Plaats'): string | null {
  return validatePersonName(value, fieldLabel);
}

/**
 * Formats structured datacenter address fields into a single display string.
 */
export function formatDatacenterAddress(
  dc: Pick<Datacenter, 'street' | 'house_number' | 'postal_code' | 'city' | 'country'>,
): string {
  return `${dc.street} ${dc.house_number}, ${dc.postal_code} ${dc.city}, ${dc.country}`;
}

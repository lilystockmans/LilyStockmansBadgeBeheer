// Provides reusable input validators for names, phone numbers, badge codes, and datacenter address fields.
import { HttpError } from './errorHandler.js';

const NAME_ALLOWED_REGEX = /^[\p{L}\s'-]+$/u;
const HAS_LETTER_REGEX = /\p{L}/u;
const HAS_DIGIT_REGEX = /\d/;
const PHONE_ALLOWED_REGEX = /^\+?[\d\s\-()]+$/;
const BADGE_CODE_REGEX = /^BADGE-[A-Z]{2,4}-\d{3,4}$/;
const HOUSE_NUMBER_REGEX = /^\d+[A-Za-z0-9\s/-]{0,19}$/;
const POSTAL_CODE_REGEX = /^[A-Za-z0-9\s-]{2,20}$/;

/**
 * Validate a person name (first_name, last_name, emergency_contact_name) or city/country.
 * Rejects digits and non-letter punctuation other than spaces, hyphens, and apostrophes.
 */
export function validatePersonName(
  value,
  label = 'Naam',
  { required = true, maxLength = 80 } = {}
) {
  if (value === null || value === undefined) {
    if (required) {
      throw new HttpError(400, `${label} is verplicht`);
    }
    return null;
  }

  if (typeof value !== 'string') {
    throw new HttpError(400, `${label} moet een tekst${required ? '' : ' of null'} zijn`);
  }

  const trimmed = value.trim();
  if (trimmed === '') {
    if (required) {
      throw new HttpError(400, `${label} is verplicht`);
    }
    return null;
  }

  if (trimmed.length > maxLength) {
    throw new HttpError(400, `${label} mag maximaal ${maxLength} tekens lang zijn`);
  }

  if (HAS_DIGIT_REGEX.test(trimmed)) {
    throw new HttpError(400, `${label} mag geen cijfers bevatten.`);
  }

  if (!NAME_ALLOWED_REGEX.test(trimmed) || !HAS_LETTER_REGEX.test(trimmed)) {
    throw new HttpError(
      400,
      `${label} mag enkel letters, spaties, koppeltekens (-) en apostrofs (') bevatten.`
    );
  }

  return trimmed;
}

/**
 * Validate an optional or required phone number.
 * Returns null when empty/null (if optional), or trimmed phone string when valid.
 */
export function validatePhone(value, { required = false, maxLength = 40 } = {}) {
  if (value === null || value === undefined) {
    if (required) {
      throw new HttpError(400, 'Telefoonnummer is verplicht');
    }
    return null;
  }

  if (typeof value !== 'string') {
    throw new HttpError(400, 'Telefoonnummer moet een tekst of null zijn');
  }

  const trimmed = value.trim();
  if (trimmed === '') {
    if (required) {
      throw new HttpError(400, 'Telefoonnummer is verplicht');
    }
    return null;
  }

  if (trimmed.length > maxLength) {
    throw new HttpError(400, `Telefoonnummer mag maximaal ${maxLength} tekens lang zijn`);
  }

  if (HAS_LETTER_REGEX.test(trimmed)) {
    throw new HttpError(400, 'Telefoonnummer mag geen letters bevatten.');
  }

  if (!PHONE_ALLOWED_REGEX.test(trimmed)) {
    throw new HttpError(
      400,
      'Gebruik enkel cijfers, spaties, koppeltekens (-), haakjes of een voorafgaande +.'
    );
  }

  const digitCount = trimmed.replace(/\D/g, '').length;
  if (digitCount < 6 || digitCount > 15) {
    throw new HttpError(
      400,
      'Telefoonnummer moet tussen 6 en 15 cijfers bevatten (bv. +32 475 11 22 33).'
    );
  }

  return trimmed;
}

/**
 * Validate badge_code against ^BADGE-[A-Z]{2,4}-\d{3,4}$ with specific actionable messages.
 */
export function validateBadgeCode(value) {
  if (typeof value !== 'string') {
    throw new HttpError(
      400,
      'Badgecode is verplicht (formaat: BADGE-XX-001, bv. BADGE-CN-001).'
    );
  }

  const trimmed = value.trim();
  if (trimmed === '') {
    throw new HttpError(
      400,
      'Badgecode is verplicht (formaat: BADGE-XX-001, bv. BADGE-CN-001).'
    );
  }

  // Check each segment step by step so the user receives a specific fix hint.
  if (/\s/.test(trimmed)) {
    throw new HttpError(
      400,
      'Badgecode mag geen spaties bevatten. Gebruik het formaat BADGE-XX-001 (bv. BADGE-CN-001).'
    );
  }

  if (trimmed.toLowerCase().startsWith('badge-') && !trimmed.startsWith('BADGE-')) {
    throw new HttpError(
      400,
      'Badgecode moet beginnen met hoofdletters "BADGE-" (bv. BADGE-CN-001).'
    );
  }

  if (!trimmed.startsWith('BADGE-')) {
    throw new HttpError(
      400,
      'Badgecode moet beginnen met "BADGE-" gevolgd door bedrijfscode en nummer (bv. BADGE-CN-001).'
    );
  }

  const parts = trimmed.split('-');
  if (parts.length !== 3) {
    throw new HttpError(
      400,
      'Gebruik exact drie delen gescheiden door koppeltekens: BADGE-<BEDRIJF>-<NUMMER> (bv. BADGE-CN-001).'
    );
  }

  if (!/^[A-Z]{2,4}$/.test(parts[1])) {
    throw new HttpError(
      400,
      `Het tweede deel ("${parts[1]}") moet uit 2 tot 4 hoofdletters bestaan als bedrijfscode (bv. CN of FS in BADGE-CN-001).`
    );
  }

  if (!/^\d{3,4}$/.test(parts[2])) {
    throw new HttpError(
      400,
      `Het laatste deel ("${parts[2]}") moet uit 3 of 4 cijfers bestaan (bv. 001 in BADGE-CN-001).`
    );
  }

  if (!BADGE_CODE_REGEX.test(trimmed)) {
    throw new HttpError(
      400,
      'Badgecode moet voldoen aan het formaat BADGE-XX-001 (bv. BADGE-CN-001).'
    );
  }

  return trimmed;
}

/**
 * Validate datacenter street subfield (required, max 120 chars).
 */
export function validateStreet(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'Straat is verplicht');
  }
  const trimmed = value.trim();
  if (trimmed.length > 120) {
    throw new HttpError(400, 'Straat mag maximaal 120 tekens lang zijn');
  }
  return trimmed;
}

/**
 * Validate datacenter house_number subfield (required, max 20 chars, starts with digit).
 */
export function validateHouseNumber(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'Huisnummer is verplicht');
  }
  const trimmed = value.trim();
  if (trimmed.length > 20) {
    throw new HttpError(400, 'Huisnummer mag maximaal 20 tekens lang zijn');
  }
  if (!HOUSE_NUMBER_REGEX.test(trimmed)) {
    throw new HttpError(400, 'Huisnummer moet beginnen met een cijfer (bv. 12 of 45A).');
  }
  return trimmed;
}

/**
 * Validate datacenter postal_code subfield (required, max 20 chars).
 */
export function validatePostalCode(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'Postcode is verplicht');
  }
  const trimmed = value.trim();
  if (trimmed.length > 20) {
    throw new HttpError(400, 'Postcode mag maximaal 20 tekens lang zijn');
  }
  if (!POSTAL_CODE_REGEX.test(trimmed)) {
    throw new HttpError(400, 'Postcode moet een geldige postcode zijn (bv. 2000 of 1012 AB).');
  }
  return trimmed;
}

/**
 * Validate datacenter city subfield (required, max 100 chars, no digits).
 */
export function validateCity(value) {
  return validatePersonName(value, 'Stad', { required: true, maxLength: 100 });
}

/**
 * Validate datacenter country subfield (required, max 80 chars, no digits).
 */
export function validateCountry(value) {
  return validatePersonName(value, 'Land', { required: true, maxLength: 80 });
}

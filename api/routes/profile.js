// Handles self-service profile viewing, personal contact updates, and password changes for logged-in users.
import { Router } from 'express';
import bcrypt from 'bcrypt';
import db from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { validatePersonName, validatePhone } from '../middleware/validators.js';
import { fetchUserProfile } from './auth.js';

const router = Router();
const BCRYPT_ROUNDS = 10;

// Fields that users must never modify themselves through /profile.
const FORBIDDEN_PROFILE_FIELDS = [
  'role_id',
  'role',
  'company_id',
  'status',
  'badge_code',
  'badge_type',
  'is_active',
  'password',
  'password_hash',
];

// GET /profile -> any logged-in user can view their own profile (+ badge info if badgeowner).
router.get('/profile', requireAuth, async (req, res) => {
  const profile = await fetchUserProfile(req.user.id);
  if (!profile) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden' });
  }
  res.json(profile);
});

// PATCH /profile -> allow updating personal contact fields only; never role, company, or badge status.
router.patch('/profile', requireAuth, async (req, res) => {
  const body = req.body ?? {};

  // Reject attempts to escalate privileges or mutate badge security properties via /profile.
  const attemptedForbidden = FORBIDDEN_PROFILE_FIELDS.filter((field) => field in body);
  if (attemptedForbidden.length > 0) {
    return res.status(403).json({
      error: `Je mag deze velden niet zelf wijzigen: ${attemptedForbidden.join(', ')}`,
    });
  }

  const updates = [];
  const params = [];

  if ('first_name' in body) {
    updates.push('first_name = ?');
    params.push(validatePersonName(body.first_name, 'Voornaam', { required: true, maxLength: 80 }));
  }

  if ('last_name' in body) {
    updates.push('last_name = ?');
    params.push(validatePersonName(body.last_name, 'Achternaam', { required: true, maxLength: 80 }));
  }

  if ('email' in body) {
    if (typeof body.email !== 'string' || !body.email.includes('@')) {
      return res.status(400).json({ error: 'email is geen geldig e-mailadres' });
    }
    const normalizedEmail = body.email.trim().toLowerCase();
    const [existing] = await db.query(
      'SELECT id FROM users WHERE email = ? AND id <> ?',
      [normalizedEmail, req.user.id]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik' });
    }
    updates.push('email = ?');
    params.push(normalizedEmail);
  }

  if ('phone' in body) {
    updates.push('phone = ?');
    params.push(validatePhone(body.phone, { required: false }));
  }

  // Emergency contact fields live on the badgeowners table and apply only to badgeowners.
  const badgeUpdates = [];
  const badgeParams = [];

  if ('emergency_contact_name' in body || 'emergency_contact_phone' in body) {
    if (req.user.role !== 'badgeowner') {
      return res.status(400).json({ error: 'Noodcontactgegevens gelden enkel voor badgehouders' });
    }

    if ('emergency_contact_name' in body) {
      badgeUpdates.push('emergency_contact_name = ?');
      badgeParams.push(
        validatePersonName(body.emergency_contact_name, 'Naam noodcontact', {
          required: false,
          maxLength: 120,
        })
      );
    }

    if ('emergency_contact_phone' in body) {
      badgeUpdates.push('emergency_contact_phone = ?');
      badgeParams.push(validatePhone(body.emergency_contact_phone, { required: false }));
    }
  }

  if (updates.length === 0 && badgeUpdates.length === 0) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  if (updates.length > 0) {
    params.push(req.user.id);
    await db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
  }

  if (badgeUpdates.length > 0) {
    badgeParams.push(req.user.id);
    await db.query(`UPDATE badgeowners SET ${badgeUpdates.join(', ')} WHERE user_id = ?`, badgeParams);
  }

  const updatedProfile = await fetchUserProfile(req.user.id);
  res.json(updatedProfile);
});

// PATCH /profile/password -> self-service password change for all authenticated roles.
router.patch('/profile/password', requireAuth, async (req, res) => {
  const { current_password, new_password, confirm_password } = req.body ?? {};

  if (typeof current_password !== 'string' || current_password === '') {
    return res.status(400).json({ error: 'Huidig wachtwoord is verplicht' });
  }
  if (typeof new_password !== 'string' || new_password.length < 8) {
    return res.status(400).json({ error: 'Nieuw wachtwoord moet minstens 8 tekens lang zijn' });
  }
  if (new_password === current_password) {
    return res.status(400).json({ error: 'Nieuw wachtwoord moet verschillen van het huidige wachtwoord' });
  }
  if (confirm_password !== undefined && confirm_password !== new_password) {
    return res.status(400).json({ error: 'Nieuwe wachtwoorden komen niet overeen' });
  }

  const [rows] = await db.query('SELECT id, password_hash FROM users WHERE id = ?', [req.user.id]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden' });
  }

  const passwordMatches = await bcrypt.compare(current_password, rows[0].password_hash);
  if (!passwordMatches) {
    // Return 400 (not 401) so the frontend does not treat a mistyped current password as an expired JWT.
    return res.status(400).json({ error: 'Huidig wachtwoord is onjuist' });
  }

  const newHash = await bcrypt.hash(new_password, BCRYPT_ROUNDS);
  await db.query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, req.user.id]);

  res.json({ message: 'Wachtwoord succesvol gewijzigd' });
});

export default router;

import { Router } from 'express';
import db from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { fetchUserProfile } from './auth.js';

const router = Router();

const FORBIDDEN_PROFILE_FIELDS = ['role_id', 'role', 'company_id', 'status', 'badge_code', 'badge_type', 'is_active'];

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
    if (typeof body.first_name !== 'string' || body.first_name.trim() === '') {
      return res.status(400).json({ error: 'first_name moet een niet-lege tekst zijn' });
    }
    updates.push('first_name = ?');
    params.push(body.first_name.trim());
  }

  if ('last_name' in body) {
    if (typeof body.last_name !== 'string' || body.last_name.trim() === '') {
      return res.status(400).json({ error: 'last_name moet een niet-lege tekst zijn' });
    }
    updates.push('last_name = ?');
    params.push(body.last_name.trim());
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
    if (body.phone !== null && typeof body.phone !== 'string') {
      return res.status(400).json({ error: 'phone moet een tekst of null zijn' });
    }
    updates.push('phone = ?');
    params.push(body.phone === null ? null : body.phone.trim() || null);
  }

  let hasEmergencyUpdate = false;
  let emergencyValue = null;
  if ('emergency_contact' in body) {
    if (req.user.role !== 'badgeowner') {
      return res.status(400).json({ error: 'emergency_contact geldt enkel voor badgehouders' });
    }
    if (body.emergency_contact !== null && typeof body.emergency_contact !== 'string') {
      return res.status(400).json({ error: 'emergency_contact moet een tekst of null zijn' });
    }
    hasEmergencyUpdate = true;
    emergencyValue = body.emergency_contact === null ? null : body.emergency_contact.trim() || null;
  }

  if (updates.length === 0 && !hasEmergencyUpdate) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  if (updates.length > 0) {
    params.push(req.user.id);
    await db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
  }

  if (hasEmergencyUpdate) {
    await db.query('UPDATE badgeowners SET emergency_contact = ? WHERE user_id = ?', [
      emergencyValue,
      req.user.id,
    ]);
  }

  const updatedProfile = await fetchUserProfile(req.user.id);
  res.json(updatedProfile);
});

export default router;

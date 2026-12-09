// Handles authentication endpoints (login, current user profile, and role/permission lookup).
import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import db from '../db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Shared helper so /auth/me and /profile return identical, up-to-date user + badge data.
export async function fetchUserProfile(userId) {
  const [userRows] = await db.query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.phone,
            r.name AS role, u.company_id, c.name AS company_name
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.id = ?`,
    [userId]
  );

  if (userRows.length === 0) {
    return null;
  }

  const user = userRows[0];

  // Attach badge details and assigned serverrooms when the user is a badgeowner.
  if (user.role === 'badgeowner') {
    const [badgeRows] = await db.query(
      `SELECT id, badge_code, badge_type, status, valid_from, valid_until,
              emergency_contact_name, emergency_contact_phone
       FROM badgeowners
       WHERE user_id = ?`,
      [user.id]
    );

    if (badgeRows.length > 0) {
      const badge = badgeRows[0];
      const [roomRows] = await db.query(
        `SELECT s.id, s.name, s.company_id, s.hall_id,
                h.name AS hall_name, d.id AS datacenter_id, d.name AS datacenter_name
         FROM badgeowner_access ba
         JOIN serverrooms s ON s.id = ba.serverroom_id
         JOIN halls h ON h.id = s.hall_id
         JOIN datacenters d ON d.id = h.datacenter_id
         WHERE ba.badgeowner_id = ?
         ORDER BY d.name, h.name, s.name`,
        [badge.id]
      );

      user.badge = {
        ...badge,
        serverroom_ids: roomRows.map((r) => r.id),
        serverrooms: roomRows,
      };
    } else {
      user.badge = null;
    }
  }

  return user;
}

// POST /auth/login -> authenticate user and return signed JWT + safe user profile.
router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body ?? {};

  if (typeof email !== 'string' || typeof password !== 'string' || email.trim() === '' || password === '') {
    return res.status(400).json({ error: 'E-mail en wachtwoord zijn verplicht' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [rows] = await db.query(
    `SELECT u.id, u.email, u.password_hash, u.first_name, u.last_name, u.phone,
            r.name AS role, u.company_id, c.name AS company_name, u.is_active
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.email = ?`,
    [normalizedEmail]
  );

  if (rows.length === 0 || !rows[0].is_active) {
    return res.status(401).json({ error: 'Ongeldige inloggegevens' });
  }

  const user = rows[0];
  const passwordMatches = await bcrypt.compare(password, user.password_hash);
  if (!passwordMatches) {
    return res.status(401).json({ error: 'Ongeldige inloggegevens' });
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '1h' }
  );

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      first_name: user.first_name,
      last_name: user.last_name,
      phone: user.phone,
      role: user.role,
      company_id: user.company_id,
      company_name: user.company_name,
    },
  });
});

// GET /auth/me -> return current authenticated user (+ badge info if badgeowner).
router.get('/auth/me', requireAuth, async (req, res) => {
  const profile = await fetchUserProfile(req.user.id);
  if (!profile) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden' });
  }
  res.json(profile);
});

// GET /roles -> return all roles with their normalized access levels.
router.get('/roles', requireAuth, async (req, res) => {
  const [roleRows] = await db.query('SELECT id, name FROM roles ORDER BY id');
  const [accessRows] = await db.query('SELECT id, code, description FROM access_levels ORDER BY id');
  const [mappingRows] = await db.query(
    `SELECT ra.role_id, al.id, al.code, al.description
     FROM role_access ra
     JOIN access_levels al ON al.id = ra.access_id
     ORDER BY ra.role_id, al.id`
  );

  // Group access_levels per role ID so each role object includes its full permission list.
  const accessByRole = new Map();
  for (const row of mappingRows) {
    if (!accessByRole.has(row.role_id)) {
      accessByRole.set(row.role_id, []);
    }
    accessByRole.get(row.role_id).push({
      id: row.id,
      code: row.code,
      description: row.description,
    });
  }

  const roles = roleRows.map((role) => ({
    ...role,
    access_levels: accessByRole.get(role.id) ?? [],
  }));

  res.json({ roles, access_levels: accessRows });
});

export default router;

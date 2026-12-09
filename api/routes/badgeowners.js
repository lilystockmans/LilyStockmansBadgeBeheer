import { Router } from 'express';
import bcrypt from 'bcrypt';
import db from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError, parsePositiveInt } from '../middleware/errorHandler.js';

const router = Router();
const BCRYPT_ROUNDS = 10;
const VALID_BADGE_TYPES = ['permanent', 'temporary'];
const VALID_BADGE_STATUSES = ['active', 'suspended', 'revoked', 'expired'];

function parseDateInput(value, fieldName) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new HttpError(400, `${fieldName} is geen geldige datum/tijd`);
  }
  return date;
}

function validateValidityWindow(badgeType, validFrom, validUntil) {
  if (badgeType === 'temporary') {
    if (!validFrom || !validUntil) {
      throw new HttpError(400, 'Voor een tijdelijke badge zijn valid_from en valid_until verplicht');
    }
    if (validUntil.getTime() <= validFrom.getTime()) {
      throw new HttpError(400, 'valid_until moet na valid_from liggen');
    }
  } else if (validFrom && validUntil && validUntil.getTime() <= validFrom.getTime()) {
    throw new HttpError(400, 'valid_until moet na valid_from liggen');
  }
}

async function attachServerrooms(badgeowners) {
  if (badgeowners.length === 0) {
    return [];
  }

  const ids = badgeowners.map((b) => b.id);
  const placeholders = ids.map(() => '?').join(', ');
  const [roomRows] = await db.query(
    `SELECT ba.badgeowner_id, s.id, s.name, s.company_id,
            s.hall_id, h.name AS hall_name,
            d.id AS datacenter_id, d.name AS datacenter_name
     FROM badgeowner_access ba
     JOIN serverrooms s ON s.id = ba.serverroom_id
     JOIN halls h ON h.id = s.hall_id
     JOIN datacenters d ON d.id = h.datacenter_id
     WHERE ba.badgeowner_id IN (${placeholders})
     ORDER BY d.name, h.name, s.name`,
    ids
  );

  const roomsByBadgeowner = new Map();
  for (const row of roomRows) {
    if (!roomsByBadgeowner.has(row.badgeowner_id)) {
      roomsByBadgeowner.set(row.badgeowner_id, []);
    }
    roomsByBadgeowner.get(row.badgeowner_id).push({
      id: row.id,
      name: row.name,
      company_id: row.company_id,
      hall_id: row.hall_id,
      hall_name: row.hall_name,
      datacenter_id: row.datacenter_id,
      datacenter_name: row.datacenter_name,
    });
  }

  return badgeowners.map((b) => {
    const rooms = roomsByBadgeowner.get(b.id) ?? [];
    return {
      ...b,
      serverroom_ids: rooms.map((r) => r.id),
      serverrooms: rooms,
    };
  });
}

async function fetchBadgeownerById(id) {
  const [rows] = await db.query(
    `SELECT bo.id, bo.user_id, u.email, u.first_name, u.last_name, u.phone,
            u.company_id, c.name AS company_name, u.is_active,
            bo.badge_code, bo.badge_type, bo.status, bo.valid_from, bo.valid_until,
            bo.emergency_contact, bo.created_by_user_id, bo.created_at, bo.updated_at
     FROM badgeowners bo
     JOIN users u ON u.id = bo.user_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE bo.id = ?`,
    [id]
  );

  if (rows.length === 0) {
    return null;
  }

  const [hydrated] = await attachServerrooms(rows);
  return hydrated;
}

async function validateServerroomIds(conn, rawIds, targetCompanyId, actorRole) {
  if (!Array.isArray(rawIds)) {
    throw new HttpError(400, 'serverroom_ids moet een array van serverruimte-IDs zijn');
  }

  const uniqueIds = [...new Set(rawIds.map((item) => parsePositiveInt(item, 'serverroom_id')))];
  if (uniqueIds.length === 0) {
    return [];
  }

  const placeholders = uniqueIds.map(() => '?').join(', ');
  const [roomRows] = await conn.query(
    `SELECT id, company_id FROM serverrooms WHERE id IN (${placeholders})`,
    uniqueIds
  );

  if (roomRows.length !== uniqueIds.length) {
    throw new HttpError(400, 'Een of meer opgegeven serverruimtes bestaan niet');
  }

  // Enforce strict tenant isolation: a client can only grant rooms of their own company.
  const wrongCompanyRoom = roomRows.find((r) => r.company_id !== targetCompanyId);
  if (wrongCompanyRoom) {
    if (actorRole === 'client') {
      throw new HttpError(403, 'Je mag enkel serverruimtes van je eigen bedrijf toekennen');
    }
    throw new HttpError(400, 'Alle toegewezen serverruimtes moeten tot het bedrijf van de badgehouder behoren');
  }

  return uniqueIds;
}

// GET /badgeowners -> list badgeowners with filters; clients only see their own company.
router.get(
  '/badgeowners',
  requireAuth,
  requireRole('superadmin', 'noc_admin', 'security', 'client'),
  async (req, res) => {
    const clauses = [];
    const params = [];

    if (req.user.role === 'client') {
      if (req.query.company_id !== undefined && req.query.company_id !== '') {
        const requestedCompanyId = parsePositiveInt(req.query.company_id, 'company_id');
        if (requestedCompanyId !== req.user.company_id) {
          return res.status(403).json({ error: 'Je mag enkel badgehouders van je eigen bedrijf bekijken' });
        }
      }
      clauses.push('u.company_id = ?');
      params.push(req.user.company_id);
    } else if (req.query.company_id !== undefined && req.query.company_id !== '') {
      clauses.push('u.company_id = ?');
      params.push(parsePositiveInt(req.query.company_id, 'company_id'));
    }

    if (req.query.status !== undefined && req.query.status !== '') {
      if (!VALID_BADGE_STATUSES.includes(req.query.status)) {
        return res.status(400).json({ error: 'Ongeldige status filter' });
      }
      clauses.push('bo.status = ?');
      params.push(req.query.status);
    }

    if (req.query.badge_type !== undefined && req.query.badge_type !== '') {
      if (!VALID_BADGE_TYPES.includes(req.query.badge_type)) {
        return res.status(400).json({ error: 'Ongeldige badge_type filter' });
      }
      clauses.push('bo.badge_type = ?');
      params.push(req.query.badge_type);
    }

    if (typeof req.query.search === 'string' && req.query.search.trim() !== '') {
      const term = `%${req.query.search.trim()}%`;
      clauses.push('(u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ? OR bo.badge_code LIKE ?)');
      params.push(term, term, term, term);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const [rows] = await db.query(
      `SELECT bo.id, bo.user_id, u.email, u.first_name, u.last_name, u.phone,
              u.company_id, c.name AS company_name, u.is_active,
              bo.badge_code, bo.badge_type, bo.status, bo.valid_from, bo.valid_until,
              bo.emergency_contact, bo.created_by_user_id, bo.created_at, bo.updated_at
       FROM badgeowners bo
       JOIN users u ON u.id = bo.user_id
       LEFT JOIN companies c ON c.id = u.company_id
       ${whereSql}
       ORDER BY bo.id DESC`,
      params
    );

    const hydrated = await attachServerrooms(rows);
    res.json(hydrated);
  }
);

// GET /badgeowners/:id -> view single badgeowner; clients scoped to own company.
router.get(
  '/badgeowners/:id',
  requireAuth,
  requireRole('superadmin', 'noc_admin', 'security', 'client'),
  async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'badgeowner id');
    const badgeowner = await fetchBadgeownerById(id);
    if (!badgeowner) {
      return res.status(404).json({ error: 'Badgehouder niet gevonden' });
    }

    if (req.user.role === 'client' && badgeowner.company_id !== req.user.company_id) {
      return res.status(403).json({ error: 'Je mag enkel badgehouders van je eigen bedrijf bekijken' });
    }

    res.json(badgeowner);
  }
);

// POST /badgeowners -> create user + badgeowner + serverroom assignments atomically.
router.post(
  '/badgeowners',
  requireAuth,
  requireRole('superadmin', 'noc_admin', 'client'),
  async (req, res) => {
    const {
      email,
      password,
      first_name,
      last_name,
      phone = null,
      company_id,
      badge_code,
      badge_type = 'permanent',
      status = 'active',
      valid_from,
      valid_until = null,
      emergency_contact = null,
      serverroom_ids = [],
    } = req.body ?? {};

    if (typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ error: 'email is verplicht en moet een geldig e-mailadres zijn' });
    }
    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'password moet minstens 8 tekens lang zijn' });
    }
    if (typeof first_name !== 'string' || first_name.trim() === '') {
      return res.status(400).json({ error: 'first_name is verplicht' });
    }
    if (typeof last_name !== 'string' || last_name.trim() === '') {
      return res.status(400).json({ error: 'last_name is verplicht' });
    }
    if (phone !== null && typeof phone !== 'string') {
      return res.status(400).json({ error: 'phone moet een tekst of null zijn' });
    }
    if (typeof badge_code !== 'string' || badge_code.trim() === '' || badge_code.trim().length > 64) {
      return res.status(400).json({ error: 'badge_code is verplicht (max 64 tekens)' });
    }
    if (!VALID_BADGE_TYPES.includes(badge_type)) {
      return res.status(400).json({ error: 'badge_type moet permanent of temporary zijn' });
    }
    if (!VALID_BADGE_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Ongeldige badgestatus' });
    }
    if (emergency_contact !== null && typeof emergency_contact !== 'string') {
      return res.status(400).json({ error: 'emergency_contact moet een tekst of null zijn' });
    }

    let resolvedCompanyId;
    if (req.user.role === 'client') {
      if (!req.user.company_id) {
        return res.status(403).json({ error: 'Client-account heeft geen gekoppeld bedrijf' });
      }
      if (company_id !== undefined && company_id !== null && Number(company_id) !== req.user.company_id) {
        return res.status(403).json({ error: 'Je mag enkel badgehouders aanmaken voor je eigen bedrijf' });
      }
      resolvedCompanyId = req.user.company_id;
    } else {
      resolvedCompanyId = parsePositiveInt(company_id, 'company_id');
    }

    const parsedValidFrom =
      valid_from !== undefined && valid_from !== null && valid_from !== ''
        ? parseDateInput(valid_from, 'valid_from')
        : badge_type === 'permanent'
          ? new Date()
          : null;
    const parsedValidUntil = parseDateInput(valid_until, 'valid_until');
    validateValidityWindow(badge_type, parsedValidFrom, parsedValidUntil);

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedBadgeCode = badge_code.trim();
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const conn = await db.getConnection();
    let createdBadgeownerId;
    try {
      await conn.beginTransaction();

      const [companyRows] = await conn.query('SELECT id FROM companies WHERE id = ?', [resolvedCompanyId]);
      if (companyRows.length === 0) {
        throw new HttpError(404, 'Bedrijf niet gevonden');
      }

      const [dupEmails] = await conn.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
      if (dupEmails.length > 0) {
        throw new HttpError(409, 'Dit e-mailadres is al in gebruik');
      }

      const [dupBadges] = await conn.query('SELECT id FROM badgeowners WHERE badge_code = ?', [
        normalizedBadgeCode,
      ]);
      if (dupBadges.length > 0) {
        throw new HttpError(409, 'Deze badgecode is al in gebruik');
      }

      const validatedRoomIds = await validateServerroomIds(
        conn,
        serverroom_ids,
        resolvedCompanyId,
        req.user.role
      );

      const [roleRows] = await conn.query("SELECT id FROM roles WHERE name = 'badgeowner'");
      const badgeownerRoleId = roleRows[0].id;

      const [userResult] = await conn.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, phone, role_id, company_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          normalizedEmail,
          passwordHash,
          first_name.trim(),
          last_name.trim(),
          phone === null ? null : phone.trim() || null,
          badgeownerRoleId,
          resolvedCompanyId,
        ]
      );

      const [boResult] = await conn.query(
        `INSERT INTO badgeowners (user_id, badge_code, badge_type, status, valid_from, valid_until, emergency_contact, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userResult.insertId,
          normalizedBadgeCode,
          badge_type,
          status,
          parsedValidFrom,
          parsedValidUntil,
          emergency_contact === null ? null : emergency_contact.trim() || null,
          req.user.id,
        ]
      );

      createdBadgeownerId = boResult.insertId;

      for (const roomId of validatedRoomIds) {
        await conn.query(
          'INSERT INTO badgeowner_access (badgeowner_id, serverroom_id, granted_by_user_id) VALUES (?, ?, ?)',
          [createdBadgeownerId, roomId, req.user.id]
        );
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const created = await fetchBadgeownerById(createdBadgeownerId);
    res.status(201).json(created);
  }
);

// PATCH /badgeowners/:id -> update badgeowner, user info, and room access atomically.
router.patch(
  '/badgeowners/:id',
  requireAuth,
  requireRole('superadmin', 'noc_admin', 'client'),
  async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'badgeowner id');
    const body = req.body ?? {};

    const existing = await fetchBadgeownerById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Badgehouder niet gevonden' });
    }

    if (req.user.role === 'client' && existing.company_id !== req.user.company_id) {
      return res.status(403).json({ error: 'Je mag enkel badgehouders van je eigen bedrijf bewerken' });
    }

    if (
      req.user.role === 'client' &&
      'company_id' in body &&
      Number(body.company_id) !== req.user.company_id
    ) {
      return res.status(403).json({ error: 'Je mag het bedrijf van een badgehouder niet wijzigen' });
    }

    const userUpdates = [];
    const userParams = [];
    const badgeUpdates = [];
    const badgeParams = [];

    let targetCompanyId = existing.company_id;
    if ('company_id' in body && req.user.role !== 'client') {
      targetCompanyId = parsePositiveInt(body.company_id, 'company_id');
      userUpdates.push('company_id = ?');
      userParams.push(targetCompanyId);
    }

    if ('email' in body) {
      if (typeof body.email !== 'string' || !body.email.includes('@')) {
        return res.status(400).json({ error: 'email is geen geldig e-mailadres' });
      }
      userUpdates.push('email = ?');
      userParams.push(body.email.trim().toLowerCase());
    }

    if ('password' in body && body.password !== undefined && body.password !== '') {
      if (typeof body.password !== 'string' || body.password.length < 8) {
        return res.status(400).json({ error: 'password moet minstens 8 tekens lang zijn' });
      }
      const hash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
      userUpdates.push('password_hash = ?');
      userParams.push(hash);
    }

    if ('first_name' in body) {
      if (typeof body.first_name !== 'string' || body.first_name.trim() === '') {
        return res.status(400).json({ error: 'first_name mag niet leeg zijn' });
      }
      userUpdates.push('first_name = ?');
      userParams.push(body.first_name.trim());
    }

    if ('last_name' in body) {
      if (typeof body.last_name !== 'string' || body.last_name.trim() === '') {
        return res.status(400).json({ error: 'last_name mag niet leeg zijn' });
      }
      userUpdates.push('last_name = ?');
      userParams.push(body.last_name.trim());
    }

    if ('phone' in body) {
      if (body.phone !== null && typeof body.phone !== 'string') {
        return res.status(400).json({ error: 'phone moet een tekst of null zijn' });
      }
      userUpdates.push('phone = ?');
      userParams.push(body.phone === null ? null : body.phone.trim() || null);
    }

    if ('is_active' in body) {
      userUpdates.push('is_active = ?');
      userParams.push(body.is_active ? 1 : 0);
    }

    if ('badge_code' in body) {
      if (typeof body.badge_code !== 'string' || body.badge_code.trim() === '' || body.badge_code.trim().length > 64) {
        return res.status(400).json({ error: 'badge_code is ongeldig (max 64 tekens)' });
      }
      badgeUpdates.push('badge_code = ?');
      badgeParams.push(body.badge_code.trim());
    }

    const nextBadgeType = 'badge_type' in body ? body.badge_type : existing.badge_type;
    if ('badge_type' in body) {
      if (!VALID_BADGE_TYPES.includes(body.badge_type)) {
        return res.status(400).json({ error: 'badge_type moet permanent of temporary zijn' });
      }
      badgeUpdates.push('badge_type = ?');
      badgeParams.push(body.badge_type);
    }

    if ('status' in body) {
      if (!VALID_BADGE_STATUSES.includes(body.status)) {
        return res.status(400).json({ error: 'Ongeldige badgestatus' });
      }
      badgeUpdates.push('status = ?');
      badgeParams.push(body.status);
    }

    const nextValidFrom = 'valid_from' in body
      ? parseDateInput(body.valid_from, 'valid_from')
      : existing.valid_from
        ? new Date(existing.valid_from)
        : null;
    if ('valid_from' in body) {
      if (!nextValidFrom) {
        return res.status(400).json({ error: 'valid_from mag niet leeg zijn' });
      }
      badgeUpdates.push('valid_from = ?');
      badgeParams.push(nextValidFrom);
    }

    const nextValidUntil = 'valid_until' in body
      ? parseDateInput(body.valid_until, 'valid_until')
      : existing.valid_until
        ? new Date(existing.valid_until)
        : null;
    if ('valid_until' in body) {
      badgeUpdates.push('valid_until = ?');
      badgeParams.push(nextValidUntil);
    }

    validateValidityWindow(nextBadgeType, nextValidFrom, nextValidUntil);

    if ('emergency_contact' in body) {
      if (body.emergency_contact !== null && typeof body.emergency_contact !== 'string') {
        return res.status(400).json({ error: 'emergency_contact moet een tekst of null zijn' });
      }
      badgeUpdates.push('emergency_contact = ?');
      badgeParams.push(body.emergency_contact === null ? null : body.emergency_contact.trim() || null);
    }

    const hasRoomsUpdate = 'serverroom_ids' in body;
    if (userUpdates.length === 0 && badgeUpdates.length === 0 && !hasRoomsUpdate) {
      return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
    }

    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();

      if (targetCompanyId !== existing.company_id) {
        const [companyRows] = await conn.query('SELECT id FROM companies WHERE id = ?', [targetCompanyId]);
        if (companyRows.length === 0) {
          throw new HttpError(404, 'Bedrijf niet gevonden');
        }
      }

      if ('email' in body) {
        const normalizedEmail = body.email.trim().toLowerCase();
        const [dupEmails] = await conn.query('SELECT id FROM users WHERE email = ? AND id <> ?', [
          normalizedEmail,
          existing.user_id,
        ]);
        if (dupEmails.length > 0) {
          throw new HttpError(409, 'Dit e-mailadres is al in gebruik');
        }
      }

      if ('badge_code' in body) {
        const [dupBadges] = await conn.query('SELECT id FROM badgeowners WHERE badge_code = ? AND id <> ?', [
          body.badge_code.trim(),
          id,
        ]);
        if (dupBadges.length > 0) {
          throw new HttpError(409, 'Deze badgecode is al in gebruik');
        }
      }

      if (userUpdates.length > 0) {
        userParams.push(existing.user_id);
        await conn.query(`UPDATE users SET ${userUpdates.join(', ')} WHERE id = ?`, userParams);
      }

      if (badgeUpdates.length > 0) {
        badgeParams.push(id);
        await conn.query(`UPDATE badgeowners SET ${badgeUpdates.join(', ')} WHERE id = ?`, badgeParams);
      }

      if (hasRoomsUpdate) {
        const validatedRoomIds = await validateServerroomIds(
          conn,
          body.serverroom_ids,
          targetCompanyId,
          req.user.role
        );
        await conn.query('DELETE FROM badgeowner_access WHERE badgeowner_id = ?', [id]);
        for (const roomId of validatedRoomIds) {
          await conn.query(
            'INSERT INTO badgeowner_access (badgeowner_id, serverroom_id, granted_by_user_id) VALUES (?, ?, ?)',
            [id, roomId, req.user.id]
          );
        }
      } else if (targetCompanyId !== existing.company_id) {
        // Clear old tenant's room permissions if the badgeowner was moved to a different company.
        await conn.query('DELETE FROM badgeowner_access WHERE badgeowner_id = ?', [id]);
      }

      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }

    const updated = await fetchBadgeownerById(id);
    res.json(updated);
  }
);

// DELETE /badgeowners/:id -> remove user account (cascades to badgeowner & access permissions).
router.delete(
  '/badgeowners/:id',
  requireAuth,
  requireRole('superadmin', 'noc_admin', 'client'),
  async (req, res) => {
    const id = parsePositiveInt(req.params.id, 'badgeowner id');
    const existing = await fetchBadgeownerById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Badgehouder niet gevonden' });
    }

    if (req.user.role === 'client' && existing.company_id !== req.user.company_id) {
      return res.status(403).json({ error: 'Je mag enkel badgehouders van je eigen bedrijf verwijderen' });
    }

    await db.query('DELETE FROM users WHERE id = ?', [existing.user_id]);
    res.status(204).end();
  }
);

export default router;

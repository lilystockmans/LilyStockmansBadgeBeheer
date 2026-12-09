import { Router } from 'express';
import bcrypt from 'bcrypt';
import db from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError, parsePositiveInt } from '../middleware/errorHandler.js';

const router = Router();
const BCRYPT_ROUNDS = 10;

async function fetchSafeUserById(id) {
  const [rows] = await db.query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.phone,
            u.role_id, r.name AS role, u.company_id, c.name AS company_name,
            u.is_active, u.created_at, u.updated_at
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.id = ?`,
    [id]
  );
  return rows[0] ?? null;
}

async function resolveRole(roleName, roleId) {
  if (roleName !== undefined) {
    if (typeof roleName !== 'string' || roleName.trim() === '') {
      throw new HttpError(400, 'role moet een geldige rolnaam zijn');
    }
    const [rows] = await db.query('SELECT id, name FROM roles WHERE name = ?', [roleName.trim()]);
    if (rows.length === 0) {
      throw new HttpError(400, `Onbekende rol: ${roleName}`);
    }
    return rows[0];
  }

  if (roleId !== undefined) {
    const parsedId = parsePositiveInt(roleId, 'role_id');
    const [rows] = await db.query('SELECT id, name FROM roles WHERE id = ?', [parsedId]);
    if (rows.length === 0) {
      throw new HttpError(400, 'Onbekende role_id');
    }
    return rows[0];
  }

  return null;
}

async function assertCompanyExists(companyId) {
  const [rows] = await db.query('SELECT id FROM companies WHERE id = ?', [companyId]);
  if (rows.length === 0) {
    throw new HttpError(404, 'Bedrijf niet gevonden');
  }
}

// GET /users -> superadmin sees all users; noc_admin sees client users only.
router.get('/users', requireAuth, requireRole('superadmin', 'noc_admin'), async (req, res) => {
  const clauses = [];
  const params = [];

  if (req.user.role === 'noc_admin') {
    clauses.push("r.name = 'client'");
  } else if (req.query.role !== undefined && req.query.role !== '') {
    clauses.push('r.name = ?');
    params.push(String(req.query.role));
  }

  if (req.query.company_id !== undefined && req.query.company_id !== '') {
    clauses.push('u.company_id = ?');
    params.push(parsePositiveInt(req.query.company_id, 'company_id'));
  }

  if (typeof req.query.search === 'string' && req.query.search.trim() !== '') {
    const term = `%${req.query.search.trim()}%`;
    clauses.push('(u.email LIKE ? OR u.first_name LIKE ? OR u.last_name LIKE ?)');
    params.push(term, term, term);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows] = await db.query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.phone,
            u.role_id, r.name AS role, u.company_id, c.name AS company_name,
            u.is_active, u.created_at, u.updated_at
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN companies c ON c.id = u.company_id
     ${whereSql}
     ORDER BY u.id DESC`,
    params
  );

  res.json(rows);
});

// POST /users -> superadmin creates any user; noc_admin creates client users only.
router.post('/users', requireAuth, requireRole('superadmin', 'noc_admin'), async (req, res) => {
  const {
    email,
    password,
    first_name,
    last_name,
    phone = null,
    role,
    role_id,
    company_id = null,
    is_active = 1,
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

  const targetRole = await resolveRole(role, role_id);
  if (!targetRole) {
    return res.status(400).json({ error: 'role of role_id is verplicht' });
  }

  // NOC admins are restricted to managing client accounts only.
  if (req.user.role === 'noc_admin' && targetRole.name !== 'client') {
    return res.status(403).json({ error: 'NOC admin mag enkel client-gebruikers aanmaken' });
  }

  let resolvedCompanyId = null;
  if (targetRole.name === 'client' || targetRole.name === 'badgeowner') {
    resolvedCompanyId = parsePositiveInt(company_id, 'company_id');
    await assertCompanyExists(resolvedCompanyId);
  } else if (company_id !== null && company_id !== undefined && company_id !== '') {
    resolvedCompanyId = parsePositiveInt(company_id, 'company_id');
    await assertCompanyExists(resolvedCompanyId);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [normalizedEmail]);
  if (existing.length > 0) {
    return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik' });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const [result] = await db.query(
    `INSERT INTO users (email, password_hash, first_name, last_name, phone, role_id, company_id, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      normalizedEmail,
      passwordHash,
      first_name.trim(),
      last_name.trim(),
      phone === null ? null : phone.trim() || null,
      targetRole.id,
      resolvedCompanyId,
      is_active ? 1 : 0,
    ]
  );

  const created = await fetchSafeUserById(result.insertId);
  res.status(201).json(created);
});

// PATCH /users/:id -> superadmin edits any user; noc_admin edits client users only.
router.patch('/users/:id', requireAuth, requireRole('superadmin', 'noc_admin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'user id');
  const body = req.body ?? {};

  const existing = await fetchSafeUserById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden' });
  }

  if (req.user.role === 'noc_admin' && existing.role !== 'client') {
    return res.status(403).json({ error: 'NOC admin mag enkel client-gebruikers bewerken' });
  }

  const updates = [];
  const params = [];

  if ('email' in body) {
    if (typeof body.email !== 'string' || !body.email.includes('@')) {
      return res.status(400).json({ error: 'email is geen geldig e-mailadres' });
    }
    const normalizedEmail = body.email.trim().toLowerCase();
    const [dups] = await db.query('SELECT id FROM users WHERE email = ? AND id <> ?', [
      normalizedEmail,
      id,
    ]);
    if (dups.length > 0) {
      return res.status(409).json({ error: 'Dit e-mailadres is al in gebruik' });
    }
    updates.push('email = ?');
    params.push(normalizedEmail);
  }

  if ('password' in body && body.password !== undefined && body.password !== '') {
    if (typeof body.password !== 'string' || body.password.length < 8) {
      return res.status(400).json({ error: 'password moet minstens 8 tekens lang zijn' });
    }
    const hash = await bcrypt.hash(body.password, BCRYPT_ROUNDS);
    updates.push('password_hash = ?');
    params.push(hash);
  }

  if ('first_name' in body) {
    if (typeof body.first_name !== 'string' || body.first_name.trim() === '') {
      return res.status(400).json({ error: 'first_name mag niet leeg zijn' });
    }
    updates.push('first_name = ?');
    params.push(body.first_name.trim());
  }

  if ('last_name' in body) {
    if (typeof body.last_name !== 'string' || body.last_name.trim() === '') {
      return res.status(400).json({ error: 'last_name mag niet leeg zijn' });
    }
    updates.push('last_name = ?');
    params.push(body.last_name.trim());
  }

  if ('phone' in body) {
    if (body.phone !== null && typeof body.phone !== 'string') {
      return res.status(400).json({ error: 'phone moet een tekst of null zijn' });
    }
    updates.push('phone = ?');
    params.push(body.phone === null ? null : body.phone.trim() || null);
  }

  let effectiveRoleName = existing.role;
  if ('role' in body || 'role_id' in body) {
    const newRole = await resolveRole(body.role, body.role_id);
    if (req.user.role === 'noc_admin' && newRole.name !== 'client') {
      return res.status(403).json({ error: 'NOC admin mag de rol niet wijzigen naar een niet-client rol' });
    }
    effectiveRoleName = newRole.name;
    updates.push('role_id = ?');
    params.push(newRole.id);
  }

  if ('company_id' in body) {
    if (body.company_id === null || body.company_id === '') {
      if (effectiveRoleName === 'client' || effectiveRoleName === 'badgeowner') {
        return res.status(400).json({ error: 'company_id is verplicht voor client en badgeowner' });
      }
      updates.push('company_id = ?');
      params.push(null);
    } else {
      const companyId = parsePositiveInt(body.company_id, 'company_id');
      await assertCompanyExists(companyId);
      updates.push('company_id = ?');
      params.push(companyId);
    }
  }

  if ('is_active' in body) {
    updates.push('is_active = ?');
    params.push(body.is_active ? 1 : 0);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  params.push(id);
  await db.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

  const updated = await fetchSafeUserById(id);
  res.json(updated);
});

// DELETE /users/:id -> superadmin deletes any user (except self); noc_admin deletes client users only.
router.delete('/users/:id', requireAuth, requireRole('superadmin', 'noc_admin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'user id');

  if (id === req.user.id) {
    return res.status(400).json({ error: 'Je kan je eigen account niet verwijderen' });
  }

  const existing = await fetchSafeUserById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Gebruiker niet gevonden' });
  }

  if (req.user.role === 'noc_admin' && existing.role !== 'client') {
    return res.status(403).json({ error: 'NOC admin mag enkel client-gebruikers verwijderen' });
  }

  await db.query('DELETE FROM users WHERE id = ?', [id]);
  res.status(204).end();
});

export default router;

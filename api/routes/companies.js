// Exposes CRUD endpoints for client companies with role-scoped read access and superadmin-only mutations.
import { Router } from 'express';
import db from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parsePositiveInt } from '../middleware/errorHandler.js';

const router = Router();

// GET /companies -> superadmin/noc_admin/security see all; client/badgeowner see only own company.
router.get('/companies', requireAuth, async (req, res) => {
  if (req.user.role === 'client' || req.user.role === 'badgeowner') {
    if (!req.user.company_id) {
      return res.json([]);
    }
    const [rows] = await db.query(
      'SELECT id, name, contact_email, created_at FROM companies WHERE id = ? ORDER BY name',
      [req.user.company_id]
    );
    return res.json(rows);
  }

  const [rows] = await db.query(
    'SELECT id, name, contact_email, created_at FROM companies ORDER BY name'
  );
  res.json(rows);
});

// POST /companies -> superadmin only.
router.post('/companies', requireAuth, requireRole('superadmin'), async (req, res) => {
  const { name, contact_email = null } = req.body ?? {};

  if (typeof name !== 'string' || name.trim() === '' || name.trim().length > 120) {
    return res.status(400).json({ error: 'name is verplicht (max 120 tekens)' });
  }

  if (contact_email !== null && (typeof contact_email !== 'string' || (contact_email.trim() !== '' && !contact_email.includes('@')))) {
    return res.status(400).json({ error: 'contact_email is geen geldig e-mailadres' });
  }

  const normalizedName = name.trim();
  const normalizedEmail = contact_email === null ? null : contact_email.trim().toLowerCase() || null;

  const [result] = await db.query(
    'INSERT INTO companies (name, contact_email) VALUES (?, ?)',
    [normalizedName, normalizedEmail]
  );

  const [rows] = await db.query(
    'SELECT id, name, contact_email, created_at FROM companies WHERE id = ?',
    [result.insertId]
  );
  res.status(201).json(rows[0]);
});

// PATCH /companies/:id -> superadmin only.
router.patch('/companies/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'company id');
  const body = req.body ?? {};

  const [existing] = await db.query('SELECT id FROM companies WHERE id = ?', [id]);
  if (existing.length === 0) {
    return res.status(404).json({ error: 'Bedrijf niet gevonden' });
  }

  const updates = [];
  const params = [];

  if ('name' in body) {
    if (typeof body.name !== 'string' || body.name.trim() === '' || body.name.trim().length > 120) {
      return res.status(400).json({ error: 'name moet een geldige tekst zijn (max 120 tekens)' });
    }
    updates.push('name = ?');
    params.push(body.name.trim());
  }

  if ('contact_email' in body) {
    if (
      body.contact_email !== null &&
      (typeof body.contact_email !== 'string' || (body.contact_email.trim() !== '' && !body.contact_email.includes('@')))
    ) {
      return res.status(400).json({ error: 'contact_email is geen geldig e-mailadres' });
    }
    updates.push('contact_email = ?');
    params.push(body.contact_email === null ? null : body.contact_email.trim().toLowerCase() || null);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  params.push(id);
  await db.query(`UPDATE companies SET ${updates.join(', ')} WHERE id = ?`, params);

  const [rows] = await db.query(
    'SELECT id, name, contact_email, created_at FROM companies WHERE id = ?',
    [id]
  );
  res.json(rows[0]);
});

// DELETE /companies/:id -> superadmin only.
router.delete('/companies/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'company id');
  const [result] = await db.query('DELETE FROM companies WHERE id = ?', [id]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Bedrijf niet gevonden' });
  }
  res.status(204).end();
});

export default router;

// Provides CRUD endpoints for the datacenter infrastructure hierarchy (datacenters, halls, and serverrooms).
import { Router } from 'express';
import db from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parsePositiveInt } from '../middleware/errorHandler.js';
import {
  validateCity,
  validateCountry,
  validateHouseNumber,
  validatePostalCode,
  validateStreet,
} from '../middleware/validators.js';

const router = Router();

const DATACENTER_SELECT =
  'SELECT id, name, street, house_number, postal_code, city, country FROM datacenters';

// ---------- Datacenters ----------

router.get('/datacenters', requireAuth, async (req, res) => {
  const [rows] = await db.query(`${DATACENTER_SELECT} ORDER BY name`);
  res.json(rows);
});

router.post('/datacenters', requireAuth, requireRole('superadmin'), async (req, res) => {
  const { name, street, house_number, postal_code, city, country } = req.body ?? {};

  if (typeof name !== 'string' || name.trim() === '' || name.trim().length > 120) {
    return res.status(400).json({ error: 'name is verplicht (max 120 tekens)' });
  }

  const validStreet = validateStreet(street);
  const validHouseNumber = validateHouseNumber(house_number);
  const validPostalCode = validatePostalCode(postal_code);
  const validCity = validateCity(city);
  const validCountry = validateCountry(country);

  const [result] = await db.query(
    `INSERT INTO datacenters (name, street, house_number, postal_code, city, country)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [name.trim(), validStreet, validHouseNumber, validPostalCode, validCity, validCountry]
  );

  const [rows] = await db.query(`${DATACENTER_SELECT} WHERE id = ?`, [result.insertId]);
  res.status(201).json(rows[0]);
});

router.patch('/datacenters/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'datacenter id');
  const body = req.body ?? {};

  const [existing] = await db.query('SELECT id FROM datacenters WHERE id = ?', [id]);
  if (existing.length === 0) {
    return res.status(404).json({ error: 'Datacenter niet gevonden' });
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

  if ('street' in body) {
    updates.push('street = ?');
    params.push(validateStreet(body.street));
  }

  if ('house_number' in body) {
    updates.push('house_number = ?');
    params.push(validateHouseNumber(body.house_number));
  }

  if ('postal_code' in body) {
    updates.push('postal_code = ?');
    params.push(validatePostalCode(body.postal_code));
  }

  if ('city' in body) {
    updates.push('city = ?');
    params.push(validateCity(body.city));
  }

  if ('country' in body) {
    updates.push('country = ?');
    params.push(validateCountry(body.country));
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  params.push(id);
  await db.query(`UPDATE datacenters SET ${updates.join(', ')} WHERE id = ?`, params);

  const [rows] = await db.query(`${DATACENTER_SELECT} WHERE id = ?`, [id]);
  res.json(rows[0]);
});

router.delete('/datacenters/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'datacenter id');
  const [result] = await db.query('DELETE FROM datacenters WHERE id = ?', [id]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Datacenter niet gevonden' });
  }
  res.status(204).end();
});

// ---------- Halls ----------

async function fetchHallById(id) {
  const [rows] = await db.query(
    `SELECT h.id, h.name, h.datacenter_id, d.name AS datacenter_name
     FROM halls h
     JOIN datacenters d ON d.id = h.datacenter_id
     WHERE h.id = ?`,
    [id]
  );
  return rows[0] ?? null;
}

router.get('/halls', requireAuth, async (req, res) => {
  const clauses = [];
  const params = [];

  if (req.query.datacenter_id !== undefined) {
    clauses.push('h.datacenter_id = ?');
    params.push(parsePositiveInt(req.query.datacenter_id, 'datacenter_id'));
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows] = await db.query(
    `SELECT h.id, h.name, h.datacenter_id, d.name AS datacenter_name
     FROM halls h
     JOIN datacenters d ON d.id = h.datacenter_id
     ${whereSql}
     ORDER BY d.name, h.name`,
    params
  );
  res.json(rows);
});

router.post('/halls', requireAuth, requireRole('superadmin'), async (req, res) => {
  const { name, datacenter_id } = req.body ?? {};

  if (typeof name !== 'string' || name.trim() === '' || name.trim().length > 120) {
    return res.status(400).json({ error: 'name is verplicht (max 120 tekens)' });
  }
  const datacenterId = parsePositiveInt(datacenter_id, 'datacenter_id');

  const [dcRows] = await db.query('SELECT id FROM datacenters WHERE id = ?', [datacenterId]);
  if (dcRows.length === 0) {
    return res.status(404).json({ error: 'Datacenter niet gevonden' });
  }

  const [result] = await db.query(
    'INSERT INTO halls (name, datacenter_id) VALUES (?, ?)',
    [name.trim(), datacenterId]
  );
  const hall = await fetchHallById(result.insertId);
  res.status(201).json(hall);
});

router.patch('/halls/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'hall id');
  const body = req.body ?? {};

  const existing = await fetchHallById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Zaal niet gevonden' });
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

  if ('datacenter_id' in body) {
    const datacenterId = parsePositiveInt(body.datacenter_id, 'datacenter_id');
    const [dcRows] = await db.query('SELECT id FROM datacenters WHERE id = ?', [datacenterId]);
    if (dcRows.length === 0) {
      return res.status(404).json({ error: 'Datacenter niet gevonden' });
    }
    updates.push('datacenter_id = ?');
    params.push(datacenterId);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  params.push(id);
  await db.query(`UPDATE halls SET ${updates.join(', ')} WHERE id = ?`, params);

  const updated = await fetchHallById(id);
  res.json(updated);
});

router.delete('/halls/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'hall id');
  const [result] = await db.query('DELETE FROM halls WHERE id = ?', [id]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Zaal niet gevonden' });
  }
  res.status(204).end();
});

// ---------- Serverrooms ----------

async function fetchServerroomById(id) {
  const [rows] = await db.query(
    `SELECT s.id, s.name, s.company_id, c.name AS company_name,
            s.hall_id, h.name AS hall_name,
            d.id AS datacenter_id, d.name AS datacenter_name
     FROM serverrooms s
     JOIN companies c ON c.id = s.company_id
     JOIN halls h ON h.id = s.hall_id
     JOIN datacenters d ON d.id = h.datacenter_id
     WHERE s.id = ?`,
    [id]
  );
  return rows[0] ?? null;
}

router.get('/serverrooms', requireAuth, async (req, res) => {
  const joins = [
    'JOIN companies c ON c.id = s.company_id',
    'JOIN halls h ON h.id = s.hall_id',
    'JOIN datacenters d ON d.id = h.datacenter_id',
  ];
  const clauses = [];
  const params = [];

  // Scope serverrooms by tenant/badge assignment so clients and badgeowners only see their own rooms.
  if (req.user.role === 'client') {
    if (!req.user.company_id) {
      return res.json([]);
    }
    clauses.push('s.company_id = ?');
    params.push(req.user.company_id);
  } else if (req.user.role === 'badgeowner') {
    joins.push('JOIN badgeowner_access ba ON ba.serverroom_id = s.id');
    joins.push('JOIN badgeowners bo ON bo.id = ba.badgeowner_id');
    clauses.push('bo.user_id = ?');
    params.push(req.user.id);
  } else if (req.query.company_id !== undefined) {
    clauses.push('s.company_id = ?');
    params.push(parsePositiveInt(req.query.company_id, 'company_id'));
  }

// Optional query filters let callers narrow down rooms by hall or datacenter.
  if (req.query.hall_id !== undefined) {
    clauses.push('s.hall_id = ?');
    params.push(parsePositiveInt(req.query.hall_id, 'hall_id'));
  }
  if (req.query.datacenter_id !== undefined) {
    clauses.push('d.id = ?');
    params.push(parsePositiveInt(req.query.datacenter_id, 'datacenter_id'));
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const [rows] = await db.query(
    `SELECT s.id, s.name, s.company_id, c.name AS company_name,
            s.hall_id, h.name AS hall_name,
            d.id AS datacenter_id, d.name AS datacenter_name
     FROM serverrooms s
     ${joins.join('\n     ')}
     ${whereSql}
     ORDER BY d.name, h.name, s.name`,
    params
  );

  res.json(rows);
});

router.post('/serverrooms', requireAuth, requireRole('superadmin'), async (req, res) => {
  const { name, company_id, hall_id } = req.body ?? {};

  if (typeof name !== 'string' || name.trim() === '' || name.trim().length > 120) {
    return res.status(400).json({ error: 'name is verplicht (max 120 tekens)' });
  }
  const companyId = parsePositiveInt(company_id, 'company_id');
  const hallId = parsePositiveInt(hall_id, 'hall_id');

  const [companyRows] = await db.query('SELECT id FROM companies WHERE id = ?', [companyId]);
  if (companyRows.length === 0) {
    return res.status(404).json({ error: 'Bedrijf niet gevonden' });
  }
  const [hallRows] = await db.query('SELECT id FROM halls WHERE id = ?', [hallId]);
  if (hallRows.length === 0) {
    return res.status(404).json({ error: 'Zaal niet gevonden' });
  }

  const [result] = await db.query(
    'INSERT INTO serverrooms (name, company_id, hall_id) VALUES (?, ?, ?)',
    [name.trim(), companyId, hallId]
  );

  const created = await fetchServerroomById(result.insertId);
  res.status(201).json(created);
});

router.patch('/serverrooms/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'serverroom id');
  const body = req.body ?? {};

  const existing = await fetchServerroomById(id);
  if (!existing) {
    return res.status(404).json({ error: 'Serverruimte niet gevonden' });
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

  if ('company_id' in body) {
    const companyId = parsePositiveInt(body.company_id, 'company_id');
    const [companyRows] = await db.query('SELECT id FROM companies WHERE id = ?', [companyId]);
    if (companyRows.length === 0) {
      return res.status(404).json({ error: 'Bedrijf niet gevonden' });
    }
    updates.push('company_id = ?');
    params.push(companyId);
  }

  if ('hall_id' in body) {
    const hallId = parsePositiveInt(body.hall_id, 'hall_id');
    const [hallRows] = await db.query('SELECT id FROM halls WHERE id = ?', [hallId]);
    if (hallRows.length === 0) {
      return res.status(404).json({ error: 'Zaal niet gevonden' });
    }
    updates.push('hall_id = ?');
    params.push(hallId);
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'Geen geldige velden om bij te werken' });
  }

  params.push(id);
  await db.query(`UPDATE serverrooms SET ${updates.join(', ')} WHERE id = ?`, params);

  const updated = await fetchServerroomById(id);
  res.json(updated);
});

router.delete('/serverrooms/:id', requireAuth, requireRole('superadmin'), async (req, res) => {
  const id = parsePositiveInt(req.params.id, 'serverroom id');
  const [result] = await db.query('DELETE FROM serverrooms WHERE id = ?', [id]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Serverruimte niet gevonden' });
  }
  res.status(204).end();
});

export default router;

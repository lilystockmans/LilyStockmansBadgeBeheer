// Implements physical badge scanner endpoints for real-time access verification and authorized badge lookup.
import { Router } from 'express';
import db from '../db.js';
import { requireScannerKey } from '../middleware/auth.js';
import { parsePositiveInt } from '../middleware/errorHandler.js';

const router = Router();

async function fetchScannerServerroom(serverroomId) {
  const [rows] = await db.query(
    `SELECT s.id, s.name, s.company_id, c.name AS company_name,
            s.hall_id, h.name AS hall_name,
            d.id AS datacenter_id, d.name AS datacenter_name
     FROM serverrooms s
     JOIN companies c ON c.id = s.company_id
     JOIN halls h ON h.id = s.hall_id
     JOIN datacenters d ON d.id = h.datacenter_id
     WHERE s.id = ?`,
    [serverroomId]
  );
  return rows[0] ?? null;
}

// POST /scanner/verify -> verify physical badge scan and always record an access_log entry.
router.post('/scanner/verify', requireScannerKey, async (req, res) => {
  const { badge_code, serverroom_id } = req.body ?? {};

  if (typeof badge_code !== 'string' || badge_code.trim() === '') {
    return res.status(400).json({ error: 'badge_code is verplicht' });
  }
  const serverroomId = parsePositiveInt(serverroom_id, 'serverroom_id');
  const trimmedCode = badge_code.trim();

  const serverroom = await fetchScannerServerroom(serverroomId);
  if (!serverroom) {
    return res.status(404).json({ error: 'Serverruimte niet gevonden' });
  }

  const [badgeRows] = await db.query(
    `SELECT bo.id, bo.user_id, bo.badge_code, bo.badge_type, bo.status,
            bo.valid_from, bo.valid_until,
            u.first_name, u.last_name, u.email, u.is_active,
            u.company_id, c.name AS company_name
     FROM badgeowners bo
     JOIN users u ON u.id = bo.user_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE bo.badge_code = ?`,
    [trimmedCode]
  );

  let granted = false;
  let reason = '';
  let badgeownerSummary = null;
  let badgeownerId = null;

  if (badgeRows.length === 0) {
    reason = 'Onbekende badgecode';
  } else {
    const bo = badgeRows[0];
    badgeownerId = bo.id;
    badgeownerSummary = {
      id: bo.id,
      user_id: bo.user_id,
      badge_code: bo.badge_code,
      badge_type: bo.badge_type,
      status: bo.status,
      valid_from: bo.valid_from,
      valid_until: bo.valid_until,
      first_name: bo.first_name,
      last_name: bo.last_name,
      email: bo.email,
      company_id: bo.company_id,
      company_name: bo.company_name,
    };

    // Evaluate access rules in order: active user -> active badge -> validity window -> room grant.
    const now = Date.now();
    const validFromMs = new Date(bo.valid_from).getTime();
    const validUntilMs = bo.valid_until ? new Date(bo.valid_until).getTime() : null;

    if (!bo.is_active) {
      reason = 'Gebruikersaccount is gedeactiveerd';
    } else if (bo.status !== 'active') {
      reason = `Badge heeft status ${bo.status}`;
    } else if (now < validFromMs) {
      reason = 'Badge is nog niet geldig';
    } else if (!validUntilMs || Number.isNaN(validUntilMs) || now > validUntilMs) {
      reason = 'Badge is verlopen';
    } else {
      const [accessRows] = await db.query(
        'SELECT badgeowner_id FROM badgeowner_access WHERE badgeowner_id = ? AND serverroom_id = ?',
        [bo.id, serverroom.id]
      );
      if (accessRows.length === 0) {
        reason = 'Geen toegangsrecht voor deze serverruimte';
      } else {
        granted = true;
        reason =
          bo.badge_type === 'temporary'
            ? 'Toegang verleend (tijdelijke badge geldig)'
            : 'Toegang verleend';
      }
    }
  }

  // Always audit every badge scan attempt regardless of outcome.
  await db.query(
    'INSERT INTO access_logs (badgeowner_id, serverroom_id, badge_code_scanned, granted, reason) VALUES (?, ?, ?, ?, ?)',
    [badgeownerId, serverroom.id, trimmedCode, granted ? 1 : 0, reason]
  );

  res.json({
    granted,
    reason,
    badgeowner: badgeownerSummary,
    serverroom,
  });
});

// GET /scanner/serverrooms/:id/badges -> list currently active and valid badges authorized for a room.
router.get('/scanner/serverrooms/:id/badges', requireScannerKey, async (req, res) => {
  const serverroomId = parsePositiveInt(req.params.id, 'serverroom id');
  const serverroom = await fetchScannerServerroom(serverroomId);
  if (!serverroom) {
    return res.status(404).json({ error: 'Serverruimte niet gevonden' });
  }

  const [rows] = await db.query(
    `SELECT bo.id, bo.badge_code, bo.badge_type, bo.status, bo.valid_from, bo.valid_until,
            u.first_name, u.last_name, u.email, u.company_id, c.name AS company_name
     FROM badgeowner_access ba
     JOIN badgeowners bo ON bo.id = ba.badgeowner_id
     JOIN users u ON u.id = bo.user_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE ba.serverroom_id = ?
       AND u.is_active = 1
       AND bo.status = 'active'
       AND bo.valid_from <= NOW()
       AND bo.valid_until >= NOW()
     ORDER BY bo.badge_code`,
    [serverroomId]
  );

  res.json({
    serverroom,
    authorized_badges: rows,
  });
});

export default router;

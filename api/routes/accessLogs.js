// Serves filtered physical access scan logs for superadmin, NOC admin, and security roles.
import { Router } from 'express';
import db from '../db.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { parsePositiveInt } from '../middleware/errorHandler.js';

const router = Router();

// GET /access-logs -> audit trail for superadmin, noc_admin, and security.
router.get(
  '/access-logs',
  requireAuth,
  requireRole('superadmin', 'noc_admin', 'security'),
  async (req, res) => {
    const clauses = [];
    const params = [];

    if (req.query.granted !== undefined && req.query.granted !== '') {
      if (req.query.granted !== '0' && req.query.granted !== '1') {
        return res.status(400).json({ error: 'granted filter moet 0 of 1 zijn' });
      }
      clauses.push('al.granted = ?');
      params.push(Number(req.query.granted));
    }

    if (req.query.serverroom_id !== undefined && req.query.serverroom_id !== '') {
      clauses.push('al.serverroom_id = ?');
      params.push(parsePositiveInt(req.query.serverroom_id, 'serverroom_id'));
    }

    // Cap the result size at 500 rows to keep audit queries responsive.
    let limit = 100;
    if (req.query.limit !== undefined && req.query.limit !== '') {
      limit = Math.min(parsePositiveInt(req.query.limit, 'limit'), 500);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    // LEFT JOIN badgeowner/user because unknown badge scans store badgeowner_id = NULL.
    const [rows] = await db.query(
      `SELECT al.id, al.badgeowner_id, al.serverroom_id, al.badge_code_scanned,
              al.granted, al.reason, al.scanned_at,
              s.name AS serverroom_name,
              h.name AS hall_name,
              d.name AS datacenter_name,
              u.first_name AS badgeowner_first_name,
              u.last_name AS badgeowner_last_name,
              u.email AS badgeowner_email,
              c.name AS company_name
       FROM access_logs al
       JOIN serverrooms s ON s.id = al.serverroom_id
       JOIN halls h ON h.id = s.hall_id
       JOIN datacenters d ON d.id = h.datacenter_id
       LEFT JOIN badgeowners bo ON bo.id = al.badgeowner_id
       LEFT JOIN users u ON u.id = bo.user_id
       LEFT JOIN companies c ON c.id = u.company_id
       ${whereSql}
       ORDER BY al.scanned_at DESC, al.id DESC
       LIMIT ?`,
      params
    );

    res.json(rows);
  }
);

export default router;

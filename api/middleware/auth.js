// Provides Express middleware for JWT authentication, role-based authorization, and scanner API key verification.
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import db from '../db.js';

// Extract Bearer token from Authorization header.
function extractBearerToken(req) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme === 'Bearer' && token) {
    return token;
  }
  return null;
}

// Authenticate JWT and reload user state from DB so role/status changes take effect immediately.
export async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Je bent niet ingelogd' });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Ongeldig of verlopen token' });
  }

  const [rows] = await db.query(
    `SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.role_id,
            r.name AS role, u.company_id, c.name AS company_name, u.is_active
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN companies c ON c.id = u.company_id
     WHERE u.id = ?`,
    [payload.id]
  );

  if (rows.length === 0 || !rows[0].is_active) {
    return res.status(401).json({ error: 'Account is gedeactiveerd of bestaat niet meer' });
  }

  req.user = rows[0];
  next();
}

// Enforce role-based access control on protected routes.
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Je bent niet ingelogd' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Onvoldoende rechten voor deze actie' });
    }
    next();
  };
}

// Authenticate physical badge scanner endpoints via x-scanner-key header.
export function requireScannerKey(req, res, next) {
  const expected = process.env.SCANNER_API_KEY;
  const provided = req.headers['x-scanner-key'];

  if (typeof expected !== 'string' || expected.length === 0 || typeof provided !== 'string') {
    return res.status(401).json({ error: 'Ongeldige of ontbrekende scanner API-sleutel' });
  }

  // Use constant-time comparison to avoid timing attacks on the scanner key.
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');

  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return res.status(401).json({ error: 'Ongeldige of ontbrekende scanner API-sleutel' });
  }

  next();
}

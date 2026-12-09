import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BCRYPT_ROUNDS = 10;

async function seed() {
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env.DB_PORT) || 3306;
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD ?? '';
  const dbName = process.env.DB_NAME || 'badgemanagement';

  // Use multipleStatements ONLY to initialize the database and tables from database.sql.
  const schemaConn = await mysql.createConnection({
    host,
    port,
    user,
    password,
    multipleStatements: true,
    allowPublicKeyRetrieval: true,
  });

  try {
    const schemaSql = await fs.readFile(path.join(__dirname, 'database.sql'), 'utf8');
    await schemaConn.query(schemaSql);
  } finally {
    await schemaConn.end();
  }

  // All runtime seed queries use a standard parameterized connection without multipleStatements.
  const db = await mysql.createConnection({
    host,
    port,
    user,
    password,
    database: dbName,
    allowPublicKeyRetrieval: true,
  });

  try {
    // 1. Seed fixed role IDs matching the domain contract.
    const roles = [
      [1, 'superadmin'],
      [2, 'noc_admin'],
      [3, 'security'],
      [4, 'client'],
      [5, 'badgeowner'],
    ];
    for (const [id, name] of roles) {
      await db.query(
        'INSERT INTO roles (id, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name)',
        [id, name]
      );
    }

    // 2. Seed normalized access_levels and role_access permissions.
    const accessLevels = [
      ['manage:infrastructure', 'Beheer datacenters, hallen en serverruimtes'],
      ['manage:companies', 'Beheer klantbedrijven'],
      ['manage:users_all', 'Beheer alle gebruikersaccounts'],
      ['manage:users_clients', 'Beheer client-gebruikersaccounts'],
      ['manage:badgeowners_all', 'Beheer alle badgehouders en toegangsrechten'],
      ['manage:badgeowners_company', 'Beheer badgehouders van het eigen bedrijf'],
      ['read:badgeowners', 'Bekijk badgehouders en badge-statussen'],
      ['read:access_logs', 'Bekijk fysieke toegangslogs'],
      ['read:own_profile', 'Bekijk en bewerk eigen profielgegevens'],
    ];

    for (const [code, description] of accessLevels) {
      await db.query(
        'INSERT INTO access_levels (code, description) VALUES (?, ?) ON DUPLICATE KEY UPDATE description = VALUES(description)',
        [code, description]
      );
    }

    const [accessRows] = await db.query('SELECT id, code FROM access_levels');
    const accessIdByCode = new Map(accessRows.map((row) => [row.code, row.id]));

    const roleAccessMap = {
      1: [
        'manage:infrastructure',
        'manage:companies',
        'manage:users_all',
        'manage:users_clients',
        'manage:badgeowners_all',
        'read:badgeowners',
        'read:access_logs',
        'read:own_profile',
      ],
      2: [
        'manage:users_clients',
        'manage:badgeowners_all',
        'read:badgeowners',
        'read:access_logs',
        'read:own_profile',
      ],
      3: ['read:badgeowners', 'read:access_logs', 'read:own_profile'],
      4: ['manage:badgeowners_company', 'read:badgeowners', 'read:own_profile'],
      5: ['read:own_profile'],
    };

    for (const [roleId, codes] of Object.entries(roleAccessMap)) {
      for (const code of codes) {
        const accessId = accessIdByCode.get(code);
        if (accessId) {
          await db.query(
            'INSERT IGNORE INTO role_access (role_id, access_id) VALUES (?, ?)',
            [Number(roleId), accessId]
          );
        }
      }
    }

    // 3. Seed datacenters and halls.
    const datacenters = [
      ['DC-Antwerpen-01', 'Antwerpen, Havenlaan 12'],
      ['DC-Brussel-02', 'Brussel, Technologielaan 45'],
    ];
    for (const [name, location] of datacenters) {
      await db.query(
        'INSERT INTO datacenters (name, location) VALUES (?, ?) ON DUPLICATE KEY UPDATE location = VALUES(location)',
        [name, location]
      );
    }

    const [dcRows] = await db.query('SELECT id, name FROM datacenters');
    const dcIdByName = new Map(dcRows.map((row) => [row.name, row.id]));

    const halls = [
      ['Zaal A1', dcIdByName.get('DC-Antwerpen-01')],
      ['Zaal A2', dcIdByName.get('DC-Antwerpen-01')],
      ['Zaal B1', dcIdByName.get('DC-Brussel-02')],
      ['Zaal B2', dcIdByName.get('DC-Brussel-02')],
    ];
    for (const [name, datacenterId] of halls) {
      await db.query(
        'INSERT IGNORE INTO halls (name, datacenter_id) VALUES (?, ?)',
        [name, datacenterId]
      );
    }

    const [hallRows] = await db.query('SELECT id, name, datacenter_id FROM halls');
    const hallIdByName = new Map(hallRows.map((row) => [row.name, row.id]));

    // 4. Seed companies.
    const companies = [
      ['CloudNova NV', 'noc@cloudnova.be'],
      ['FinSecure BV', 'infra@finsecure.be'],
    ];
    for (const [name, contactEmail] of companies) {
      await db.query(
        'INSERT INTO companies (name, contact_email) VALUES (?, ?) ON DUPLICATE KEY UPDATE contact_email = VALUES(contact_email)',
        [name, contactEmail]
      );
    }

    const [companyRows] = await db.query('SELECT id, name FROM companies');
    const companyIdByName = new Map(companyRows.map((row) => [row.name, row.id]));

    // 5. Seed serverrooms across both datacenters and halls.
    const serverrooms = [
      ['CloudNova-Rack-A1', companyIdByName.get('CloudNova NV'), hallIdByName.get('Zaal A1')],
      ['CloudNova-Core-A2', companyIdByName.get('CloudNova NV'), hallIdByName.get('Zaal A2')],
      ['CloudNova-DR-B1', companyIdByName.get('CloudNova NV'), hallIdByName.get('Zaal B1')],
      ['FinSecure-Vault-A1', companyIdByName.get('FinSecure BV'), hallIdByName.get('Zaal A1')],
      ['FinSecure-Prod-B2', companyIdByName.get('FinSecure BV'), hallIdByName.get('Zaal B2')],
    ];
    for (const [name, companyId, hallId] of serverrooms) {
      await db.query(
        'INSERT INTO serverrooms (name, company_id, hall_id) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE company_id = VALUES(company_id)',
        [name, companyId, hallId]
      );
    }

    const [roomRows] = await db.query('SELECT id, name FROM serverrooms');
    const roomIdByName = new Map(roomRows.map((row) => [row.name, row.id]));

    // 6. Seed users (bcrypt cost 10). Upsert preserves deterministic credentials across re-seeds.
    const usersToSeed = [
      {
        email: 'superadmin@dcbadge.be',
        password: 'Admin123!',
        firstName: 'Pieter',
        lastName: 'De Vries',
        phone: '+32 3 400 00 01',
        roleId: 1,
        companyId: null,
      },
      {
        email: 'noc@dcbadge.be',
        password: 'Noc1234!',
        firstName: 'Lotte',
        lastName: 'Vermeulen',
        phone: '+32 3 400 00 02',
        roleId: 2,
        companyId: null,
      },
      {
        email: 'security@dcbadge.be',
        password: 'Sec1234!',
        firstName: 'Bram',
        lastName: 'Janssens',
        phone: '+32 3 400 00 03',
        roleId: 3,
        companyId: null,
      },
      {
        email: 'client@cloudnova.be',
        password: 'Client123!',
        firstName: 'Sofie',
        lastName: 'Maes',
        phone: '+32 3 400 10 01',
        roleId: 4,
        companyId: companyIdByName.get('CloudNova NV'),
      },
      {
        email: 'client@finsecure.be',
        password: 'Client123!',
        firstName: 'Koen',
        lastName: 'Willems',
        phone: '+32 2 500 20 01',
        roleId: 4,
        companyId: companyIdByName.get('FinSecure BV'),
      },
      {
        email: 'jan.peeters@cloudnova.be',
        password: 'Badge123!',
        firstName: 'Jan',
        lastName: 'Peeters',
        phone: '+32 475 11 22 33',
        roleId: 5,
        companyId: companyIdByName.get('CloudNova NV'),
      },
      {
        email: 'sara.temp@cloudnova.be',
        password: 'Badge123!',
        firstName: 'Sara',
        lastName: 'Claes',
        phone: '+32 476 22 33 44',
        roleId: 5,
        companyId: companyIdByName.get('CloudNova NV'),
      },
      {
        email: 'tom.revoked@finsecure.be',
        password: 'Badge123!',
        firstName: 'Tom',
        lastName: 'Bakker',
        phone: '+32 477 33 44 55',
        roleId: 5,
        companyId: companyIdByName.get('FinSecure BV'),
      },
    ];

    for (const account of usersToSeed) {
      const passwordHash = await bcrypt.hash(account.password, BCRYPT_ROUNDS);
      await db.query(
        `INSERT INTO users (email, password_hash, first_name, last_name, phone, role_id, company_id, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE
           password_hash = VALUES(password_hash),
           first_name = VALUES(first_name),
           last_name = VALUES(last_name),
           phone = VALUES(phone),
           role_id = VALUES(role_id),
           company_id = VALUES(company_id),
           is_active = 1`,
        [
          account.email,
          passwordHash,
          account.firstName,
          account.lastName,
          account.phone,
          account.roleId,
          account.companyId,
        ]
      );
    }

    const [userRows] = await db.query('SELECT id, email FROM users');
    const userIdByEmail = new Map(userRows.map((row) => [row.email, row.id]));

    const now = new Date();
    const inThirtyDays = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const nocUserId = userIdByEmail.get('noc@dcbadge.be');

    // 7. Seed badgeowners and their serverroom assignments.
    const badgeownersToSeed = [
      {
        userId: userIdByEmail.get('jan.peeters@cloudnova.be'),
        badgeCode: 'BADGE-CN-001',
        badgeType: 'permanent',
        status: 'active',
        validFrom: now,
        validUntil: null,
        emergencyContact: '+32 475 99 88 01',
        createdByUserId: userIdByEmail.get('client@cloudnova.be'),
        roomNames: ['CloudNova-Rack-A1', 'CloudNova-Core-A2'],
      },
      {
        userId: userIdByEmail.get('sara.temp@cloudnova.be'),
        badgeCode: 'BADGE-CN-002',
        badgeType: 'temporary',
        status: 'active',
        validFrom: now,
        validUntil: inThirtyDays,
        emergencyContact: '+32 476 99 88 02',
        createdByUserId: userIdByEmail.get('client@cloudnova.be'),
        roomNames: ['CloudNova-Rack-A1'],
      },
      {
        userId: userIdByEmail.get('tom.revoked@finsecure.be'),
        badgeCode: 'BADGE-FS-001',
        badgeType: 'permanent',
        status: 'revoked',
        validFrom: now,
        validUntil: null,
        emergencyContact: '+32 477 99 88 03',
        createdByUserId: nocUserId,
        roomNames: ['FinSecure-Vault-A1'],
      },
    ];

    for (const bo of badgeownersToSeed) {
      await db.query(
        `INSERT INTO badgeowners (user_id, badge_code, badge_type, status, valid_from, valid_until, emergency_contact, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           badge_code = VALUES(badge_code),
           badge_type = VALUES(badge_type),
           status = VALUES(status),
           valid_from = VALUES(valid_from),
           valid_until = VALUES(valid_until),
           emergency_contact = VALUES(emergency_contact)`,
        [
          bo.userId,
          bo.badgeCode,
          bo.badgeType,
          bo.status,
          bo.validFrom,
          bo.validUntil,
          bo.emergencyContact,
          bo.createdByUserId,
        ]
      );

      const [boRows] = await db.query('SELECT id FROM badgeowners WHERE user_id = ?', [bo.userId]);
      const badgeownerId = boRows[0].id;

      // Keep seeded room assignments deterministic when re-running seed.
      await db.query('DELETE FROM badgeowner_access WHERE badgeowner_id = ?', [badgeownerId]);
      for (const roomName of bo.roomNames) {
        const roomId = roomIdByName.get(roomName);
        if (roomId) {
          await db.query(
            'INSERT INTO badgeowner_access (badgeowner_id, serverroom_id, granted_by_user_id) VALUES (?, ?, ?)',
            [badgeownerId, roomId, bo.createdByUserId]
          );
        }
      }
    }

    // 8. Seed sample access_logs only if empty so re-running seed remains idempotent.
    const [[{ count: existingLogCount }]] = await db.query('SELECT COUNT(*) AS count FROM access_logs');
    if (existingLogCount === 0) {
      const [badgeRows] = await db.query('SELECT id, badge_code FROM badgeowners');
      const badgeIdByCode = new Map(badgeRows.map((row) => [row.badge_code, row.id]));

      const sampleLogs = [
        [
          badgeIdByCode.get('BADGE-CN-001'),
          roomIdByName.get('CloudNova-Rack-A1'),
          'BADGE-CN-001',
          1,
          'Toegang verleend',
        ],
        [
          badgeIdByCode.get('BADGE-CN-002'),
          roomIdByName.get('CloudNova-Rack-A1'),
          'BADGE-CN-002',
          1,
          'Toegang verleend (tijdelijke badge geldig)',
        ],
        [
          badgeIdByCode.get('BADGE-CN-002'),
          roomIdByName.get('CloudNova-Core-A2'),
          'BADGE-CN-002',
          0,
          'Geen toegangsrecht voor deze serverruimte',
        ],
        [
          badgeIdByCode.get('BADGE-FS-001'),
          roomIdByName.get('FinSecure-Vault-A1'),
          'BADGE-FS-001',
          0,
          'Badge heeft status revoked',
        ],
        [
          null,
          roomIdByName.get('CloudNova-DR-B1'),
          'BADGE-UNKNOWN-999',
          0,
          'Onbekende badgecode',
        ],
      ];

      for (const [badgeownerId, serverroomId, badgeCode, granted, reason] of sampleLogs) {
        await db.query(
          'INSERT INTO access_logs (badgeowner_id, serverroom_id, badge_code_scanned, granted, reason) VALUES (?, ?, ?, ?, ?)',
          [badgeownerId, serverroomId, badgeCode, granted, reason]
        );
      }
    }

    console.log('Seed voltooid: schema, rollen, infrastructuur, gebruikers, badgehouders en toegangslogs aangemaakt.');
  } finally {
    await db.end();
  }
}

seed().catch((err) => {
  console.error('Seed mislukt:', err);
  process.exit(1);
});

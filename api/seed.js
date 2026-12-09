// Initializes the MySQL schema, migrates legacy columns, and idempotently seeds demo data for local development.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BCRYPT_ROUNDS = 10;

const CITY_POSTAL_FALLBACKS = {
  antwerpen: '2000',
  brussel: '1000',
  gent: '9000',
  leuven: '3000',
  brugge: '8000',
};

// Best-effort parser that splits an old single-string datacenter location into structured address fields.
function parseLegacyLocation(location, name) {
  const raw = typeof location === 'string' ? location.trim() : '';
  const commaParts = raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  let city = 'Brussel';
  let streetLine = raw;
  if (commaParts.length >= 2) {
    city = commaParts[0].slice(0, 100) || 'Brussel';
    streetLine = commaParts.slice(1).join(' ').trim();
  } else if (name && name.toLowerCase().includes('antwerpen')) {
    city = 'Antwerpen';
  }

  let street = streetLine || 'Onbekende straat';
  let houseNumber = '1';
  const streetMatch = streetLine.match(/^(.*?)\s+(\d+[A-Za-z0-9/-]*)$/);
  if (streetMatch && streetMatch[1].trim()) {
    street = streetMatch[1].trim().slice(0, 120);
    houseNumber = streetMatch[2].trim().slice(0, 20);
  } else {
    street = street.slice(0, 120);
  }

  const postalCode = CITY_POSTAL_FALLBACKS[city.toLowerCase()] || '1000';
  return {
    street,
    house_number: houseNumber,
    postal_code: postalCode,
    city,
    country: 'België',
  };
}

/**
 * Idempotently migrate legacy columns in existing databases before seeding rows.
 */
async function migrateExistingSchema(db, dbName) {
  const [dcColRows] = await db.query(
    `SELECT COLUMN_NAME, IS_NULLABLE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'datacenters'`,
    [dbName]
  );
  const dcCols = new Map(dcColRows.map((row) => [row.COLUMN_NAME, row.IS_NULLABLE]));

  const dcAddressCols = ['street', 'house_number', 'postal_code', 'city', 'country'];
  const needsDcMigration =
    dcCols.has('location') ||
    dcAddressCols.some((col) => !dcCols.has(col) || dcCols.get(col) === 'YES');

  if (needsDcMigration) {
    const colDefs = [
      ['street', 'VARCHAR(120) NULL'],
      ['house_number', 'VARCHAR(20) NULL'],
      ['postal_code', 'VARCHAR(20) NULL'],
      ['city', 'VARCHAR(100) NULL'],
      ['country', 'VARCHAR(80) NULL'],
    ];
    for (const [colName, colType] of colDefs) {
      if (!dcCols.has(colName)) {
        await db.query(`ALTER TABLE datacenters ADD COLUMN ${colName} ${colType}`);
      }
    }

    if (dcCols.has('location')) {
      const [dcRows] = await db.query(
        'SELECT id, name, location, street, house_number, postal_code, city, country FROM datacenters'
      );
      for (const row of dcRows) {
        const parsed = parseLegacyLocation(row.location, row.name);
        await db.query(
          `UPDATE datacenters
           SET street = COALESCE(NULLIF(street, ''), ?),
               house_number = COALESCE(NULLIF(house_number, ''), ?),
               postal_code = COALESCE(NULLIF(postal_code, ''), ?),
               city = COALESCE(NULLIF(city, ''), ?),
               country = COALESCE(NULLIF(country, ''), ?)
           WHERE id = ?`,
          [
            parsed.street,
            parsed.house_number,
            parsed.postal_code,
            parsed.city,
            parsed.country,
            row.id,
          ]
        );
      }
      await db.query('ALTER TABLE datacenters DROP COLUMN location');
    }

    await db.query(
      `UPDATE datacenters
       SET street = COALESCE(NULLIF(street, ''), 'Onbekende straat'),
           house_number = COALESCE(NULLIF(house_number, ''), '1'),
           postal_code = COALESCE(NULLIF(postal_code, ''), '1000'),
           city = COALESCE(NULLIF(city, ''), 'Brussel'),
           country = COALESCE(NULLIF(country, ''), 'België')`
    );

    await db.query(
      `ALTER TABLE datacenters
       MODIFY COLUMN street VARCHAR(120) NOT NULL,
       MODIFY COLUMN house_number VARCHAR(20) NOT NULL,
       MODIFY COLUMN postal_code VARCHAR(20) NOT NULL,
       MODIFY COLUMN city VARCHAR(100) NOT NULL,
       MODIFY COLUMN country VARCHAR(80) NOT NULL DEFAULT 'België'`
    );
  }

  // Upgrade older badgeowners tables that stored a single emergency_contact string or nullable valid_until.
  const [boColRows] = await db.query(
    `SELECT COLUMN_NAME, IS_NULLABLE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'badgeowners'`,
    [dbName]
  );
  const boCols = new Map(boColRows.map((row) => [row.COLUMN_NAME, row.IS_NULLABLE]));

  if (!boCols.has('emergency_contact_name')) {
    await db.query(
      'ALTER TABLE badgeowners ADD COLUMN emergency_contact_name VARCHAR(120) NULL AFTER valid_until'
    );
  }
  if (!boCols.has('emergency_contact_phone')) {
    await db.query(
      'ALTER TABLE badgeowners ADD COLUMN emergency_contact_phone VARCHAR(40) NULL AFTER emergency_contact_name'
    );
  }

  if (boCols.has('emergency_contact')) {
    const [legacyBoRows] = await db.query(
      `SELECT id, emergency_contact, emergency_contact_name, emergency_contact_phone
       FROM badgeowners
       WHERE emergency_contact IS NOT NULL AND TRIM(emergency_contact) <> ''`
    );
    for (const row of legacyBoRows) {
      const val = String(row.emergency_contact).trim();
      const looksLikePhone = /^\+?[\d\s\-()]+$/.test(val) && val.replace(/\D/g, '').length >= 6;
      if (looksLikePhone) {
        if (!row.emergency_contact_phone) {
          await db.query('UPDATE badgeowners SET emergency_contact_phone = ? WHERE id = ?', [
            val.slice(0, 40),
            row.id,
          ]);
        }
      } else if (!row.emergency_contact_name) {
        await db.query('UPDATE badgeowners SET emergency_contact_name = ? WHERE id = ?', [
          val.slice(0, 120),
          row.id,
        ]);
      }
    }
    await db.query('ALTER TABLE badgeowners DROP COLUMN emergency_contact');
  }

  if (boCols.get('valid_until') === 'YES') {
    await db.query(
      `UPDATE badgeowners
       SET valid_until = DATE_ADD(COALESCE(valid_from, NOW()), INTERVAL 1 YEAR)
       WHERE valid_until IS NULL`
    );
    await db.query('ALTER TABLE badgeowners MODIFY COLUMN valid_until DATETIME NOT NULL');
  }
}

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
    await migrateExistingSchema(db, dbName);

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
      {
        name: 'DC-Antwerpen-01',
        street: 'Havenlaan',
        house_number: '12',
        postal_code: '2000',
        city: 'Antwerpen',
        country: 'België',
      },
      {
        name: 'DC-Brussel-02',
        street: 'Technologielaan',
        house_number: '45',
        postal_code: '1000',
        city: 'Brussel',
        country: 'België',
      },
    ];
    for (const dc of datacenters) {
      await db.query(
        `INSERT INTO datacenters (name, street, house_number, postal_code, city, country)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           street = VALUES(street),
           house_number = VALUES(house_number),
           postal_code = VALUES(postal_code),
           city = VALUES(city),
           country = VALUES(country)`,
        [dc.name, dc.street, dc.house_number, dc.postal_code, dc.city, dc.country]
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
    const inOneYear = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
    const nocUserId = userIdByEmail.get('noc@dcbadge.be');

    // 7. Seed badgeowners and their serverroom assignments.
    const badgeownersToSeed = [
      {
        userId: userIdByEmail.get('jan.peeters@cloudnova.be'),
        badgeCode: 'BADGE-CN-001',
        badgeType: 'permanent',
        status: 'active',
        validFrom: now,
        validUntil: inOneYear,
        emergencyContactName: 'Marie Peeters',
        emergencyContactPhone: '+32 475 99 88 01',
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
        emergencyContactName: 'Bart Claes',
        emergencyContactPhone: '+32 476 99 88 02',
        createdByUserId: userIdByEmail.get('client@cloudnova.be'),
        roomNames: ['CloudNova-Rack-A1'],
      },
      {
        userId: userIdByEmail.get('tom.revoked@finsecure.be'),
        badgeCode: 'BADGE-FS-001',
        badgeType: 'permanent',
        status: 'revoked',
        validFrom: now,
        validUntil: inOneYear,
        emergencyContactName: 'Els Bakker',
        emergencyContactPhone: '+32 477 99 88 03',
        createdByUserId: nocUserId,
        roomNames: ['FinSecure-Vault-A1'],
      },
    ];

    for (const bo of badgeownersToSeed) {
      await db.query(
        `INSERT INTO badgeowners (user_id, badge_code, badge_type, status, valid_from, valid_until, emergency_contact_name, emergency_contact_phone, created_by_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           badge_code = VALUES(badge_code),
           badge_type = VALUES(badge_type),
           status = VALUES(status),
           valid_from = VALUES(valid_from),
           valid_until = VALUES(valid_until),
           emergency_contact_name = VALUES(emergency_contact_name),
           emergency_contact_phone = VALUES(emergency_contact_phone)`,
        [
          bo.userId,
          bo.badgeCode,
          bo.badgeType,
          bo.status,
          bo.validFrom,
          bo.validUntil,
          bo.emergencyContactName,
          bo.emergencyContactPhone,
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

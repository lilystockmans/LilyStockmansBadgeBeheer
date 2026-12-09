import mysql from 'mysql2/promise';

// Shared MySQL connection pool; all runtime queries must use ? placeholders.
const db = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME || 'badgemanagement',
  waitForConnections: true,
  connectionLimit: 10,
  allowPublicKeyRetrieval: true,
});

export default db;

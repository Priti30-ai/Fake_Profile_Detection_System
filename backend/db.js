const mysql = require("mysql2/promise");

const DB_NAME = process.env.DB_NAME || "fake_profile_db";

if (!/^[A-Za-z0-9_]+$/.test(DB_NAME)) {
  throw new Error("DB_NAME may only contain letters, digits and underscores");
}

const connectionConfig = {
  host: process.env.DB_HOST || "localhost",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  connectTimeout: 10000
};

const CREATE_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS profile_checks (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    username VARCHAR(60) NOT NULL,
    profile_pic TINYINT(1) NOT NULL DEFAULT 1,
    username_digit_ratio DECIMAL(5,4) NOT NULL DEFAULT 0.0000,
    full_name_words INT UNSIGNED NOT NULL DEFAULT 0,
    bio_length INT UNSIGNED NOT NULL DEFAULT 0,
    external_url TINYINT(1) NOT NULL DEFAULT 0,
    verified TINYINT(1) NOT NULL DEFAULT 0,
    business TINYINT(1) NOT NULL DEFAULT 0,
    posts_count INT UNSIGNED NOT NULL DEFAULT 0,
    followers_count INT UNSIGNED NOT NULL DEFAULT 0,
    following_count INT UNSIGNED NOT NULL DEFAULT 0,
    is_fake TINYINT(1) NOT NULL,
    prediction VARCHAR(20) NOT NULL,
    fake_probability DECIMAL(5,4) NOT NULL,
    confidence DECIMAL(5,2) NOT NULL,
    risk_level VARCHAR(10) NOT NULL,
    reasons JSON NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_profile_checks_created_at (created_at),
    INDEX idx_profile_checks_username (username),
    INDEX idx_profile_checks_is_fake (is_fake)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

let pool = null;

async function initDatabase() {
  const admin = await mysql.createConnection(connectionConfig);
  try {
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );
  } finally {
    await admin.end();
  }

  pool = mysql.createPool({
    ...connectionConfig,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true
  });

  await pool.query(CREATE_TABLE_SQL);
  await pool.query("SELECT 1");
  return pool;
}

function getPool() {
  if (!pool) {
    const error = new Error("Database is not available");
    error.statusCode = 503;
    throw error;
  }
  return pool;
}

function isReady() {
  return pool !== null;
}

async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { initDatabase, getPool, isReady, closeDatabase, DB_NAME };

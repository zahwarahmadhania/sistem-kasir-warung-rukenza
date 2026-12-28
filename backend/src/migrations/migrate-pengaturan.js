const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../config/database");

async function migratePengaturanSchema(pool = db) {
  // Pastikan kolom is_active dan updated_at tersedia pada tabel users (tanpa menambah tabel baru)
  const [userCols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'users'`
  );
  const userColSet = new Set(userCols.map((c) => c.COLUMN_NAME.toLowerCase()));

  if (!userColSet.has("is_active")) {
    await pool.query(
      `ALTER TABLE users
       ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER role`
    );
  }

  if (!userColSet.has("updated_at")) {
    await pool.query(
      `ALTER TABLE users
       ADD COLUMN updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`
    );
  }
}

module.exports = { migratePengaturanSchema };

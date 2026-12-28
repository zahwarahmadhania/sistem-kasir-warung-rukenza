const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../config/database");

async function migratePengeluaranSchema(pool = db) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pengeluaran (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      kategori VARCHAR(100) NOT NULL DEFAULT 'Operasional',
      nama_pengeluaran VARCHAR(150) NOT NULL DEFAULT '',
      keterangan VARCHAR(500) NULL DEFAULT NULL,
      jumlah DECIMAL(12, 2) NOT NULL,
      tanggal_pengeluaran TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY user_id (user_id),
      CONSTRAINT fk_pengeluaran_user FOREIGN KEY (user_id) REFERENCES users(id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  const [cols] = await pool.query(
    `SELECT COLUMN_NAME, IS_NULLABLE, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'pengeluaran'`
  );

  const colMap = new Map(
    cols.map((c) => [c.COLUMN_NAME.toLowerCase(), c])
  );

  if (!colMap.has("kategori")) {
    await pool.query(
      `ALTER TABLE pengeluaran
       ADD COLUMN kategori VARCHAR(100) NOT NULL DEFAULT 'Operasional' AFTER user_id`
    );
  }

  if (!colMap.has("nama_pengeluaran")) {
    await pool.query(
      `ALTER TABLE pengeluaran
       ADD COLUMN nama_pengeluaran VARCHAR(150) NOT NULL DEFAULT '' AFTER kategori`
    );
    // Salin keterangan lama ke nama_pengeluaran bila ada baris historis agar data lama tetap utuh
    await pool.query(
      `UPDATE pengeluaran
       SET nama_pengeluaran = LEFT(keterangan, 150)
       WHERE (nama_pengeluaran = '' OR nama_pengeluaran IS NULL)
         AND keterangan IS NOT NULL
         AND keterangan != ''`
    );
  }

  // Pastikan kolom keterangan bersifat opsional (NULLABLE) dan cukup menampung catatan (500 karakter)
  const ketCol = colMap.get("keterangan");
  if (
    ketCol &&
    (ketCol.IS_NULLABLE === "NO" ||
      (Number(ketCol.CHARACTER_MAXIMUM_LENGTH || 0) > 0 &&
        Number(ketCol.CHARACTER_MAXIMUM_LENGTH) < 500))
  ) {
    await pool.query(
      `ALTER TABLE pengeluaran
       MODIFY COLUMN keterangan VARCHAR(500) NULL DEFAULT NULL`
    );
  }

  if (!colMap.has("created_at")) {
    await pool.query(
      `ALTER TABLE pengeluaran
       ADD COLUMN created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP`
    );
  }

  if (!colMap.has("updated_at")) {
    await pool.query(
      `ALTER TABLE pengeluaran
       ADD COLUMN updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP`
    );
  }

  // Tambahkan index pencarian tanggal & kategori secara aman jika belum ada
  const [indexes] = await pool.query(
    `SELECT INDEX_NAME
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'pengeluaran'`
  );
  const indexSet = new Set(indexes.map((i) => i.INDEX_NAME.toLowerCase()));

  if (!indexSet.has("idx_pengeluaran_tanggal")) {
    await pool.query(
      `ALTER TABLE pengeluaran ADD INDEX idx_pengeluaran_tanggal (tanggal_pengeluaran)`
    );
  }

  if (!indexSet.has("idx_pengeluaran_kategori")) {
    await pool.query(
      `ALTER TABLE pengeluaran ADD INDEX idx_pengeluaran_kategori (kategori)`
    );
  }
}

if (require.main === module) {
  (async () => {
    try {
      console.log("Menjalankan migrasi aman tabel pengeluaran...");
      await migratePengeluaranSchema(db);
      const [cols] = await db.query("SHOW FULL COLUMNS FROM pengeluaran");
      console.log("Migrasi berhasil. Struktur kolom pengeluaran terkini:");
      console.table(
        cols.map((c) => ({
          Field: c.Field,
          Type: c.Type,
          Null: c.Null,
          Key: c.Key,
          Default: c.Default,
        }))
      );
    } catch (err) {
      console.error("Gagal menjalankan migrasi pengeluaran:", err.message);
      process.exitCode = 1;
    } finally {
      await db.end();
    }
  })();
}

module.exports = { migratePengeluaranSchema };

const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../config/database");

async function migrateHutangSchema(pool = db) {
  // 1. Pastikan tabel `hutang` tersedia
  await pool.query(`
    CREATE TABLE IF NOT EXISTS hutang (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      kode_hutang VARCHAR(50) NOT NULL UNIQUE,
      nama_pelanggan VARCHAR(120) NOT NULL,
      telepon_pelanggan VARCHAR(30) NULL DEFAULT NULL,
      alamat_pelanggan VARCHAR(255) NULL DEFAULT NULL,
      total_hutang DECIMAL(12, 2) NOT NULL,
      total_dibayar DECIMAL(12, 2) NOT NULL DEFAULT 0.00,
      sisa_hutang DECIMAL(12, 2) NOT NULL,
      status ENUM('belum_lunas', 'sebagian', 'lunas', 'dibatalkan') NOT NULL DEFAULT 'belum_lunas',
      tanggal_hutang TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      jatuh_tempo DATE NULL DEFAULT NULL,
      keterangan VARCHAR(500) NULL DEFAULT NULL,
      alasan_batal VARCHAR(300) NULL DEFAULT NULL,
      user_id INT NOT NULL,
      dibatalkan_oleh INT NULL DEFAULT NULL,
      tanggal_batal TIMESTAMP NULL DEFAULT NULL,
      created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_hutang_status (status),
      INDEX idx_hutang_tanggal (tanggal_hutang),
      INDEX idx_hutang_pelanggan (nama_pelanggan),
      INDEX idx_hutang_user (user_id),
      CONSTRAINT fk_hutang_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
      CONSTRAINT fk_hutang_batal_user FOREIGN KEY (dibatalkan_oleh) REFERENCES users(id) ON DELETE SET NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 2. Pastikan tabel `pemasukan` memiliki kolom `hutang_id`, `metode_pembayaran`, dan `keterangan` NULLABLE
  const [pemCols] = await pool.query(
    `SELECT COLUMN_NAME, IS_NULLABLE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'pemasukan'`
  );
  const pemColMap = new Map(
    pemCols.map((c) => [c.COLUMN_NAME.toLowerCase(), c])
  );

  if (!pemColMap.has("hutang_id")) {
    await pool.query(
      `ALTER TABLE pemasukan
       ADD COLUMN hutang_id INT NULL DEFAULT NULL AFTER user_id`
    );
    await pool.query(
      `ALTER TABLE pemasukan
       ADD INDEX idx_pemasukan_hutang (hutang_id)`
    );
    await pool.query(
      `ALTER TABLE pemasukan
       ADD CONSTRAINT fk_pemasukan_hutang FOREIGN KEY (hutang_id) REFERENCES hutang(id) ON DELETE RESTRICT`
    );
  }

  if (!pemColMap.has("metode_pembayaran")) {
    await pool.query(
      `ALTER TABLE pemasukan
       ADD COLUMN metode_pembayaran ENUM('tunai', 'transfer', 'qris') NOT NULL DEFAULT 'tunai' AFTER sumber_pemasukan`
    );
  }

  const ketCol = pemColMap.get("keterangan");
  if (ketCol && ketCol.IS_NULLABLE === "NO") {
    await pool.query(
      `ALTER TABLE pemasukan
       MODIFY COLUMN keterangan VARCHAR(300) NULL DEFAULT NULL`
    );
  }

  // 3. Jika tabel lama `hutang_pembayaran` masih ada, pindahkan datanya (jika ada) ke `pemasukan` lalu hapus tabel duplikat
  const [oldTable] = await pool.query(
    `SELECT TABLE_NAME
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'hutang_pembayaran'
     LIMIT 1`
  );

  if (oldTable.length > 0) {
    const [oldRows] = await pool.query(
      `SELECT hutang_id, user_id, nominal_bayar, metode_pembayaran, tanggal_bayar, keterangan
       FROM hutang_pembayaran`
    );

    for (const r of oldRows) {
      await pool.query(
        `INSERT INTO pemasukan
          (user_id, hutang_id, keterangan, jumlah, sumber_pemasukan, metode_pembayaran, tanggal_pemasukan)
         VALUES (?, ?, ?, ?, 'pembayaran_hutang', ?, ?)`,
        [
          r.user_id,
          r.hutang_id,
          r.keterangan || null,
          r.nominal_bayar,
          r.metode_pembayaran || "tunai",
          r.tanggal_bayar,
        ]
      );
    }

    await pool.query(`DROP TABLE IF EXISTS hutang_pembayaran`);
  }
}

if (require.main === module) {
  (async () => {
    try {
      console.log(
        "Menjalankan migrasi penggabungan hutang_pembayaran ke pemasukan..."
      );
      await migrateHutangSchema(db);
      const [tables] = await db.query("SHOW TABLES");
      const [pCols] = await db.query("SHOW COLUMNS FROM pemasukan");
      console.log(
        "Daftar tabel aktif:",
        tables.map((t) => Object.values(t)[0]).join(", ")
      );
      console.log(
        "Kolom pemasukan:",
        pCols.map((c) => `${c.Field}(${c.Type})`).join(", ")
      );
      console.log("Migrasi selesai dengan sukses.");
    } catch (err) {
      console.error("Gagal menjalankan migrasi:", err.message);
      process.exitCode = 1;
    } finally {
      await db.end();
    }
  })();
}

module.exports = { migrateHutangSchema };

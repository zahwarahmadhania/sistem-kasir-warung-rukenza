const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../config/database");

/**
 * Migrasi aman & idempoten (non-destruktif) untuk:
 * 1. QRIS Mitra & Konfirmasi Pembayaran Manual pada tabel `transaksi`
 * 2. Integrasi Buku Hutang <-> Riwayat Transaksi (`hutang.transaksi_id`, `pemasukan.transaksi_id`,
 *    status `'dibayar_sebagian'`, metode `'hutang'`)
 * Tidak menghapus data lama maupun kolom historis.
 */
async function migrateQrisAndHutangSchema(pool = db) {
  // 1. Periksa & perbarui tabel `transaksi`
  const [trxCols] = await pool.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'transaksi'`
  );
  const trxColMap = new Map(
    trxCols.map((c) => [c.COLUMN_NAME.toLowerCase(), c])
  );

  const metodeCol = trxColMap.get("metode_pembayaran");
  if (
    metodeCol &&
    !String(metodeCol.COLUMN_TYPE || "")
      .toLowerCase()
      .includes("'hutang'")
  ) {
    await pool.query(
      `ALTER TABLE transaksi
       MODIFY COLUMN metode_pembayaran ENUM('tunai', 'transfer', 'qris', 'hutang')
       NOT NULL DEFAULT 'tunai'`
    );
  }

  const statusCol = trxColMap.get("status_pembayaran");
  if (
    statusCol &&
    !String(statusCol.COLUMN_TYPE || "")
      .toLowerCase()
      .includes("'dibayar_sebagian'")
  ) {
    await pool.query(
      `ALTER TABLE transaksi
       MODIFY COLUMN status_pembayaran ENUM('pending', 'dibayar_sebagian', 'berhasil', 'gagal', 'dibatalkan')
       NOT NULL DEFAULT 'pending'`
    );
  }

  const trxNewCols = [
    ["nama_pelanggan", "VARCHAR(120) NULL DEFAULT NULL"],
    ["catatan_pembayaran", "VARCHAR(255) NULL DEFAULT NULL"],
    ["dikonfirmasi_oleh", "INT NULL DEFAULT NULL"],
    ["waktu_konfirmasi", "TIMESTAMP NULL DEFAULT NULL"],
  ];

  for (const [colName, colDef] of trxNewCols) {
    if (!trxColMap.has(colName)) {
      await pool.query(`ALTER TABLE transaksi ADD COLUMN ${colName} ${colDef}`);
    }
  }

  // 2. Periksa & perbarui tabel `hutang` (tambahkan `transaksi_id` NULLABLE UNIQUE)
  const [hutangCols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'hutang'`
  );
  const hutangColSet = new Set(
    hutangCols.map((c) => c.COLUMN_NAME.toLowerCase())
  );

  if (!hutangColSet.has("transaksi_id")) {
    await pool.query(
      `ALTER TABLE hutang
       ADD COLUMN transaksi_id INT NULL DEFAULT NULL AFTER kode_hutang`
    );
    await pool.query(
      `ALTER TABLE hutang
       ADD UNIQUE INDEX uq_hutang_transaksi (transaksi_id)`
    );
    await pool.query(
      `ALTER TABLE hutang
       ADD CONSTRAINT fk_hutang_transaksi
       FOREIGN KEY (transaksi_id) REFERENCES transaksi(id) ON DELETE RESTRICT`
    );
  }

  // 3. Periksa & perbarui tabel `pemasukan` (tambahkan `transaksi_id` NULLABLE)
  const [pemCols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'pemasukan'`
  );
  const pemColSet = new Set(pemCols.map((c) => c.COLUMN_NAME.toLowerCase()));

  if (!pemColSet.has("transaksi_id")) {
    await pool.query(
      `ALTER TABLE pemasukan
       ADD COLUMN transaksi_id INT NULL DEFAULT NULL AFTER hutang_id`
    );
    await pool.query(
      `ALTER TABLE pemasukan
       ADD INDEX idx_pemasukan_transaksi (transaksi_id)`
    );
    await pool.query(
      `ALTER TABLE pemasukan
       ADD CONSTRAINT fk_pemasukan_transaksi
       FOREIGN KEY (transaksi_id) REFERENCES transaksi(id) ON DELETE RESTRICT`
    );
  }
}

if (require.main === module) {
  (async () => {
    try {
      console.log("Menjalankan migrasi QRIS Mitra & Integrasi Buku Hutang...");
      await migrateQrisAndHutangSchema(db);
      const [tCols] = await db.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'transaksi'
         AND COLUMN_NAME IN ('metode_pembayaran','status_pembayaran','nama_pelanggan','catatan_pembayaran','dikonfirmasi_oleh','waktu_konfirmasi')`
      );
      const [hCols] = await db.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hutang'
         AND COLUMN_NAME = 'transaksi_id'`
      );
      const [pCols] = await db.query(
        `SELECT COLUMN_NAME, COLUMN_TYPE FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'pemasukan'
         AND COLUMN_NAME = 'transaksi_id'`
      );
      console.log("transaksi:", tCols);
      console.log("hutang:", hCols);
      console.log("pemasukan:", pCols);
      console.log("Migrasi selesai dengan sukses tanpa menghapus data lama.");
    } catch (err) {
      console.error("Gagal migrasi:", err.message);
      process.exitCode = 1;
    } finally {
      await db.end();
    }
  })();
}

module.exports = { migrateQrisAndHutangSchema };

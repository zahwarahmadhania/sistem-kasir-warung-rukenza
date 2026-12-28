const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../../.env") });
const db = require("../config/database");

/**
 * Migrasi aman untuk fitur Pengembalian Barang (Refund) Warung Rukenza:
 * 1. Menambahkan kolom `status_pengembalian` pada tabel `transaksi` (tanpa menghapus data lama).
 * 2. Membuat tabel `pengembalian` (header refund terhubung ke `transaksi` dan `users`).
 * 3. Membuat tabel `detail_pengembalian` (rincian item yang dikembalikan terhubung ke `pengembalian`, `transaksi`, dan `barang`).
 */
async function migratePengembalianSchema(pool = db) {
  // 1. Pastikan kolom `status_pengembalian` tersedia pada tabel `transaksi`
  const [trxCols] = await pool.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'transaksi'`
  );
  const trxColSet = new Set(trxCols.map((c) => c.COLUMN_NAME.toLowerCase()));

  if (!trxColSet.has("status_pengembalian")) {
    await pool.query(
      `ALTER TABLE transaksi
       ADD COLUMN status_pengembalian ENUM('tidak_ada', 'dikembalikan_sebagian', 'dikembalikan')
       NOT NULL DEFAULT 'tidak_ada' AFTER status_pembayaran`
    );
  }

  // 2. Buat tabel `pengembalian` jika belum ada
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pengembalian (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      kode_pengembalian VARCHAR(50) NOT NULL UNIQUE,
      transaksi_id INT NOT NULL,
      kode_transaksi VARCHAR(50) NOT NULL,
      user_id INT NOT NULL,
      total_refund DECIMAL(12, 2) NOT NULL,
      total_qty_dikembalikan INT NOT NULL,
      jenis_pengembalian ENUM('sebagian', 'penuh') NOT NULL,
      metode_pembayaran_asli ENUM('tunai', 'transfer', 'qris') NOT NULL,
      metode_pengembalian ENUM('tunai', 'transfer', 'qris_manual') NOT NULL DEFAULT 'tunai',
      status_refund ENUM('selesai', 'manual_tercatat') NOT NULL DEFAULT 'selesai',
      catatan_midtrans VARCHAR(255) NULL DEFAULT NULL,
      alasan VARCHAR(300) NOT NULL,
      tanggal_pengembalian TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_pengembalian_transaksi (transaksi_id),
      INDEX idx_pengembalian_user (user_id),
      INDEX idx_pengembalian_tanggal (tanggal_pengembalian),
      CONSTRAINT fk_pengembalian_transaksi FOREIGN KEY (transaksi_id) REFERENCES transaksi(id) ON DELETE RESTRICT,
      CONSTRAINT fk_pengembalian_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  // 3. Buat tabel `detail_pengembalian` jika belum ada
  await pool.query(`
    CREATE TABLE IF NOT EXISTS detail_pengembalian (
      id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
      pengembalian_id INT NOT NULL,
      transaksi_id INT NOT NULL,
      detail_item_index INT NOT NULL DEFAULT 0,
      barang_id INT NOT NULL,
      kode_barang VARCHAR(30) NULL DEFAULT NULL,
      nama_barang VARCHAR(150) NOT NULL,
      jumlah_dikembalikan INT NOT NULL,
      harga_satuan DECIMAL(12, 2) NOT NULL,
      harga_beli_satuan DECIMAL(12, 2) NULL DEFAULT NULL,
      subtotal_refund DECIMAL(12, 2) NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_detail_pengembalian_header (pengembalian_id),
      INDEX idx_detail_pengembalian_trx (transaksi_id),
      INDEX idx_detail_pengembalian_barang (barang_id),
      CONSTRAINT fk_detail_pengembalian_header FOREIGN KEY (pengembalian_id) REFERENCES pengembalian(id) ON DELETE CASCADE,
      CONSTRAINT fk_detail_pengembalian_trx FOREIGN KEY (transaksi_id) REFERENCES transaksi(id) ON DELETE RESTRICT,
      CONSTRAINT fk_detail_pengembalian_barang FOREIGN KEY (barang_id) REFERENCES barang(id) ON DELETE RESTRICT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

if (require.main === module) {
  (async () => {
    try {
      console.log("Menjalankan migrasi tabel pengembalian & detail_pengembalian...");
      await migratePengembalianSchema(db);
      const [tables] = await db.query("SHOW TABLES");
      console.log(
        "Daftar tabel aktif:",
        tables.map((t) => Object.values(t)[0]).join(", ")
      );
      console.log("Migrasi pengembalian selesai dengan sukses.");
    } catch (err) {
      console.error("Gagal menjalankan migrasi pengembalian:", err.message);
      process.exitCode = 1;
    } finally {
      await db.end();
    }
  })();
}

module.exports = { migratePengembalianSchema };

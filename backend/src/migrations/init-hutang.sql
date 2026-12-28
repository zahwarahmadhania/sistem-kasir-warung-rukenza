-- =============================================================================
-- SKRIP MIGRASI AMAN: TABEL BUKU HUTANG & INTEGRASI TABEL PEMASUKAN
-- =============================================================================
-- Deskripsi:
-- 1. Membuat tabel `hutang` untuk mencatat piutang pelanggan warung.
-- 2. Menggabungkan pencatatan pembayaran/cicilan utang langsung ke tabel
--    `pemasukan` yang sudah tersedia (kolom `hutang_id` & `metode_pembayaran`,
--    dengan `sumber_pemasukan = 'pembayaran_hutang'`) sehingga tidak perlu
--    tabel terpisah `hutang_pembayaran`.
-- =============================================================================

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Penyesuaian aman pada tabel `pemasukan`:
-- - Menambahkan `hutang_id` (NULLABLE, FK ke `hutang.id`)
-- - Menambahkan `metode_pembayaran` (`tunai` | `transfer` | `qris`)
-- - Mengubah `keterangan` menjadi opsional (NULLABLE)
-- Dijalankan otomatis melalui `migrate-hutang.js`.

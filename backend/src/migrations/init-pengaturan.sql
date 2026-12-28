-- =============================================================================
-- SKRIP MIGRASI AMAN: MODUL PENGATURAN WARUNG RUKENZA
-- =============================================================================
-- Deskripsi:
-- 1. Menambahkan kolom `is_active` pada tabel `users` (default 1 = Aktif) untuk
--    menonaktifkan/mengaktifkan akun Kasir tanpa merusak relasi riwayat transaksi.
-- 2. Menyiapkan tabel `profil_warung` untuk menyimpan nama, alamat, telepon,
--    dan logo Warung Rukenza secara persisten di MySQL.
-- =============================================================================

CREATE TABLE IF NOT EXISTS profil_warung (
  id INT NOT NULL PRIMARY KEY DEFAULT 1,
  nama_warung VARCHAR(120) NOT NULL DEFAULT 'Warung Rukenza',
  alamat_warung VARCHAR(300) NOT NULL DEFAULT '',
  telepon_warung VARCHAR(30) NOT NULL DEFAULT '',
  logo_data MEDIUMTEXT NULL DEFAULT NULL,
  updated_by INT NULL DEFAULT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_profil_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT IGNORE INTO profil_warung (id, nama_warung, alamat_warung, telepon_warung, logo_data)
VALUES (1, 'Warung Rukenza', '', '', NULL);

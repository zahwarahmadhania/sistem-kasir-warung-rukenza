-- =============================================================================
-- SKRIP MIGRASI AMAN: TABEL PENGELUARAN WARUNG RUKENZA
-- =============================================================================
-- Deskripsi:
-- Memastikan tabel `pengeluaran` tersedia dan memiliki kolom lengkap untuk
-- pencatatan pengeluaran operasional warung oleh Admin tanpa menghapus tabel
-- atau data lama yang sudah ada.
-- =============================================================================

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
  INDEX idx_pengeluaran_user (user_id),
  INDEX idx_pengeluaran_tanggal (tanggal_pengeluaran),
  INDEX idx_pengeluaran_kategori (kategori),
  CONSTRAINT fk_pengeluaran_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

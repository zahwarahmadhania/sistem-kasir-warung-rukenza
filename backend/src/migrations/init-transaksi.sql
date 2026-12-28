-- =============================================================================
-- SKRIP MIGRASI AMAN: TABEL TRANSAKSI WARUNG RUKENZA (TERGABUNG TANPA DETAIL TERPISAH)
-- =============================================================================
-- Rincian item barang dalam satu transaksi disimpan langsung pada kolom JSON
-- `detail_barang` di dalam tabel `transaksi`.
-- =============================================================================

CREATE TABLE IF NOT EXISTS transaksi (
  id INT AUTO_INCREMENT PRIMARY KEY,
  kode_transaksi VARCHAR(50) NOT NULL UNIQUE,
  user_id INT NOT NULL,
  total DECIMAL(12, 2) NOT NULL DEFAULT 0,
  metode_pembayaran ENUM('tunai', 'transfer', 'qris') NOT NULL DEFAULT 'tunai',
  status_pembayaran ENUM('pending', 'berhasil', 'gagal') NOT NULL DEFAULT 'pending',
  tanggal_transaksi TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  uang_diterima DECIMAL(12, 2) NULL DEFAULT NULL,
  kembalian DECIMAL(12, 2) NULL DEFAULT NULL,
  detail_barang JSON NULL DEFAULT NULL,
  snap_token VARCHAR(255) NULL DEFAULT NULL,
  snap_redirect_url VARCHAR(500) NULL DEFAULT NULL,
  midtrans_transaction_id VARCHAR(100) NULL DEFAULT NULL,
  midtrans_payment_type VARCHAR(50) NULL DEFAULT NULL,
  midtrans_status VARCHAR(50) NULL DEFAULT NULL,
  stok_dikurangi TINYINT(1) NOT NULL DEFAULT 0,
  INDEX idx_transaksi_user (user_id),
  INDEX idx_transaksi_tanggal (tanggal_transaksi),
  CONSTRAINT fk_transaksi_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

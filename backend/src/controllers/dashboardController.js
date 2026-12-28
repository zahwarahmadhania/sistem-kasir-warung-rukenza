const db = require("../config/database");
const { verifyAuth } = require("./authController");

// Helper untuk memeriksa keberadaan tabel di database MySQL aktif
async function checkTableExists(tableName) {
  try {
    const [rows] = await db.query(
      `SELECT TABLE_NAME
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE()
         AND LOWER(TABLE_NAME) = LOWER(?)
       LIMIT 1`,
      [tableName]
    );

    return rows.length > 0;
  } catch (error) {
    console.error(`Gagal memeriksa tabel '${tableName}':`, error.message);
    return false;
  }
}

// =============================================================================
// GET /api/dashboard/admin — Controller Dashboard Admin (Hanya Role 'admin')
// =============================================================================
async function getAdminDashboard(req, res) {
  try {
    // 1. Verifikasi JWT & pengguna di MySQL
    const user = await verifyAuth(req);

    // 2. Otorisasi role: hanya admin
    if (user.role !== "admin") {
      res.writeHead(403, {
        "Content-Type": "application/json; charset=utf-8",
      });

      return res.end(
        JSON.stringify({
          message:
            "Akses ditolak. Halaman dashboard admin hanya untuk administrator.",
        })
      );
    }

    // 3. Query Total Jenis Barang & Total Stok dari tabel 'barang'
    const [barangSummary] = await db.query(`
      SELECT
        COUNT(*) AS total_jenis,
        COALESCE(SUM(stok), 0) AS total_stok
      FROM barang
    `);

    const totalJenisBarang = Number(barangSummary[0]?.total_jenis || 0);
    const totalStokBarang = Number(barangSummary[0]?.total_stok || 0);

    // 4. Query Barang dengan Stok Menipis (stok <= 5)
    const [stokMenipisRows] = await db.query(`
      SELECT
        id, kode_barang, nama_barang, kategori,
        harga_beli, harga_jual, stok
      FROM barang
      WHERE stok <= 5
      ORDER BY stok ASC, nama_barang ASC
      LIMIT 10
    `);

    const [countMenipis] = await db.query(`
      SELECT COUNT(*) AS total_menipis
      FROM barang
      WHERE stok <= 5
    `);
    const stokMenipisCount = Number(countMenipis[0]?.total_menipis || 0);

    // 5. Query Ringkasan Transaksi & Transaksi Terbaru sesuai skema aktual:
    //    id, kode_transaksi, user_id, total, metode_pembayaran, status_pembayaran, tanggal_transaksi
    const hasTransaksiTable = await checkTableExists("transaksi");
    const hasPengeluaranTable = await checkTableExists("pengeluaran");
    const hasPemasukanTable = await checkTableExists("pemasukan");

    let totalTransaksiBerhasil = 0;
    let totalPenjualan = 0;
    let transaksiTerbaru = [];

    if (hasTransaksiTable) {
      // Hitung total transaksi berhasil dan total penjualan dari kolom 'total'
      const [trxSummary] = await db.query(`
        SELECT
          COUNT(*) AS total_trx,
          COALESCE(SUM(total), 0) AS total_nominal
        FROM transaksi
        WHERE status_pembayaran = 'berhasil'
      `);

      totalTransaksiBerhasil = Number(trxSummary[0]?.total_trx || 0);
      totalPenjualan = Number(trxSummary[0]?.total_nominal || 0);

      // Ambil 5 transaksi terbaru dengan nama kolom aktual + alias kompatibilitas frontend
      const [latestTrx] = await db.query(`
        SELECT
          t.id,
          t.kode_transaksi,
          t.kode_transaksi AS no_transaksi,
          t.user_id,
          t.total,
          t.total AS total_harga,
          t.metode_pembayaran,
          t.status_pembayaran,
          t.tanggal_transaksi,
          t.tanggal_transaksi AS created_at,
          COALESCE(u.nama, u.username, 'Kasir') AS nama_kasir
        FROM transaksi t
        LEFT JOIN users u ON t.user_id = u.id
        ORDER BY t.tanggal_transaksi DESC, t.id DESC
        LIMIT 5
      `);

      transaksiTerbaru = latestTrx;
    }

    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
    });

    return res.end(
      JSON.stringify({
        message: "Data dashboard admin berhasil diambil.",
        data: {
          admin: {
            id: user.id,
            nama: user.nama,
            username: user.username,
            role: user.role,
          },
          ringkasan: {
            total_jenis_barang: totalJenisBarang,
            total_stok_barang: totalStokBarang,
            stok_menipis_count: stokMenipisCount,
            total_transaksi: totalTransaksiBerhasil,
            total_transaksi_berhasil: totalTransaksiBerhasil,
            total_pendapatan: totalPenjualan,
            total_penjualan: totalPenjualan,
            modul_transaksi_tersedia: hasTransaksiTable,
          },
          barang_stok_menipis: stokMenipisRows,
          transaksi_terbaru: transaksiTerbaru,
          modul_status: {
            barang: true,
            transaksi: hasTransaksiTable,
            pemasukan: hasPemasukanTable,
            pengeluaran: hasPengeluaranTable,
            laporan: hasTransaksiTable && hasPengeluaranTable,
          },
        },
      })
    );
  } catch (error) {
    const status = error.statusCode || 500;

    console.error("Kesalahan getAdminDashboard:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });

      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan saat memuat dashboard admin."
              : error.message,
        })
      );
    }
  }
}

// =============================================================================
// GET /api/dashboard/kasir — Controller Dashboard Kasir (Role 'kasir' & 'admin')
// =============================================================================
async function getKasirDashboard(req, res) {
  try {
    // 1. Verifikasi JWT & pengguna di MySQL
    const user = await verifyAuth(req);

    // 2. Otorisasi role: kasir atau admin
    if (!["kasir", "admin"].includes(user.role)) {
      res.writeHead(403, {
        "Content-Type": "application/json; charset=utf-8",
      });

      return res.end(
        JSON.stringify({
          message:
            "Akses ditolak. Peran Anda tidak diizinkan mengakses dashboard kasir.",
        })
      );
    }

    // 3. Query barang tersedia (TANPA harga_beli agar rahasia kulak terjaga)
    const [barangTersedia] = await db.query(`
      SELECT
        id, kode_barang, nama_barang,
        kategori, harga_jual, stok
      FROM barang
      WHERE stok > 0
      ORDER BY nama_barang ASC
    `);

    // 4. Query ringkasan transaksi kasir hari ini & riwayat transaksi kasir
    //    menggunakan kolom aktual: user_id, total, tanggal_transaksi, kode_transaksi, status_pembayaran
    const hasTransaksiTable = await checkTableExists("transaksi");

    let totalTransaksiHariIni = 0;
    let totalPenjualanHariIni = 0;
    let rataRataTransaksiHariIni = 0;
    let riwayatKasir = [];

    if (hasTransaksiTable) {
      const [summaryHariIni] = await db.query(
        `
          SELECT
            COUNT(*) AS total_trx,
            COALESCE(SUM(total), 0) AS total_kas
          FROM transaksi
          WHERE user_id = ?
            AND DATE(tanggal_transaksi) = CURDATE()
            AND status_pembayaran = 'berhasil'
        `,
        [user.id]
      );

      totalTransaksiHariIni = Number(summaryHariIni[0]?.total_trx || 0);
      totalPenjualanHariIni = Number(summaryHariIni[0]?.total_kas || 0);
      rataRataTransaksiHariIni =
        totalTransaksiHariIni > 0
          ? Math.round(totalPenjualanHariIni / totalTransaksiHariIni)
          : 0;

      // Riwayat 5 transaksi terbaru milik kasir yang sedang login
      const [riwayatRows] = await db.query(
        `
          SELECT
            id,
            kode_transaksi,
            kode_transaksi AS no_transaksi,
            user_id,
            total,
            total AS total_harga,
            metode_pembayaran,
            status_pembayaran,
            tanggal_transaksi,
            tanggal_transaksi AS created_at
          FROM transaksi
          WHERE user_id = ?
          ORDER BY tanggal_transaksi DESC, id DESC
          LIMIT 5
        `,
        [user.id]
      );

      riwayatKasir = riwayatRows;
    }

    res.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
    });

    return res.end(
      JSON.stringify({
        message: "Data dashboard kasir berhasil diambil.",
        data: {
          kasir: {
            id: user.id,
            nama: user.nama,
            username: user.username,
            role: user.role,
          },
          ringkasan_hari_ini: {
            total_transaksi: totalTransaksiHariIni,
            total_transaksi_berhasil: totalTransaksiHariIni,
            total_kas_diterima: totalPenjualanHariIni,
            total_penjualan_hari_ini: totalPenjualanHariIni,
            rata_rata_transaksi: rataRataTransaksiHariIni,
            modul_transaksi_tersedia: hasTransaksiTable,
          },
          barang_tersedia: barangTersedia,
          total_barang_tersedia: barangTersedia.length,
          riwayat_transaksi: riwayatKasir,
        },
      })
    );
  } catch (error) {
    const status = error.statusCode || 500;

    console.error("Kesalahan getKasirDashboard:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });

      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan saat memuat dashboard kasir."
              : error.message,
        })
      );
    }
  }
}

module.exports = {
  getAdminDashboard,
  getKasirDashboard,
  checkTableExists,
};

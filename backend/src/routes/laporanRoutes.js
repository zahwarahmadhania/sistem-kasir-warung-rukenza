const laporanController = require("../controllers/laporanController");
const { verifyAuth } = require("../controllers/authController");

function extractQueryObject(reqUrl) {
  const parsed = new URL(reqUrl, "http://localhost:3000");
  return {
    preset: parsed.searchParams.get("preset") || "",
    start_date: parsed.searchParams.get("start_date") || "",
    end_date: parsed.searchParams.get("end_date") || "",
    status: parsed.searchParams.get("status") || "",
    metode: parsed.searchParams.get("metode") || "",
    kategori: parsed.searchParams.get("kategori") || "",
    search: parsed.searchParams.get("search") || "",
  };
}

async function handleLaporan(req, res, pathname) {
  try {
    const isLaporanRoute =
      pathname === "/api/laporan" || pathname.startsWith("/api/laporan/");

    if (!isLaporanRoute) {
      return false;
    }

    // 1. Wajib terotentikasi JWT
    const user = await verifyAuth(req);

    // 2. Otorisasi ketat: Seluruh endpoint Laporan Usaha HANYA boleh diakses oleh Admin
    if (user.role !== "admin") {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message:
            "Akses ditolak. Hanya administrator yang dapat mengakses laporan usaha.",
        })
      );
    }

    if (req.method !== "GET") {
      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Metode HTTP tidak didukung pada endpoint laporan ini.",
        })
      );
    }

    const query = extractQueryObject(req.url);

    // GET /api/laporan/ringkasan (atau GET /api/laporan)
    if (
      pathname === "/api/laporan/ringkasan" ||
      pathname === "/api/laporan"
    ) {
      const result = await laporanController.getRingkasanLaporan(query);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Ringkasan laporan usaha berhasil diambil.",
          periode: result.periode,
          data: result.ringkasan,
        })
      );
    }

    // GET /api/laporan/penjualan
    if (pathname === "/api/laporan/penjualan") {
      const result = await laporanController.getLaporanPenjualan(query);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Laporan penjualan berhasil diambil.",
          periode: result.periode,
          data: result.penjualan,
          rekap: result.rekap_terfilter,
        })
      );
    }

    // GET /api/laporan/pengeluaran
    if (pathname === "/api/laporan/pengeluaran") {
      const result = await laporanController.getLaporanPengeluaran(query);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Laporan pengeluaran berhasil diambil.",
          periode: result.periode,
          data: result.pengeluaran,
          rekap: result.rekap_terfilter,
        })
      );
    }

    // GET /api/laporan/pengembalian
    if (pathname === "/api/laporan/pengembalian") {
      const result = await laporanController.getLaporanPengembalian(query);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Laporan pengembalian barang berhasil diambil.",
          periode: result.periode,
          data: result.pengembalian,
          rekap: result.rekap_terfilter,
        })
      );
    }

    // GET /api/laporan/grafik
    if (pathname === "/api/laporan/grafik") {
      const result = await laporanController.getGrafikLaporan(query);
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Data grafik laporan berhasil diambil.",
          periode: result.periode,
          data: {
            penjualan_harian: result.penjualan_harian,
            pemasukan_vs_pengeluaran: result.pemasukan_vs_pengeluaran,
            penjualan_bulanan: result.penjualan_bulanan,
            distribusi_pengeluaran_kategori:
              result.distribusi_pengeluaran_kategori,
          },
        })
      );
    }

    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({
        message: "Sub-endpoint laporan tidak ditemukan.",
      })
    );
  } catch (error) {
    const status = error.statusCode || 500;
    console.error("Kesalahan handleLaporan:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan pada server saat menyusun laporan usaha."
              : error.message,
        })
      );
    }
  }
}

module.exports = handleLaporan;

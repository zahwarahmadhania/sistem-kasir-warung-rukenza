const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const http = require("node:http");
const handleBarang = require("./routes/barangRoutes");
const handleAuth = require("./routes/authRoutes");
const handleDashboard = require("./routes/dashboardRoutes");
const handleTransaksi = require("./routes/transaksiRoutes");
const handlePengeluaran = require("./routes/pengeluaranRoutes");
const handleLaporan = require("./routes/laporanRoutes");
const handlePengaturan = require("./routes/pengaturanRoutes");
const handleHutang = require("./routes/hutangRoutes");
const handlePengembalian = require("./routes/pengembalianRoutes");

const PORT = process.env.PORT || 3000;

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const allowedOrigin =
    origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ? origin
      : "http://localhost:5173";

  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  res.setHeader("Vary", "Origin");
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  const pathname = new URL(
    req.url,
    `http://localhost:${PORT}`
  ).pathname;

  if (pathname === "/" && req.method === "GET") {
    res.writeHead(200);
    return res.end(
      JSON.stringify({
        message: "Backend Warung Rukenza berhasil berjalan!",
      })
    );
  }

  try {
    // Endpoint autentikasi
    if (pathname === "/api/login" || pathname === "/api/auth/me") {
      await handleAuth(req, res, pathname);
      return;
    }

    // Endpoint dashboard terproteksi (Admin & Kasir)
    if (
      pathname === "/api/dashboard/admin" ||
      pathname === "/api/dashboard/kasir"
    ) {
      const handled = await handleDashboard(req, res, pathname);
      if (handled !== false) {
        return;
      }
    }

    // Endpoint barang: GET, POST, PUT, DELETE
    if (
      pathname === "/api/barang" ||
      pathname.startsWith("/api/barang/")
    ) {
      const handled = await handleBarang(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    // Endpoint transaksi POS & informasi pembayaran QRIS Mitra
    if (
      pathname === "/api/transaksi" ||
      pathname.startsWith("/api/transaksi/") ||
      pathname.startsWith("/api/pembayaran/")
    ) {
      const handled = await handleTransaksi(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    // Endpoint pengelolaan pengeluaran operasional warung (Khusus Admin)
    if (
      pathname === "/api/pengeluaran" ||
      pathname.startsWith("/api/pengeluaran/")
    ) {
      const handled = await handlePengeluaran(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    // Endpoint laporan usaha & analitik keuangan warung (Khusus Admin)
    if (
      pathname === "/api/laporan" ||
      pathname.startsWith("/api/laporan/")
    ) {
      const handled = await handleLaporan(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    // Endpoint pengaturan profil warung, akun pribadi, manajemen kasir, & info sistem/pembayaran
    if (
      pathname === "/api/pengaturan" ||
      pathname.startsWith("/api/pengaturan/")
    ) {
      const handled = await handlePengaturan(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    // Endpoint Buku Hutang & Cicilan Pelanggan (Admin & Kasir dengan RBAC)
    if (
      pathname === "/api/hutang" ||
      pathname.startsWith("/api/hutang/")
    ) {
      const handled = await handleHutang(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    // Endpoint Pengembalian Barang / Refund (Admin & Kasir dengan RBAC)
    if (
      pathname === "/api/pengembalian" ||
      pathname.startsWith("/api/pengembalian/")
    ) {
      const handled = await handlePengembalian(req, res, pathname);

      if (handled !== false) {
        return;
      }
    }

    res.writeHead(404);
    res.end(
      JSON.stringify({
        message: "Endpoint tidak ditemukan",
      })
    );
  } catch (error) {
    console.error("Kesalahan server:", error.message);

    if (!res.headersSent) {
      res.writeHead(500);
      res.end(
        JSON.stringify({
          message: "Terjadi kesalahan pada server.",
        })
      );
    }
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(
      `Port ${PORT} sudah digunakan oleh proses lain. Pastikan proses backend sebelumnya telah dihentikan.`
    );
  } else {
    console.error("Kesalahan server:", error.message);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  console.log(`Backend berjalan di http://localhost:${PORT}`);
});

const transaksiController = require("../controllers/transaksiController");
const { verifyAuth } = require("../controllers/authController");

async function readBody(req) {
  let body = "";

  for await (const chunk of req) {
    body += chunk;

    if (body.length > 1_000_000) {
      const error = new Error("Ukuran data permintaan terlalu besar");
      error.statusCode = 413;
      throw error;
    }
  }

  if (!body.trim()) {
    return {};
  }

  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Format data JSON tidak valid");
    error.statusCode = 400;
    throw error;
  }
}

async function handleTransaksi(req, res, pathname) {
  try {
    const isTransaksiRoute =
      pathname === "/api/transaksi" ||
      pathname.startsWith("/api/transaksi/") ||
      pathname === "/api/pembayaran/qris-info";

    if (!isTransaksiRoute) {
      return false;
    }

    // Semua endpoint wajib terotentikasi JWT (Role: kasir atau admin)
    const user = await verifyAuth(req);
    if (!["kasir", "admin"].includes(user.role)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Akses ditolak. Peran pengguna tidak diizinkan.",
        })
      );
    }

    // GET /api/pembayaran/qris-info — Informasi QRIS Mitra Warung Rukenza (tanpa Midtrans)
    if (pathname === "/api/pembayaran/qris-info" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Informasi QRIS Mitra Warung Rukenza berhasil diambil",
          data: transaksiController.getQrisMitraConfig(),
        })
      );
    }

    // POST / PATCH /api/transaksi/:id/konfirmasi-pembayaran — Konfirmasi pembayaran QRIS Mitra / Transfer oleh Kasir
    const konfirmasiMatch = pathname.match(
      /^\/api\/transaksi\/(\d+)\/konfirmasi-pembayaran$/
    );
    if (konfirmasiMatch && ["POST", "PATCH"].includes(req.method)) {
      const id = Number(konfirmasiMatch[1]);
      const payload = await readBody(req);
      const result = await transaksiController.confirmManualPayment(
        user,
        id,
        payload
      );

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: result.message,
          idempotent: result.idempotent,
          data: result.data,
        })
      );
    }

    const requestUrl = new URL(req.url, "http://localhost:3000");

    // GET /api/transaksi — Daftar riwayat transaksi (Admin semua, Kasir milik sendiri)
    if (pathname === "/api/transaksi" && req.method === "GET") {
      const filters = {
        search: requestUrl.searchParams.get("search") || "",
        status: requestUrl.searchParams.get("status") || "",
        metode: requestUrl.searchParams.get("metode") || "",
        tanggal: requestUrl.searchParams.get("tanggal") || "",
      };

      const result = await transaksiController.getAllTransaksi(user, filters);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Riwayat transaksi berhasil diambil",
          data: result.transaksi,
          ringkasan: result.ringkasan,
        })
      );
    }

    // POST /api/transaksi — Simpan transaksi POS baru (Tunai, QRIS Mitra, Transfer, atau Hutang)
    if (pathname === "/api/transaksi" && req.method === "POST") {
      const payload = await readBody(req);
      const created = await transaksiController.createTransaksi(user, payload);

      let responseMsg =
        "Transaksi berhasil disimpan dan stok barang telah diperbarui.";
      if (created.metode_pembayaran === "hutang") {
        responseMsg =
          "Transaksi hutang berhasil dicatat dengan status pending, terhubung ke Buku Hutang, dan stok barang telah dikurangi.";
      } else if (created.status_pembayaran === "pending") {
        responseMsg =
          "Transaksi tersimpan dengan status pending. Silakan konfirmasi pembayaran setelah dana diterima.";
      }

      res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: responseMsg,
          data: created,
        })
      );
    }

    // GET / DELETE /api/transaksi/:id
    const match = pathname.match(/^\/api\/transaksi\/(\d+)$/);
    if (match) {
      const id = Number(match[1]);
      if (id <= 0) {
        res.writeHead(400, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "ID transaksi tidak valid" })
        );
      }

      if (req.method === "GET") {
        const trx = await transaksiController.getTransaksiById(user, id);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Detail transaksi berhasil diambil",
            data: trx,
          })
        );
      }

      if (req.method === "DELETE") {
        const result = await transaksiController.deleteTransaksi(user, id);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: result.message,
            stok_sebelumnya_dikurangi: result.stok_sebelumnya_dikurangi,
            total_qty_dikembalikan: result.total_qty_dikembalikan,
            restored_items: result.restored_items,
            data: result.data,
          })
        );
      }
    }

    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({
        message: "Metode HTTP tidak didukung pada endpoint transaksi ini.",
      })
    );
  } catch (error) {
    const status = error.statusCode || 500;
    console.error("Kesalahan handleTransaksi:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan pada server saat memproses transaksi."
              : error.message,
        })
      );
    }
  }
}

module.exports = handleTransaksi;

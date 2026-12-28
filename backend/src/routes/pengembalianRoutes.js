const pengembalianController = require("../controllers/pengembalianController");
const { verifyAuth } = require("../controllers/authController");

async function readBody(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 500_000) {
      const error = new Error("Ukuran data permintaan terlalu besar.");
      error.statusCode = 413;
      throw error;
    }
  }
  if (!body.trim()) return {};
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Format data JSON tidak valid.");
    error.statusCode = 400;
    throw error;
  }
}

async function handlePengembalian(req, res, pathname) {
  try {
    const isRoute =
      pathname === "/api/pengembalian" ||
      pathname.startsWith("/api/pengembalian/");
    if (!isRoute) return false;

    const user = await verifyAuth(req);
    if (!["admin", "kasir"].includes(user.role)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Akses ditolak. Peran pengguna tidak diizinkan.",
        })
      );
    }

    const requestUrl = new URL(req.url, "http://localhost:3000");

    // GET /api/pengembalian — Riwayat pengembalian barang
    if (pathname === "/api/pengembalian" && req.method === "GET") {
      const filters = {
        search: requestUrl.searchParams.get("search") || "",
      };
      const data = await pengembalianController.getAllPengembalian(
        user,
        filters
      );
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Data pengembalian barang berhasil diambil.",
          data,
        })
      );
    }

    // POST /api/pengembalian — Proses pengembalian barang baru
    if (pathname === "/api/pengembalian" && req.method === "POST") {
      const payload = await readBody(req);
      const transaksiId = Number(payload.transaksi_id);
      if (!Number.isInteger(transaksiId) || transaksiId <= 0) {
        res.writeHead(400, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "ID transaksi wajib disertakan." })
        );
      }

      const result = await pengembalianController.createPengembalian(
        user,
        transaksiId,
        payload
      );

      res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message:
            result.transaksi_refund_info.status_pengembalian === "dikembalikan"
              ? "Pengembalian seluruh barang berhasil diproses dan stok telah ditambahkan kembali."
              : "Pengembalian sebagian barang berhasil diproses dan stok telah ditambahkan kembali.",
          data: result.pengembalian,
          transaksi: result.transaksi_refund_info,
        })
      );
    }

    // GET /api/pengembalian/transaksi/:id — Info & riwayat refund satu transaksi
    const trxInfoMatch = pathname.match(
      /^\/api\/pengembalian\/transaksi\/(\d+)$/
    );
    if (trxInfoMatch) {
      const transaksiId = Number(trxInfoMatch[1]);
      if (req.method === "GET") {
        const info = await pengembalianController.getRefundInfoForTransaksi(
          user,
          transaksiId
        );
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Informasi pengembalian transaksi berhasil diambil.",
            data: info,
          })
        );
      }

      if (req.method === "POST") {
        const payload = await readBody(req);
        const result = await pengembalianController.createPengembalian(
          user,
          transaksiId,
          payload
        );
        res.writeHead(201, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message:
              result.transaksi_refund_info.status_pengembalian === "dikembalikan"
                ? "Pengembalian seluruh barang berhasil diproses dan stok telah ditambahkan kembali."
                : "Pengembalian sebagian barang berhasil diproses dan stok telah ditambahkan kembali.",
            data: result.pengembalian,
            transaksi: result.transaksi_refund_info,
          })
        );
      }
    }

    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({ message: "Endpoint pengembalian tidak ditemukan." })
    );
  } catch (error) {
    const status = error.statusCode || 500;
    console.error("Kesalahan handlePengembalian:", error.message);
    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan pada server saat memproses pengembalian barang."
              : error.message,
        })
      );
    }
  }
}

module.exports = handlePengembalian;

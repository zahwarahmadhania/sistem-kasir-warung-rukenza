const pengeluaranController = require("../controllers/pengeluaranController");
const { verifyAuth } = require("../controllers/authController");

async function readBody(req) {
  let body = "";

  for await (const chunk of req) {
    body += chunk;

    if (body.length > 1_000_000) {
      const error = new Error("Ukuran data permintaan terlalu besar.");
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
    const error = new Error("Format data JSON tidak valid.");
    error.statusCode = 400;
    throw error;
  }
}

async function handlePengeluaran(req, res, pathname) {
  try {
    const isPengeluaranRoute =
      pathname === "/api/pengeluaran" ||
      pathname.startsWith("/api/pengeluaran/");

    if (!isPengeluaranRoute) {
      return false;
    }

    // 1. Wajib terotentikasi dengan JWT yang valid
    const user = await verifyAuth(req);

    // 2. Otorisasi ketat: Seluruh endpoint Pengeluaran HANYA untuk role Admin
    if (user.role !== "admin") {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message:
            "Akses ditolak. Hanya administrator yang dapat mengakses data pengeluaran.",
        })
      );
    }

    // GET /api/pengeluaran/ringkasan — Ringkasan pengeluaran hari ini, bulan ini, & total transaksi
    if (pathname === "/api/pengeluaran/ringkasan") {
      if (req.method !== "GET") {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Metode HTTP tidak didukung pada endpoint ringkasan ini.",
          })
        );
      }

      const ringkasan = await pengeluaranController.getRingkasanPengeluaran();

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Ringkasan pengeluaran berhasil diambil.",
          data: ringkasan,
        })
      );
    }

    // GET /api/pengeluaran — Daftar seluruh pengeluaran (mendukung query filter search, kategori, tanggal)
    if (pathname === "/api/pengeluaran" && req.method === "GET") {
      const requestUrl = new URL(req.url, "http://localhost:3000");
      const filters = {
        search: requestUrl.searchParams.get("search") || "",
        kategori: requestUrl.searchParams.get("kategori") || "",
        tanggal: requestUrl.searchParams.get("tanggal") || "",
      };

      const result = await pengeluaranController.getAllPengeluaran(filters);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Data pengeluaran berhasil diambil.",
          data: result.pengeluaran,
          ringkasan: result.ringkasan,
        })
      );
    }

    // POST /api/pengeluaran — Tambah catatan pengeluaran baru
    if (pathname === "/api/pengeluaran" && req.method === "POST") {
      const payload = await readBody(req);
      const created = await pengeluaranController.createPengeluaran(
        user,
        payload
      );

      res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Pengeluaran baru berhasil dicatat.",
          data: created,
        })
      );
    }

    // Endpoint berbasis ID: /api/pengeluaran/:id
    const match = pathname.match(/^\/api\/pengeluaran\/(\d+)$/);
    if (match) {
      const id = Number(match[1]);

      if (id <= 0) {
        res.writeHead(400, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "ID pengeluaran tidak valid." })
        );
      }

      // GET /api/pengeluaran/:id
      if (req.method === "GET") {
        const item = await pengeluaranController.getPengeluaranById(id);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Detail pengeluaran berhasil diambil.",
            data: item,
          })
        );
      }

      // PUT /api/pengeluaran/:id
      if (req.method === "PUT") {
        const payload = await readBody(req);
        const updated = await pengeluaranController.updatePengeluaran(
          id,
          payload
        );
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Data pengeluaran berhasil diperbarui.",
            data: updated,
          })
        );
      }

      // DELETE /api/pengeluaran/:id
      if (req.method === "DELETE") {
        await pengeluaranController.deletePengeluaran(id);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Data pengeluaran berhasil dihapus.",
            data: { id },
          })
        );
      }

      res.writeHead(405, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message: "Metode HTTP tidak didukung pada endpoint ini.",
        })
      );
    }

    // Sub-path tidak valid di bawah /api/pengeluaran/...
    if (pathname.startsWith("/api/pengeluaran/")) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Format parameter endpoint pengeluaran tidak valid.",
        })
      );
    }

    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({
        message: "Metode HTTP tidak didukung pada endpoint pengeluaran ini.",
      })
    );
  } catch (error) {
    const status = error.statusCode || 500;
    console.error("Kesalahan handlePengeluaran:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan pada server saat memproses pengeluaran."
              : error.message,
        })
      );
    }
  }
}

module.exports = handlePengeluaran;

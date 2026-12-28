const hutangController = require("../controllers/hutangController");
const { verifyAuth } = require("../controllers/authController");

async function readBody(req) {
  let body = "";
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += Buffer.byteLength(chunk);
    if (totalBytes > 200_000) {
      const error = new Error("Ukuran data permintaan terlalu besar.");
      error.statusCode = 413;
      throw error;
    }
    body += chunk;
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

async function handleHutang(req, res, pathname) {
  try {
    const isHutangRoute =
      pathname === "/api/hutang" || pathname.startsWith("/api/hutang/");

    if (!isHutangRoute) {
      return false;
    }

    // 1. Wajib terotentikasi JWT & aktif di MySQL (Role: admin atau kasir)
    const user = await verifyAuth(req);
    if (!["admin", "kasir"].includes(user.role)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Akses ditolak. Peran pengguna tidak diizinkan.",
        })
      );
    }

    // GET /api/hutang/ringkasan (Admin & Kasir)
    if (pathname === "/api/hutang/ringkasan") {
      if (req.method !== "GET") {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "Metode HTTP tidak didukung." })
        );
      }
      const ringkasan = await hutangController.getRingkasanHutang();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Ringkasan piutang berhasil diambil.",
          data: ringkasan,
        })
      );
    }

    // GET & POST /api/hutang (Admin & Kasir)
    if (pathname === "/api/hutang") {
      if (req.method === "GET") {
        const parsed = new URL(req.url, "http://localhost:3000");
        const filters = {
          search: parsed.searchParams.get("search") || "",
          status: parsed.searchParams.get("status") || "",
          tanggal: parsed.searchParams.get("tanggal") || "",
        };
        const result = await hutangController.getAllHutang(filters);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Daftar buku hutang berhasil diambil.",
            data: result.hutang,
            ringkasan: result.ringkasan,
          })
        );
      }

      if (req.method === "POST") {
        const payload = await readBody(req);
        const created = await hutangController.createHutang(user, payload);
        res.writeHead(201, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Catatan utang pelanggan berhasil ditambahkan.",
            data: created,
          })
        );
      }

      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({ message: "Metode HTTP tidak didukung." })
      );
    }

    // PATCH /api/hutang/:id/batal — KHUSUS ADMIN
    const cancelMatch = pathname.match(/^\/api\/hutang\/(\d+)\/batal$/);
    if (cancelMatch) {
      if (user.role !== "admin") {
        res.writeHead(403, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message:
              "Akses ditolak. Hanya administrator yang dapat membatalkan data utang.",
          })
        );
      }

      if (!["PATCH", "POST"].includes(req.method)) {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Gunakan metode PATCH untuk membatalkan utang.",
          })
        );
      }

      const id = Number(cancelMatch[1]);
      const payload = await readBody(req);
      const updated = await hutangController.cancelHutangByAdmin(
        user,
        id,
        payload
      );

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: `Utang "${updated.kode_hutang}" berhasil dibatalkan.`,
          data: updated,
        })
      );
    }

    // GET & POST /api/hutang/:id/pembayaran — Admin & Kasir (Tidak ada PUT/DELETE pembayaran)
    const payMatch = pathname.match(/^\/api\/hutang\/(\d+)\/pembayaran$/);
    if (payMatch) {
      const id = Number(payMatch[1]);

      if (req.method === "GET") {
        const detail = await hutangController.getHutangById(id);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Riwayat pembayaran utang berhasil diambil.",
            data: detail.riwayat_pembayaran,
          })
        );
      }

      if (req.method === "POST") {
        const payload = await readBody(req);
        const updated = await hutangController.recordPembayaranHutang(
          user,
          id,
          payload
        );
        res.writeHead(201, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message:
              updated.status === "lunas"
                ? "Pembayaran berhasil dicatat. Utang pelanggan kini LUNAS!"
                : "Pembayaran cicilan utang berhasil dicatat.",
            data: updated,
          })
        );
      }

      // Tolak mutasi/penghapusan riwayat pembayaran (403 untuk Kasir, 405 untuk Admin)
      if (user.role !== "admin") {
        res.writeHead(403, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message:
              "Akses ditolak. Kasir tidak diperbolehkan mengubah atau menghapus riwayat pembayaran.",
          })
        );
      }

      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message:
            "Riwayat pembayaran bersifat audit permanen dan tidak dapat diubah atau dihapus.",
        })
      );
    }

    // Cegah akses manipulasi pembayaran spesifik (/api/hutang/:id/pembayaran/:payId)
    if (/^\/api\/hutang\/\d+\/pembayaran\/\d+$/.test(pathname)) {
      res.writeHead(user.role !== "admin" ? 403 : 405, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message:
            "Data pembayaran yang sudah tercatat tidak dapat diubah atau dihapus.",
        })
      );
    }

    // GET & PUT /api/hutang/:id (GET = Admin & Kasir, PUT = Admin Only, DELETE = Ditolak)
    const idMatch = pathname.match(/^\/api\/hutang\/(\d+)$/);
    if (idMatch) {
      const id = Number(idMatch[1]);

      if (req.method === "GET") {
        const detail = await hutangController.getHutangById(id);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Detail utang pelanggan berhasil diambil.",
            data: detail,
          })
        );
      }

      if (req.method === "PUT") {
        if (user.role !== "admin") {
          res.writeHead(403, {
            "Content-Type": "application/json; charset=utf-8",
          });
          return res.end(
            JSON.stringify({
              message:
                "Akses ditolak. Hanya administrator yang dapat mengubah data utang.",
            })
          );
        }

        const payload = await readBody(req);
        const updated = await hutangController.updateHutangByAdmin(id, payload);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Data utang pelanggan berhasil diperbarui.",
            data: updated,
          })
        );
      }

      if (req.method === "DELETE") {
        res.writeHead(user.role !== "admin" ? 403 : 405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message:
              user.role !== "admin"
                ? "Akses ditolak. Kasir tidak diperbolehkan menghapus atau membatalkan utang."
                : "Penghapusan permanen dinonaktifkan demi jejak audit. Gunakan pembatalan utang beralasan.",
          })
        );
      }

      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({ message: "Metode HTTP tidak didukung." })
      );
    }

    res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({ message: "Endpoint Buku Hutang tidak ditemukan." })
    );
  } catch (error) {
    const status = error.statusCode || 500;
    console.error("Kesalahan handleHutang:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message:
            status === 500
              ? "Terjadi kesalahan pada server saat memproses Buku Hutang."
              : error.message,
        })
      );
    }
  }
}

module.exports = handleHutang;

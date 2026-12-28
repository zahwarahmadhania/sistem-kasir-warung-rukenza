const pengaturanController = require("../controllers/pengaturanController");
const { verifyAuth } = require("../controllers/authController");

async function readBody(req, maxBytes = 100_000) {
  let body = "";
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += Buffer.byteLength(chunk);
    if (totalBytes > maxBytes) {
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

function requireAdminRole(user, res) {
  if (user.role !== "admin") {
    res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
    res.end(
      JSON.stringify({
        message:
          "Akses ditolak. Hanya administrator yang dapat mengakses pengaturan ini.",
      })
    );
    return false;
  }
  return true;
}

async function handlePengaturan(req, res, pathname) {
  try {
    const isPengaturanRoute =
      pathname === "/api/pengaturan" ||
      pathname.startsWith("/api/pengaturan/");

    if (!isPengaturanRoute) {
      return false;
    }

    // 1. Seluruh endpoint Pengaturan wajib melalui verifikasi JWT & status akun aktif di MySQL
    const user = await verifyAuth(req);

    // =========================================================================
    // A. AKUN PRIBADI (Diakses oleh Admin & Kasir — Identitas murni dari JWT)
    // =========================================================================
    if (pathname === "/api/pengaturan/akun") {
      if (req.method === "GET") {
        const akun = await pengaturanController.getAkunSendiri(user);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Informasi akun berhasil diambil.",
            data: akun,
          })
        );
      }

      if (req.method === "PUT") {
        const payload = await readBody(req, 50_000);
        const updated = await pengaturanController.updateAkunSendiri(
          user,
          payload
        );
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Profil akun Anda berhasil diperbarui.",
            data: updated,
          })
        );
      }

      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({ message: "Metode HTTP tidak didukung." })
      );
    }

    if (pathname === "/api/pengaturan/ganti-password") {
      if (req.method !== "POST") {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "Gunakan metode POST untuk ganti password." })
        );
      }

      const payload = await readBody(req, 50_000);
      await pengaturanController.gantiPasswordSendiri(user, payload);

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Password akun Anda berhasil diperbarui.",
        })
      );
    }

    // =========================================================================
    // B. SELURUH ENDPOINT DI BAWAH INI KHUSUS ROLE ADMIN (403 untuk Kasir)
    // =========================================================================
    if (!requireAdminRole(user, res)) {
      return true;
    }

    // 1. Informasi Sistem: GET /api/pengaturan/sistem
    if (pathname === "/api/pengaturan/sistem") {
      if (req.method !== "GET") {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "Metode HTTP tidak didukung." })
        );
      }

      const infoSistem = await pengaturanController.getInformasiSistem();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Informasi sistem berhasil diambil.",
          data: infoSistem,
        })
      );
    }

    // 3. Informasi Pembayaran: GET /api/pengaturan/pembayaran
    if (pathname === "/api/pengaturan/pembayaran") {
      if (req.method !== "GET") {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({ message: "Metode HTTP tidak didukung." })
        );
      }

      const infoPembayaran = pengaturanController.getInformasiPembayaran();
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Informasi konfigurasi pembayaran berhasil diambil.",
          data: infoPembayaran,
        })
      );
    }

    // 4. Manajemen Pengguna Kasir: GET & POST /api/pengaturan/pengguna
    if (pathname === "/api/pengaturan/pengguna") {
      if (req.method === "GET") {
        const kasirList = await pengaturanController.getAllKasirUsers();
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Daftar akun Kasir berhasil diambil.",
            data: kasirList,
          })
        );
      }

      if (req.method === "POST") {
        const payload = await readBody(req, 50_000);
        const created = await pengaturanController.createKasirUser(payload);
        res.writeHead(201, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Akun Kasir baru berhasil ditambahkan.",
            data: created,
          })
        );
      }

      res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({ message: "Metode HTTP tidak didukung." })
      );
    }

    // PATCH /api/pengaturan/pengguna/:id/status
    const statusMatch = pathname.match(
      /^\/api\/pengaturan\/pengguna\/(\d+)\/status$/
    );
    if (statusMatch) {
      if (!["PATCH", "PUT"].includes(req.method)) {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Gunakan metode PATCH untuk mengubah status aktif pengguna.",
          })
        );
      }

      const targetId = Number(statusMatch[1]);
      const payload = await readBody(req, 50_000);
      const updated = await pengaturanController.setKasirActiveStatus(
        targetId,
        payload
      );

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: updated.is_active
            ? `Akun Kasir "${updated.nama}" berhasil diaktifkan.`
            : `Akun Kasir "${updated.nama}" berhasil dinonaktifkan.`,
          data: updated,
        })
      );
    }

    // POST /api/pengaturan/pengguna/:id/reset-password
    const resetMatch = pathname.match(
      /^\/api\/pengaturan\/pengguna\/(\d+)\/reset-password$/
    );
    if (resetMatch) {
      if (!["POST", "PUT"].includes(req.method)) {
        res.writeHead(405, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Gunakan metode POST untuk mengatur ulang password Kasir.",
          })
        );
      }

      const targetId = Number(resetMatch[1]);
      const payload = await readBody(req, 50_000);
      const updated = await pengaturanController.resetKasirPassword(
        targetId,
        payload
      );

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: `Password akun Kasir "${updated.nama}" berhasil diatur ulang.`,
          data: updated,
        })
      );
    }

    // PUT /api/pengaturan/pengguna/:id
    const userMatch = pathname.match(/^\/api\/pengaturan\/pengguna\/(\d+)$/);
    if (userMatch) {
      const targetId = Number(userMatch[1]);

      if (req.method === "GET") {
        const detail = await pengaturanController.getKasirById(targetId);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Detail akun Kasir berhasil diambil.",
            data: detail,
          })
        );
      }

      if (req.method === "PUT") {
        const payload = await readBody(req, 50_000);
        const updated = await pengaturanController.updateKasirUser(
          targetId,
          payload
        );
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: `Informasi akun Kasir "${updated.nama}" berhasil diperbarui.`,
            data: updated,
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
      JSON.stringify({ message: "Endpoint pengaturan tidak ditemukan." })
    );
  } catch (error) {
    const isDuplicate = error.code === "ER_DUP_ENTRY";
    const status = error.statusCode || (isDuplicate ? 409 : 500);
    console.error("Kesalahan handlePengaturan:", error.message);

    if (!res.headersSent) {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(
        JSON.stringify({
          message: isDuplicate
            ? "Username sudah digunakan oleh pengguna lain."
            : status === 500
            ? "Terjadi kesalahan pada server saat memproses pengaturan."
            : error.message,
        })
      );
    }
  }
}

module.exports = handlePengaturan;

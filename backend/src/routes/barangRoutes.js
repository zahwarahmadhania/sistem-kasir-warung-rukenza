const barangController = require("../controllers/barangController");
const { verifyAuth } = require("../controllers/authController");

async function readBody(req) {
  let body = "";

  for await (const chunk of req) {
    body += chunk;

    if (body.length > 1_000_000) {
      const error = new Error("Ukuran data terlalu besar");
      error.statusCode = 413;
      throw error;
    }
  }

  try {
    return JSON.parse(body);
  } catch {
    const error = new Error("Format JSON tidak valid");
    error.statusCode = 400;
    throw error;
  }
}

async function handleBarang(req, res, pathname) {
  try {
    const isBarangRoute =
      pathname === "/api/barang" || pathname.startsWith("/api/barang/");
    if (!isBarangRoute) {
      return false;
    }

    // Periksa token JWT di backend sebelum mengizinkan akses ke data barang
    const user = await verifyAuth(req);

    // GET /api/barang: mengambil seluruh data barang (admin & kasir terotentikasi)
    if (pathname === "/api/barang" && req.method === "GET") {
      const barang = await barangController.getAllBarang();

      // Lindungi harga_beli (rahasia kulak warung) dari role kasir
      const safeBarang =
        user.role === "admin"
          ? barang
          : barang.map((item) => {
              const copy = { ...item };
              delete copy.harga_beli;
              return copy;
            });

      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Data barang berhasil diambil",
          data: safeBarang,
        })
      );
    }

    // Mutasi data barang (POST, PUT, DELETE) HANYA untuk Administrator
    if (["POST", "PUT", "DELETE"].includes(req.method)) {
      if (user.role !== "admin") {
        res.writeHead(403, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message:
              "Akses ditolak. Hanya administrator yang dapat mengelola barang.",
          })
        );
      }
    }

    // POST /api/barang: menambahkan barang baru (Admin)
    if (pathname === "/api/barang" && req.method === "POST") {
      const data = await readBody(req);
      const barang = await barangController.createBarang(data);

      res.writeHead(201, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Barang berhasil ditambahkan",
          data: barang,
        })
      );
    }

    // Mencocokkan URL /api/barang/:id
    const match = pathname.match(/^\/api\/barang\/(\d+)$/);

    if (match) {
      const id = Number(match[1]);

      if (id <= 0) {
        res.writeHead(400, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(JSON.stringify({ message: "ID barang tidak valid" }));
      }

      // GET /api/barang/:id: detail satu barang
      if (req.method === "GET") {
        const barang = await barangController.getBarangById(id);
        const safeBarang = { ...barang };
        if (user.role !== "admin") {
          delete safeBarang.harga_beli;
        }

        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Detail barang berhasil diambil",
            data: safeBarang,
          })
        );
      }

      // PUT /api/barang/:id: mengedit informasi barang (Admin)
      if (req.method === "PUT") {
        const data = await readBody(req);
        const barang = await barangController.updateBarang(id, data);

        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Barang berhasil diperbarui",
            data: barang,
          })
        );
      }

      // DELETE /api/barang/:id: menghapus barang (Admin)
      if (req.method === "DELETE") {
        await barangController.deleteBarang(id);

        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
        });
        return res.end(
          JSON.stringify({
            message: "Barang berhasil dihapus",
            data: { id },
          })
        );
      }
    }

    res.writeHead(405, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({
        message: "Metode HTTP tidak didukung pada endpoint ini.",
      })
    );
  } catch (error) {
    const isDuplicate = error.code === "ER_DUP_ENTRY";
    const isReferenced =
      error.code === "ER_ROW_IS_REFERENCED_2" ||
      error.code === "ER_ROW_IS_REFERENCED";
    const status =
      error.statusCode || (isDuplicate || isReferenced ? 409 : 500);

    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
    });
    return res.end(
      JSON.stringify({
        message: isDuplicate
          ? "Kode barang sudah digunakan oleh barang lain"
          : isReferenced
          ? "Barang tidak dapat dihapus karena masih terkait dengan data transaksi"
          : status === 500
          ? "Terjadi kesalahan pada server"
          : error.message,
      })
    );
  }
}

module.exports = handleBarang;

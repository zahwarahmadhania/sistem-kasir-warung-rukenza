const { login, getMe } = require("../controllers/authController");

async function handleAuth(req, res, pathname) {
  // 1. Verifikasi Sesi: GET /api/auth/me
  if (pathname === "/api/auth/me") {
    if (req.method !== "GET") {
      res.writeHead(405, {
        "Content-Type": "application/json; charset=utf-8",
        Allow: "GET, OPTIONS",
      });
      res.end(JSON.stringify({ message: "Gunakan metode GET." }));
      return true;
    }
    await getMe(req, res);
    return true;
  }

  // 2. Login Akun: POST /api/login
  if (pathname !== "/api/login") {
    return false;
  }

  if (req.method !== "POST") {
    res.writeHead(405, {
      "Content-Type": "application/json; charset=utf-8",
      Allow: "POST, OPTIONS",
    });
    res.end(
      JSON.stringify({ message: "Gunakan metode POST." })
    );
    return true;
  }

  try {
    let rawBody = "";
    let tooLarge = false;

    for await (const chunk of req) {
      rawBody += chunk;

      if (Buffer.byteLength(rawBody, "utf8") > 10000) {
        tooLarge = true;
        break;
      }
    }

    if (tooLarge) {
      res.writeHead(413, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          message: "Ukuran permintaan terlalu besar.",
        })
      );
      return true;
    }

    let body = {};
    const trimmed = rawBody.trim();

    if (trimmed) {
      try {
        body = JSON.parse(trimmed);
      } catch {
        res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            message: "Format data JSON tidak valid.",
          })
        );
        return true;
      }
    }

    await login(req, res, body);
    return true;
  } catch (error) {
    console.error("Kesalahan route login:", error.message);

    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          message: "Terjadi kesalahan pada server.",
        })
      );
    }

    return true;
  }
}

module.exports = handleAuth;

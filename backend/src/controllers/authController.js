const db = require("../config/database");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const {
  migratePengaturanSchema,
} = require("../migrations/migrate-pengaturan");

let authSchemaEnsured = false;
async function ensureUserStatusSchema() {
  if (authSchemaEnsured) return;
  await migratePengaturanSchema(db);
  authSchemaEnsured = true;
}

async function login(req, res, body) {
  try {
    const { username, password } = body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !password
    ) {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Username dan kata sandi wajib diisi.",
        })
      );
    }

    await ensureUserStatusSchema();

    const [users] = await db.execute(
      "SELECT id, nama, username, password, role, is_active FROM users WHERE username = ? LIMIT 1",
      [username.trim()]
    );

    if (users.length === 0) {
      res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Username atau kata sandi salah.",
        })
      );
    }

    const user = users[0];

    const passwordValid = await bcrypt.compare(
      password,
      user.password
    );

    if (!passwordValid) {
      res.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Username atau kata sandi salah.",
        })
      );
    }

    if (!["admin", "kasir"].includes(user.role)) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Peran akun tidak valid.",
        })
      );
    }

    if (Number(user.is_active ?? 1) !== 1) {
      res.writeHead(403, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message:
            "Akun Anda sedang dinonaktifkan oleh Administrator. Hubungi Admin Warung Rukenza.",
        })
      );
    }

    const secret = process.env.JWT_SECRET;

    if (!secret || secret.length < 32) {
      console.error(
        "JWT_SECRET belum dikonfigurasi dengan benar."
      );
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Konfigurasi autentikasi server belum siap.",
        })
      );
    }

    const token = jwt.sign(
      {
        sub: String(user.id),
        role: user.role,
      },
      secret,
      {
        expiresIn: "2h",
        issuer: "warung-rukenza",
        audience: "warung-rukenza-web",
      }
    );

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({
        message: "Login berhasil.",
        token,
        user: {
          id: user.id,
          nama: user.nama,
          username: user.username,
          role: user.role,
        },
      })
    );
  } catch (error) {
    console.error("Login gagal diproses:", error.message);

    if (!res.headersSent) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: "Terjadi kesalahan pada server saat login.",
        })
      );
    }
  }
}

// Ekstraksi token Bearer dari header Authorization
function extractToken(req) {
  const authHeader =
    req.headers["authorization"] || req.headers["Authorization"];

  if (!authHeader || typeof authHeader !== "string") {
    return null;
  }

  const parts = authHeader.trim().split(/\s+/);
  if (parts.length === 2 && parts[0].toLowerCase() === "bearer") {
    return parts[1];
  }

  return null;
}

// Verifikasi token JWT dan pastikan pengguna masih terdaftar di MySQL
async function verifyAuth(req) {
  const token = extractToken(req);

  if (!token) {
    const error = new Error("Token autentikasi tidak ditemukan.");
    error.statusCode = 401;
    throw error;
  }

  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    const error = new Error("Konfigurasi server belum siap.");
    error.statusCode = 500;
    throw error;
  }

  let decoded;
  try {
    decoded = jwt.verify(token, secret, {
      issuer: "warung-rukenza",
      audience: "warung-rukenza-web",
    });
  } catch {
    const error = new Error("Token tidak valid atau telah kedaluwarsa.");
    error.statusCode = 401;
    throw error;
  }

  await ensureUserStatusSchema();

  const [users] = await db.execute(
    "SELECT id, nama, username, role, is_active FROM users WHERE id = ? LIMIT 1",
    [decoded.sub]
  );

  if (users.length === 0) {
    const error = new Error("Pengguna tidak ditemukan di database.");
    error.statusCode = 401;
    throw error;
  }

  const user = users[0];
  if (!["admin", "kasir"].includes(user.role)) {
    const error = new Error("Peran pengguna tidak valid.");
    error.statusCode = 403;
    throw error;
  }

  if (Number(user.is_active ?? 1) !== 1) {
    const error = new Error(
      "Sesi ditolak karena akun Anda telah dinonaktifkan oleh Administrator."
    );
    error.statusCode = 403;
    throw error;
  }

  return user;
}

// Endpoint GET /api/auth/me untuk verifikasi sesi aktif
async function getMe(req, res) {
  try {
    const user = await verifyAuth(req);

    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(
      JSON.stringify({
        message: "Sesi terverifikasi.",
        user: {
          id: user.id,
          nama: user.nama,
          username: user.username,
          role: user.role,
        },
      })
    );
  } catch (error) {
    const status = error.statusCode || 401;
    if (!res.headersSent) {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(
        JSON.stringify({
          message: error.message || "Akses tidak diizinkan.",
        })
      );
    }
  }
}

module.exports = { login, verifyAuth, getMe };

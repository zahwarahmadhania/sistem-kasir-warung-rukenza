const bcrypt = require("bcryptjs");
const db = require("../config/database");
const {
  migratePengaturanSchema,
} = require("../migrations/migrate-pengaturan");

let schemaReady = false;

async function ensurePengaturanSchema() {
  if (schemaReady) return;
  await migratePengaturanSchema(db);
  schemaReady = true;
}

function validateNamaPengguna(rawNama, label = "Nama") {
  const nama = typeof rawNama === "string" ? rawNama.trim() : "";
  if (!nama) {
    const error = new Error(`${label} wajib diisi.`);
    error.statusCode = 400;
    throw error;
  }
  if (nama.length < 2 || nama.length > 100) {
    const error = new Error(`${label} harus terdiri dari 2 hingga 100 karakter.`);
    error.statusCode = 400;
    throw error;
  }
  return nama;
}

function validateUsername(rawUsername) {
  const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
  if (!username) {
    const error = new Error("Username wajib diisi.");
    error.statusCode = 400;
    throw error;
  }
  if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username)) {
    const error = new Error(
      "Username harus 3–50 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung tanpa spasi."
    );
    error.statusCode = 400;
    throw error;
  }
  return username;
}

function validatePasswordStrength(rawPassword, label = "Password baru") {
  if (typeof rawPassword !== "string" || !rawPassword) {
    const error = new Error(`${label} wajib diisi.`);
    error.statusCode = 400;
    throw error;
  }
  if (rawPassword.length < 6) {
    const error = new Error(`${label} minimal terdiri dari 6 karakter.`);
    error.statusCode = 400;
    throw error;
  }
  if (rawPassword.length > 72) {
    const error = new Error(`${label} maksimal 72 karakter.`);
    error.statusCode = 400;
    throw error;
  }
  return rawPassword;
}

function sanitizeUserRow(row) {
  return {
    id: Number(row.id),
    nama: row.nama,
    username: row.username,
    role: row.role,
    is_active: Number(row.is_active ?? 1) === 1,
    total_transaksi:
      row.total_transaksi !== undefined ? Number(row.total_transaksi || 0) : undefined,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

// =============================================================================
// 1. AKUN PENGGUNA PRIBADI (Identitas Wajib dari Token JWT, Bukan ID Frontend)
// =============================================================================
async function getAkunSendiri(authUser) {
  await ensurePengaturanSchema();

  const [rows] = await db.query(
    `SELECT id, nama, username, role, is_active, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [authUser.id]
  );

  if (rows.length === 0) {
    const error = new Error("Data akun pengguna tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  return sanitizeUserRow(rows[0]);
}

async function updateAkunSendiri(authUser, payload = {}) {
  await ensurePengaturanSchema();

  // Tolak keras segala percobaan manipulasi role atau ID akun lain dari payload frontend
  if (
    payload.role !== undefined &&
    String(payload.role).trim().toLowerCase() !== authUser.role
  ) {
    const error = new Error("Akses ditolak. Anda tidak diizinkan mengubah role akun.");
    error.statusCode = 403;
    throw error;
  }

  if (
    payload.id !== undefined &&
    Number(payload.id) !== Number(authUser.id)
  ) {
    const error = new Error(
      "Akses ditolak. Tidak dapat mengubah akun milik pengguna lain."
    );
    error.statusCode = 403;
    throw error;
  }

  const current = await getAkunSendiri(authUser);
  const nextNama = validateNamaPengguna(
    payload.nama !== undefined ? payload.nama : current.nama,
    "Nama pengguna"
  );

  let nextUsername = current.username;

  if (payload.username !== undefined) {
    const candidateUsername = validateUsername(payload.username);
    if (
      authUser.role === "kasir" &&
      candidateUsername.toLowerCase() !== current.username.toLowerCase()
    ) {
      const error = new Error(
        "Kasir tidak diizinkan mengubah username sendiri. Hubungi Administrator."
      );
      error.statusCode = 403;
      throw error;
    }
    nextUsername = candidateUsername;
  }

  // Cek keunikan username jika Admin mengubah username-nya
  if (nextUsername.toLowerCase() !== current.username.toLowerCase()) {
    const [dup] = await db.query(
      `SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1`,
      [nextUsername, authUser.id]
    );
    if (dup.length > 0) {
      const error = new Error(
        `Username "${nextUsername}" sudah digunakan oleh pengguna lain.`
      );
      error.statusCode = 409;
      throw error;
    }
  }

  await db.query(
    `UPDATE users
     SET nama = ?, username = ?
     WHERE id = ?`,
    [nextNama, nextUsername, authUser.id]
  );

  return getAkunSendiri(authUser);
}

async function gantiPasswordSendiri(authUser, payload = {}) {
  await ensurePengaturanSchema();

  const passwordLama =
    payload.password_lama !== undefined
      ? payload.password_lama
      : payload.current_password;
  const passwordBaru =
    payload.password_baru !== undefined
      ? payload.password_baru
      : payload.new_password;
  const konfirmasi =
    payload.konfirmasi_password !== undefined
      ? payload.konfirmasi_password
      : payload.confirm_password;

  if (typeof passwordLama !== "string" || !passwordLama) {
    const error = new Error("Password saat ini wajib diisi.");
    error.statusCode = 400;
    throw error;
  }

  validatePasswordStrength(passwordBaru, "Password baru");

  if (konfirmasi !== undefined && passwordBaru !== konfirmasi) {
    const error = new Error("Konfirmasi password baru tidak cocok.");
    error.statusCode = 400;
    throw error;
  }

  const [rows] = await db.query(
    `SELECT id, password FROM users WHERE id = ? LIMIT 1`,
    [authUser.id]
  );

  if (rows.length === 0) {
    const error = new Error("Akun pengguna tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  const isCurrentValid = await bcrypt.compare(passwordLama, rows[0].password);
  if (!isCurrentValid) {
    const error = new Error("Password saat ini tidak sesuai.");
    error.statusCode = 400;
    throw error;
  }

  if (passwordBaru === passwordLama) {
    const error = new Error(
      "Password baru harus berbeda dari password saat ini."
    );
    error.statusCode = 400;
    throw error;
  }

  const hashedNewPassword = await bcrypt.hash(passwordBaru, 10);

  await db.query(`UPDATE users SET password = ? WHERE id = ?`, [
    hashedNewPassword,
    authUser.id,
  ]);

  return { updated: true };
}

// =============================================================================
// 3. MANAJEMEN PENGGUNA KASIR (Khusus Admin — Tidak Pernah Mengembalikan Hash)
// =============================================================================
async function getAllKasirUsers() {
  await ensurePengaturanSchema();

  const [rows] = await db.query(
    `SELECT
       u.id,
       u.nama,
       u.username,
       u.role,
       u.is_active,
       u.created_at,
       u.updated_at,
       COUNT(t.id) AS total_transaksi
     FROM users u
     LEFT JOIN transaksi t ON t.user_id = u.id
     WHERE u.role = 'kasir'
     GROUP BY u.id
     ORDER BY u.id ASC`
  );

  return rows.map(sanitizeUserRow);
}

async function getKasirById(id) {
  await ensurePengaturanSchema();

  const [rows] = await db.query(
    `SELECT
       u.id,
       u.nama,
       u.username,
       u.role,
       u.is_active,
       u.created_at,
       u.updated_at,
       COUNT(t.id) AS total_transaksi
     FROM users u
     LEFT JOIN transaksi t ON t.user_id = u.id
     WHERE u.id = ?
     GROUP BY u.id
     LIMIT 1`,
    [id]
  );

  if (rows.length === 0) {
    const error = new Error("Akun Kasir tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  if (rows[0].role !== "kasir") {
    const error = new Error(
      "Operasi ini hanya diizinkan untuk akun dengan role Kasir."
    );
    error.statusCode = 403;
    throw error;
  }

  return sanitizeUserRow(rows[0]);
}

async function createKasirUser(payload = {}) {
  await ensurePengaturanSchema();

  // Cegah pembuatan role selain 'kasir' melalui input frontend/API
  if (
    payload.role !== undefined &&
    String(payload.role).trim().toLowerCase() !== "kasir"
  ) {
    const error = new Error(
      "Tidak diizinkan membuat pengguna dengan role selain Kasir."
    );
    error.statusCode = 403;
    throw error;
  }

  const nama = validateNamaPengguna(payload.nama, "Nama Kasir");
  const username = validateUsername(payload.username);
  const password = validatePasswordStrength(payload.password, "Password Kasir");

  const [dup] = await db.query(
    `SELECT id FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1`,
    [username]
  );

  if (dup.length > 0) {
    const error = new Error(
      `Username "${username}" sudah terdaftar. Gunakan username lain.`
    );
    error.statusCode = 409;
    throw error;
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  // Role dikunci secara permanen menjadi 'kasir' di query SQL
  const [result] = await db.query(
    `INSERT INTO users (nama, username, password, role, is_active)
     VALUES (?, ?, ?, 'kasir', 1)`,
    [nama, username, hashedPassword]
  );

  return getKasirById(result.insertId);
}

async function updateKasirUser(id, payload = {}) {
  await ensurePengaturanSchema();

  const existingKasir = await getKasirById(id);

  // Tolak segala percobaan eskalasi role Kasir menjadi Admin
  if (
    payload.role !== undefined &&
    String(payload.role).trim().toLowerCase() !== "kasir"
  ) {
    const error = new Error(
      "Akses ditolak. Tidak diizinkan memberikan role Admin kepada akun Kasir."
    );
    error.statusCode = 403;
    throw error;
  }

  const nextNama = validateNamaPengguna(
    payload.nama !== undefined ? payload.nama : existingKasir.nama,
    "Nama Kasir"
  );
  const nextUsername = validateUsername(
    payload.username !== undefined ? payload.username : existingKasir.username
  );

  const [dup] = await db.query(
    `SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ? LIMIT 1`,
    [nextUsername, id]
  );

  if (dup.length > 0) {
    const error = new Error(
      `Username "${nextUsername}" sudah digunakan oleh pengguna lain.`
    );
    error.statusCode = 409;
    throw error;
  }

  if (
    payload.password_baru !== undefined &&
    String(payload.password_baru) !== ""
  ) {
    const validPass = validatePasswordStrength(
      payload.password_baru,
      "Password baru Kasir"
    );
    const hashed = await bcrypt.hash(validPass, 10);
    await db.query(
      `UPDATE users
       SET nama = ?, username = ?, password = ?
       WHERE id = ? AND role = 'kasir'`,
      [nextNama, nextUsername, hashed, id]
    );
  } else {
    await db.query(
      `UPDATE users
       SET nama = ?, username = ?
       WHERE id = ? AND role = 'kasir'`,
      [nextNama, nextUsername, id]
    );
  }

  return getKasirById(id);
}

async function setKasirActiveStatus(id, payload = {}) {
  await ensurePengaturanSchema();

  await getKasirById(id);

  if (payload.is_active === undefined || payload.is_active === null) {
    const error = new Error("Status aktif (is_active) wajib disertakan.");
    error.statusCode = 400;
    throw error;
  }

  const raw = payload.is_active;
  if (
    typeof raw !== "boolean" &&
    raw !== 1 &&
    raw !== 0 &&
    raw !== "1" &&
    raw !== "0"
  ) {
    const error = new Error("Nilai status aktif (is_active) tidak valid.");
    error.statusCode = 400;
    throw error;
  }

  const nextFlag = raw === true || raw === 1 || raw === "1" ? 1 : 0;

  await db.query(
    `UPDATE users SET is_active = ? WHERE id = ? AND role = 'kasir'`,
    [nextFlag, id]
  );

  return getKasirById(id);
}

async function resetKasirPassword(id, payload = {}) {
  await ensurePengaturanSchema();

  await getKasirById(id);

  const rawPass =
    payload.password_baru !== undefined
      ? payload.password_baru
      : payload.password;

  const validPass = validatePasswordStrength(rawPass, "Password baru Kasir");
  const hashed = await bcrypt.hash(validPass, 10);

  await db.query(
    `UPDATE users SET password = ? WHERE id = ? AND role = 'kasir'`,
    [hashed, id]
  );

  return getKasirById(id);
}

// =============================================================================
// 4. INFORMASI SISTEM & 5. INFORMASI PEMBAYARAN (Tanpa Data Rahasia / Server Key)
// =============================================================================
async function getInformasiSistem() {
  let dbConnected = false;
  try {
    await db.query("SELECT 1");
    dbConnected = true;
  } catch {
    dbConnected = false;
  }

  return {
    nama_aplikasi: "Warung Rukenza",
    deskripsi_aplikasi: "Sistem Informasi Kasir (POS) dan Manajemen Warung",
    versi_aplikasi: "1.0.0",
    teknologi: {
      frontend: "React 19 + Vite",
      backend: "Node.js Built-in HTTP (CommonJS, Tanpa Express.js)",
      database: "MySQL Relational Database",
      keamanan: "JSON Web Token (JWT) & Bcrypt Password Hashing",
    },
    status_koneksi: {
      backend: "Terhubung",
      database: dbConnected ? "Terhubung" : "Terputus",
      sehat: dbConnected,
    },
  };
}

function getInformasiPembayaran() {
  return {
    pembayaran_tunai: {
      aktif: true,
      nama_metode: "Pembayaran Tunai (Kasir POS)",
      status: "Aktif & Siap Digunakan",
      deskripsi:
        "Mendukung input nominal uang diterima, validasi kekurangan pembayaran, perhitungan kembalian otomatis, dan pemotongan stok langsung di MySQL.",
    },
    qris_mitra: {
      aktif: true,
      penyedia: "QRIS Mitra Warung Rukenza",
      status_konfigurasi: "Aktif (Konfirmasi Langsung oleh Kasir)",
      image_url: "/qris-mitra.svg",
      metode_non_tunai: [
        "QRIS Mitra Warung Rukenza (Scan Statis + Konfirmasi Kasir)",
        "Transfer Bank Manual (Konfirmasi Kasir)",
      ],
      catatan_operasional:
        "Sistem tidak menggunakan payment gateway pihak ketiga (Midtrans). Pelanggan memindai QRIS langsung milik mitra Warung Rukenza dan Kasir mengonfirmasi pembayaran setelah bukti/notifikasi dana diterima.",
    },
    buku_hutang: {
      aktif: true,
      status: "Terintegrasi dengan Riwayat Transaksi",
      deskripsi:
        "Transaksi hutang langsung tercatat pada Riwayat Transaksi berstatus Pending dan mengurangi stok satu kali saat transaksi dibuat. Pembayaran cicilan memperbarui status menjadi Dibayar Sebagian hingga Berhasil saat lunas.",
    },
  };
}

module.exports = {
  ensurePengaturanSchema,
  getAkunSendiri,
  updateAkunSendiri,
  gantiPasswordSendiri,
  getAllKasirUsers,
  getKasirById,
  createKasirUser,
  updateKasirUser,
  setKasirActiveStatus,
  resetKasirPassword,
  getInformasiSistem,
  getInformasiPembayaran,
};

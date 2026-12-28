const db = require("../config/database");
const {
  migratePengeluaranSchema,
} = require("../migrations/migrate-pengeluaran");

let schemaInitialized = false;

const KATEGORI_PENGELUARAN_DEFAULT = [
  "Pembelian Stok Barang",
  "Operasional",
  "Listrik dan Air",
  "Transportasi",
  "Perlengkapan",
  "Lainnya",
];

async function ensurePengeluaranSchema() {
  if (schemaInitialized) return;
  await migratePengeluaranSchema(db);
  schemaInitialized = true;
}

function getLocalDateParts(dateObj = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const yyyy = dateObj.getFullYear();
  const mm = pad(dateObj.getMonth() + 1);
  const dd = pad(dateObj.getDate());
  const hh = pad(dateObj.getHours());
  const mi = pad(dateObj.getMinutes());
  const ss = pad(dateObj.getSeconds());
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    timeStr: `${hh}:${mi}:${ss}`,
  };
}

function parseAndValidateDate(rawTanggal, fallbackToToday = false) {
  const nowParts = getLocalDateParts();

  if (
    rawTanggal === undefined ||
    rawTanggal === null ||
    String(rawTanggal).trim() === ""
  ) {
    if (fallbackToToday) {
      return {
        dateStr: nowParts.dateStr,
        sqlTimestamp: `${nowParts.dateStr} ${nowParts.timeStr}`,
      };
    }
    const error = new Error("Tanggal pengeluaran wajib diisi.");
    error.statusCode = 400;
    throw error;
  }

  const trimmed = String(rawTanggal).trim();
  const datePart = trimmed.slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    const error = new Error(
      "Format tanggal pengeluaran tidak valid (gunakan YYYY-MM-DD)."
    );
    error.statusCode = 400;
    throw error;
  }

  const [year, month, day] = datePart.split("-").map(Number);
  const checkDate = new Date(Date.UTC(year, month - 1, day));

  if (
    year < 2000 ||
    year > 2037 ||
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() + 1 !== month ||
    checkDate.getUTCDate() !== day
  ) {
    const error = new Error("Tanggal pengeluaran tidak valid pada kalender.");
    error.statusCode = 400;
    throw error;
  }

  const timePart =
    datePart === nowParts.dateStr ? nowParts.timeStr : "12:00:00";

  return {
    dateStr: datePart,
    sqlTimestamp: `${datePart} ${timePart}`,
  };
}

function validatePengeluaranInput(payload = {}, { isUpdate = false } = {}) {
  const rawTanggal =
    payload.tanggal_pengeluaran !== undefined
      ? payload.tanggal_pengeluaran
      : payload.tanggal;
  const { dateStr, sqlTimestamp } = parseAndValidateDate(
    rawTanggal,
    !isUpdate
  );

  const kategori =
    typeof payload.kategori === "string" ? payload.kategori.trim() : "";
  if (!kategori) {
    const error = new Error("Kategori pengeluaran wajib dipilih.");
    error.statusCode = 400;
    throw error;
  }
  if (kategori.length > 100) {
    const error = new Error("Kategori pengeluaran maksimal 100 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const namaPengeluaran =
    typeof payload.nama_pengeluaran === "string"
      ? payload.nama_pengeluaran.trim()
      : "";
  if (!namaPengeluaran) {
    const error = new Error("Nama pengeluaran wajib diisi.");
    error.statusCode = 400;
    throw error;
  }
  if (namaPengeluaran.length > 150) {
    const error = new Error("Nama pengeluaran maksimal 150 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const rawNominal =
    payload.nominal !== undefined ? payload.nominal : payload.jumlah;

  if (
    rawNominal === undefined ||
    rawNominal === null ||
    rawNominal === "" ||
    typeof rawNominal === "boolean" ||
    (typeof rawNominal === "string" && rawNominal.trim() === "")
  ) {
    const error = new Error("Nominal pengeluaran wajib diisi.");
    error.statusCode = 400;
    throw error;
  }

  const nominalNum = Number(rawNominal);
  if (!Number.isFinite(nominalNum) || nominalNum <= 0) {
    const error = new Error(
      "Nominal pengeluaran harus berupa angka lebih besar dari nol."
    );
    error.statusCode = 400;
    throw error;
  }

  if (nominalNum > 9_999_999_999.99) {
    const error = new Error(
      "Nominal pengeluaran melebihi batas maksimum yang diizinkan."
    );
    error.statusCode = 400;
    throw error;
  }

  const roundedNominal = Math.round(nominalNum * 100) / 100;

  let keterangan = null;
  if (payload.keterangan !== undefined && payload.keterangan !== null) {
    if (typeof payload.keterangan !== "string") {
      const error = new Error("Keterangan tambahan harus berupa teks.");
      error.statusCode = 400;
      throw error;
    }
    const trimmedKet = payload.keterangan.trim();
    if (trimmedKet.length > 500) {
      const error = new Error("Keterangan tambahan maksimal 500 karakter.");
      error.statusCode = 400;
      throw error;
    }
    keterangan = trimmedKet || null;
  }

  return {
    tanggal: dateStr,
    tanggal_sql: sqlTimestamp,
    kategori,
    nama_pengeluaran: namaPengeluaran,
    nominal: roundedNominal,
    keterangan,
  };
}

function formatPengeluaranRow(row) {
  const nominalVal = Number(row.jumlah || 0);
  return {
    id: Number(row.id),
    user_id: Number(row.user_id),
    tanggal: row.tanggal,
    tanggal_pengeluaran: row.tanggal_pengeluaran,
    kategori: row.kategori || "Lainnya",
    nama_pengeluaran: row.nama_pengeluaran || row.keterangan || "",
    keterangan: row.keterangan || "",
    nominal: nominalVal,
    jumlah: nominalVal,
    nama_admin: row.nama_admin || "Admin",
    username_admin: row.username_admin || null,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

async function getRingkasanPengeluaran() {
  await ensurePengeluaranSchema();

  const { dateStr } = getLocalDateParts();
  const monthStr = dateStr.slice(0, 7);

  const [rows] = await db.query(
    `SELECT
       COALESCE(
         SUM(CASE WHEN DATE_FORMAT(tanggal_pengeluaran, '%Y-%m-%d') = ? THEN jumlah ELSE 0 END),
         0
       ) AS pengeluaran_hari_ini,
       COALESCE(
         SUM(CASE WHEN DATE_FORMAT(tanggal_pengeluaran, '%Y-%m') = ? THEN jumlah ELSE 0 END),
         0
       ) AS pengeluaran_bulan_ini,
       COUNT(*) AS total_transaksi_pengeluaran,
       COALESCE(
         SUM(CASE WHEN DATE_FORMAT(tanggal_pengeluaran, '%Y-%m-%d') = ? THEN 1 ELSE 0 END),
         0
       ) AS transaksi_hari_ini,
       COALESCE(
         SUM(CASE WHEN DATE_FORMAT(tanggal_pengeluaran, '%Y-%m') = ? THEN 1 ELSE 0 END),
         0
       ) AS transaksi_bulan_ini,
       COALESCE(SUM(jumlah), 0) AS total_keseluruhan_pengeluaran
     FROM pengeluaran`,
    [dateStr, monthStr, dateStr, monthStr]
  );

  const summary = rows[0] || {};

  return {
    pengeluaran_hari_ini: Number(summary.pengeluaran_hari_ini || 0),
    pengeluaran_bulan_ini: Number(summary.pengeluaran_bulan_ini || 0),
    total_transaksi_pengeluaran: Number(
      summary.total_transaksi_pengeluaran || 0
    ),
    transaksi_hari_ini: Number(summary.transaksi_hari_ini || 0),
    transaksi_bulan_ini: Number(summary.transaksi_bulan_ini || 0),
    total_keseluruhan_pengeluaran: Number(
      summary.total_keseluruhan_pengeluaran || 0
    ),
  };
}

async function getAllPengeluaran(filters = {}) {
  await ensurePengeluaranSchema();

  const whereClauses = [];
  const params = [];

  if (
    typeof filters.kategori === "string" &&
    filters.kategori.trim() &&
    filters.kategori.trim().toUpperCase() !== "ALL"
  ) {
    whereClauses.push("LOWER(p.kategori) = LOWER(?)");
    params.push(filters.kategori.trim());
  }

  if (
    typeof filters.tanggal === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(filters.tanggal.trim())
  ) {
    whereClauses.push("DATE(p.tanggal_pengeluaran) = ?");
    params.push(filters.tanggal.trim());
  }

  if (typeof filters.search === "string" && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    whereClauses.push(
      `(p.nama_pengeluaran LIKE ? OR COALESCE(p.keterangan, '') LIKE ? OR p.kategori LIKE ? OR COALESCE(u.nama, u.username, '') LIKE ?)`
    );
    params.push(q, q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const [rows] = await db.query(
    `SELECT
       p.id,
       p.user_id,
       p.kategori,
       p.nama_pengeluaran,
       p.keterangan,
       p.jumlah,
       DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m-%d') AS tanggal,
       p.tanggal_pengeluaran,
       p.created_at,
       p.updated_at,
       COALESCE(u.nama, u.username, 'Admin') AS nama_admin,
       u.username AS username_admin
     FROM pengeluaran p
     LEFT JOIN users u ON p.user_id = u.id
     ${whereSql}
     ORDER BY p.tanggal_pengeluaran DESC, p.id DESC`,
    params
  );

  const ringkasan = await getRingkasanPengeluaran();

  return {
    pengeluaran: rows.map(formatPengeluaranRow),
    ringkasan,
  };
}

async function getPengeluaranById(id) {
  await ensurePengeluaranSchema();

  const [rows] = await db.query(
    `SELECT
       p.id,
       p.user_id,
       p.kategori,
       p.nama_pengeluaran,
       p.keterangan,
       p.jumlah,
       DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m-%d') AS tanggal,
       p.tanggal_pengeluaran,
       p.created_at,
       p.updated_at,
       COALESCE(u.nama, u.username, 'Admin') AS nama_admin,
       u.username AS username_admin
     FROM pengeluaran p
     LEFT JOIN users u ON p.user_id = u.id
     WHERE p.id = ?
     LIMIT 1`,
    [id]
  );

  if (rows.length === 0) {
    const error = new Error("Data pengeluaran tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  return formatPengeluaranRow(rows[0]);
}

async function createPengeluaran(user, payload = {}) {
  await ensurePengeluaranSchema();

  const validated = validatePengeluaranInput(payload, { isUpdate: false });

  const [result] = await db.query(
    `INSERT INTO pengeluaran
      (user_id, kategori, nama_pengeluaran, keterangan, jumlah, tanggal_pengeluaran)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      user.id,
      validated.kategori,
      validated.nama_pengeluaran,
      validated.keterangan,
      validated.nominal,
      validated.tanggal_sql,
    ]
  );

  return getPengeluaranById(result.insertId);
}

async function updatePengeluaran(id, payload = {}) {
  await ensurePengeluaranSchema();

  const [existingRows] = await db.query(
    `SELECT
       id,
       user_id,
       kategori,
       nama_pengeluaran,
       keterangan,
       jumlah,
       DATE_FORMAT(tanggal_pengeluaran, '%Y-%m-%d') AS tanggal,
       DATE_FORMAT(tanggal_pengeluaran, '%H:%i:%s') AS waktu
     FROM pengeluaran
     WHERE id = ?
     LIMIT 1`,
    [id]
  );

  if (existingRows.length === 0) {
    const error = new Error("Data pengeluaran tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  const old = existingRows[0];

  const mergedPayload = {
    tanggal:
      payload.tanggal !== undefined
        ? payload.tanggal
        : payload.tanggal_pengeluaran !== undefined
        ? payload.tanggal_pengeluaran
        : old.tanggal,
    kategori:
      payload.kategori !== undefined ? payload.kategori : old.kategori,
    nama_pengeluaran:
      payload.nama_pengeluaran !== undefined
        ? payload.nama_pengeluaran
        : old.nama_pengeluaran,
    nominal:
      payload.nominal !== undefined
        ? payload.nominal
        : payload.jumlah !== undefined
        ? payload.jumlah
        : old.jumlah,
    keterangan:
      payload.keterangan !== undefined ? payload.keterangan : old.keterangan,
  };

  const validated = validatePengeluaranInput(mergedPayload, { isUpdate: true });

  // Pertahankan jam pencatatan awal apabila tanggalnya tidak berubah
  const finalSqlTimestamp =
    validated.tanggal === old.tanggal && old.waktu
      ? `${validated.tanggal} ${old.waktu}`
      : validated.tanggal_sql;

  await db.query(
    `UPDATE pengeluaran
     SET kategori = ?,
         nama_pengeluaran = ?,
         keterangan = ?,
         jumlah = ?,
         tanggal_pengeluaran = ?
     WHERE id = ?`,
    [
      validated.kategori,
      validated.nama_pengeluaran,
      validated.keterangan,
      validated.nominal,
      finalSqlTimestamp,
      id,
    ]
  );

  return getPengeluaranById(id);
}

async function deletePengeluaran(id) {
  await ensurePengeluaranSchema();

  const [result] = await db.query("DELETE FROM pengeluaran WHERE id = ?", [
    id,
  ]);

  if (result.affectedRows === 0) {
    const error = new Error("Data pengeluaran tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  return { id: Number(id) };
}

module.exports = {
  KATEGORI_PENGELUARAN_DEFAULT,
  ensurePengeluaranSchema,
  getRingkasanPengeluaran,
  getAllPengeluaran,
  getPengeluaranById,
  createPengeluaran,
  updatePengeluaran,
  deletePengeluaran,
};

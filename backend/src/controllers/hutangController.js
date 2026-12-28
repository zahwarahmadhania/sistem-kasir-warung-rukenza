const crypto = require("node:crypto");
const db = require("../config/database");
const { migrateHutangSchema } = require("../migrations/migrate-hutang");
const {
  migrateQrisAndHutangSchema,
} = require("../migrations/migrate-qris-hutang");

let schemaReady = false;

async function ensureHutangSchema() {
  if (schemaReady) return;
  await migrateHutangSchema(db);
  await migrateQrisAndHutangSchema(db);
  schemaReady = true;
}

function parseDetailBarangSafe(raw, transaksiId) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  return list.map((d, idx) => ({
    id: d.id ?? idx + 1,
    transaksi_id: transaksiId || null,
    barang_id: Number(d.barang_id),
    kode_barang: d.kode_barang || `BRG-${d.barang_id}`,
    nama_barang: d.nama_barang || "Barang",
    kategori: d.kategori || null,
    jumlah: Number(d.jumlah || 0),
    harga_satuan: Number(d.harga_satuan || 0),
    subtotal: Number(d.subtotal || 0),
  }));
}

const JAKARTA_TZ = "Asia/Jakarta";
const BULAN_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function extractJakartaParts(dateObj) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(dateObj);

  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour,
    minute: map.minute,
    second: map.second,
  };
}

function buildWibTimestampFields(unixSeconds, fallbackVal) {
  let dt = null;
  if (unixSeconds !== undefined && unixSeconds !== null && Number.isFinite(Number(unixSeconds))) {
    dt = new Date(Number(unixSeconds) * 1000);
  } else if (fallbackVal) {
    const parsed = new Date(fallbackVal);
    if (!Number.isNaN(parsed.getTime())) dt = parsed;
  }

  if (!dt) {
    return {
      tanggal: null,
      jam: null,
      tanggal_waktu: null,
      tanggal_iso_wib: null,
      tanggal_wib_label: "-",
    };
  }

  const p = extractJakartaParts(dt);
  const dayInt = Number(p.day);
  const monthName = BULAN_ID[Number(p.month) - 1] || p.month;
  const tanggal = `${p.year}-${p.month}-${p.day}`;
  const jam = `${p.hour}:${p.minute}:${p.second}`;

  return {
    tanggal,
    jam,
    tanggal_waktu: `${tanggal} ${jam}`,
    tanggal_iso_wib: `${tanggal}T${jam}+07:00`,
    tanggal_wib_label: `${dayInt} ${monthName} ${p.year}, ${jam} WIB`,
  };
}

function generateKodeHutang() {
  const p = extractJakartaParts(new Date());
  const datePart = `${p.year}${p.month}${p.day}`;
  const timePart = `${p.hour}${p.minute}${p.second}`;
  const randPart = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `HTG-${datePart}-${timePart}-${randPart}`;
}

function validateOptionalYMD(rawDate, label = "Tanggal jatuh tempo") {
  if (
    rawDate === undefined ||
    rawDate === null ||
    String(rawDate).trim() === ""
  ) {
    return null;
  }
  const str = String(rawDate).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const error = new Error(`${label} tidak valid (gunakan format YYYY-MM-DD).`);
    error.statusCode = 400;
    throw error;
  }
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    y < 2000 ||
    y > 2099 ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() + 1 !== m ||
    dt.getUTCDate() !== d
  ) {
    const error = new Error(`${label} tidak valid pada kalender.`);
    error.statusCode = 400;
    throw error;
  }
  return str;
}

function validatePositiveAmount(rawValue, label = "Nominal") {
  if (
    rawValue === undefined ||
    rawValue === null ||
    rawValue === "" ||
    typeof rawValue === "boolean" ||
    (typeof rawValue === "string" && rawValue.trim() === "")
  ) {
    const error = new Error(`${label} wajib diisi.`);
    error.statusCode = 400;
    throw error;
  }

  const num = Number(rawValue);
  if (!Number.isFinite(num) || num <= 0) {
    const error = new Error(
      `${label} harus berupa angka yang lebih besar dari nol.`
    );
    error.statusCode = 400;
    throw error;
  }

  if (num > 9_999_999_999.99) {
    const error = new Error(`${label} melebihi batas maksimum.`);
    error.statusCode = 400;
    throw error;
  }

  return Math.round(num * 100) / 100;
}

function formatHutangRow(row) {
  const ts = buildWibTimestampFields(row.tanggal_hutang_unix, row.tanggal_hutang);
  const transaksiId = row.transaksi_id ? Number(row.transaksi_id) : null;
  const detailBarang =
    row.detail_barang !== undefined
      ? parseDetailBarangSafe(row.detail_barang, transaksiId)
      : undefined;

  return {
    id: Number(row.id),
    kode_hutang: row.kode_hutang,
    transaksi_id: transaksiId,
    kode_transaksi: row.kode_transaksi || null,
    transaksi_status: row.transaksi_status || null,
    nama_pelanggan: row.nama_pelanggan,
    telepon_pelanggan: row.telepon_pelanggan || "",
    alamat_pelanggan: row.alamat_pelanggan || "",
    total_hutang: Number(row.total_hutang || 0),
    total_dibayar: Number(row.total_dibayar || 0),
    sisa_hutang: Number(row.sisa_hutang || 0),
    status: row.status,
    tanggal: ts.tanggal || row.tanggal,
    jam: ts.jam,
    tanggal_waktu: ts.tanggal_waktu || row.tanggal_waktu,
    tanggal_hutang: ts.tanggal_iso_wib || row.tanggal_hutang,
    tanggal_hutang_wib: ts.tanggal_wib_label,
    jatuh_tempo: row.jatuh_tempo || null,
    keterangan: row.keterangan || "",
    alasan_batal: row.alasan_batal || "",
    user_id: Number(row.user_id),
    nama_pencatat: row.nama_pencatat || "Pengguna",
    role_pencatat: row.role_pencatat || null,
    dibatalkan_oleh: row.dibatalkan_oleh ? Number(row.dibatalkan_oleh) : null,
    nama_pembatal: row.nama_pembatal || null,
    tanggal_batal: row.tanggal_batal || null,
    jumlah_pembayaran:
      row.jumlah_pembayaran !== undefined
        ? Number(row.jumlah_pembayaran || 0)
        : undefined,
    detail_barang: detailBarang,
    created_at: row.created_at || null,
    updated_at: row.updated_at || null,
  };
}

function formatPembayaranRow(row) {
  const ts = buildWibTimestampFields(
    row.tanggal_pemasukan_unix,
    row.tanggal_pemasukan
  );
  return {
    id: Number(row.id),
    hutang_id: Number(row.hutang_id),
    user_id: Number(row.user_id),
    nominal_bayar: Number(row.jumlah || 0),
    metode_pembayaran: row.metode_pembayaran || "tunai",
    sumber_pemasukan: row.sumber_pemasukan || "pembayaran_hutang",
    tanggal: ts.tanggal || row.tanggal,
    jam: ts.jam,
    tanggal_waktu: ts.tanggal_waktu || row.tanggal_waktu,
    tanggal_pembayaran: ts.tanggal_iso_wib || row.tanggal_pemasukan,
    tanggal_pembayaran_wib: ts.tanggal_wib_label,
    tanggal_bayar: ts.tanggal_iso_wib || row.tanggal_pemasukan,
    keterangan: row.keterangan || "",
    nama_pencatat: row.nama_pencatat || "Pengguna",
    role_pencatat: row.role_pencatat || null,
  };
}

// =============================================================================
// 1. RINGKASAN PIUTANG (Admin & Kasir)
// =============================================================================
async function getRingkasanHutang() {
  await ensureHutangSchema();

  const [rows] = await db.query(`
    SELECT
      COALESCE(SUM(CASE WHEN status IN ('belum_lunas', 'sebagian') THEN sisa_hutang ELSE 0 END), 0) AS total_piutang_aktif,
      COALESCE(SUM(CASE WHEN status != 'dibatalkan' THEN total_hutang ELSE 0 END), 0) AS total_hutang_tercatat,
      COALESCE(SUM(CASE WHEN status != 'dibatalkan' THEN total_dibayar ELSE 0 END), 0) AS total_sudah_dibayar,
      COALESCE(SUM(CASE WHEN status IN ('belum_lunas', 'sebagian') THEN 1 ELSE 0 END), 0) AS jumlah_hutang_aktif,
      COALESCE(SUM(CASE WHEN status = 'lunas' THEN 1 ELSE 0 END), 0) AS jumlah_hutang_lunas,
      COALESCE(SUM(CASE WHEN status = 'dibatalkan' THEN 1 ELSE 0 END), 0) AS jumlah_hutang_dibatalkan,
      COUNT(*) AS total_catatan_hutang
    FROM hutang
  `);

  const s = rows[0] || {};
  return {
    total_piutang_aktif: Number(s.total_piutang_aktif || 0),
    total_hutang_tercatat: Number(s.total_hutang_tercatat || 0),
    total_sudah_dibayar: Number(s.total_sudah_dibayar || 0),
    jumlah_hutang_aktif: Number(s.jumlah_hutang_aktif || 0),
    jumlah_hutang_lunas: Number(s.jumlah_hutang_lunas || 0),
    jumlah_hutang_dibatalkan: Number(s.jumlah_hutang_dibatalkan || 0),
    total_catatan_hutang: Number(s.total_catatan_hutang || 0),
  };
}

// =============================================================================
// 2. DAFTAR HUTANG PELANGGAN (Admin & Kasir)
// =============================================================================
async function getAllHutang(filters = {}) {
  await ensureHutangSchema();

  const whereClauses = [];
  const params = [];

  if (
    typeof filters.status === "string" &&
    ["belum_lunas", "sebagian", "lunas", "dibatalkan"].includes(
      filters.status.trim().toLowerCase()
    )
  ) {
    whereClauses.push("h.status = ?");
    params.push(filters.status.trim().toLowerCase());
  }

  if (
    typeof filters.tanggal === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(filters.tanggal.trim())
  ) {
    whereClauses.push("DATE(h.tanggal_hutang) = ?");
    params.push(filters.tanggal.trim());
  }

  if (typeof filters.search === "string" && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    whereClauses.push(
      `(h.kode_hutang LIKE ? OR h.nama_pelanggan LIKE ? OR COALESCE(h.telepon_pelanggan, '') LIKE ? OR COALESCE(h.keterangan, '') LIKE ?)`
    );
    params.push(q, q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const [rows] = await db.query(
    `SELECT
       h.id,
       h.kode_hutang,
       h.transaksi_id,
       t.kode_transaksi,
       t.status_pembayaran AS transaksi_status,
       t.detail_barang,
       h.nama_pelanggan,
       h.telepon_pelanggan,
       h.alamat_pelanggan,
       h.total_hutang,
       h.total_dibayar,
       h.sisa_hutang,
       h.status,
       DATE_FORMAT(h.tanggal_hutang, '%Y-%m-%d') AS tanggal,
       DATE_FORMAT(h.tanggal_hutang, '%Y-%m-%d %H:%i:%s') AS tanggal_waktu,
       UNIX_TIMESTAMP(h.tanggal_hutang) AS tanggal_hutang_unix,
       h.tanggal_hutang,
       DATE_FORMAT(h.jatuh_tempo, '%Y-%m-%d') AS jatuh_tempo,
       h.keterangan,
       h.alasan_batal,
       h.user_id,
       h.dibatalkan_oleh,
       h.tanggal_batal,
       h.created_at,
       h.updated_at,
       COALESCE(u.nama, u.username, 'Pengguna') AS nama_pencatat,
       u.role AS role_pencatat,
       COALESCE(ub.nama, ub.username) AS nama_pembatal,
       COALESCE(pay_agg.jumlah_pembayaran, 0) AS jumlah_pembayaran
     FROM hutang h
     LEFT JOIN transaksi t ON h.transaksi_id = t.id
     LEFT JOIN users u ON h.user_id = u.id
     LEFT JOIN users ub ON h.dibatalkan_oleh = ub.id
     LEFT JOIN (
       SELECT hutang_id, COUNT(*) AS jumlah_pembayaran
       FROM pemasukan
       WHERE hutang_id IS NOT NULL
         AND sumber_pemasukan = 'pembayaran_hutang'
       GROUP BY hutang_id
     ) pay_agg ON pay_agg.hutang_id = h.id
     ${whereSql}
     ORDER BY
       CASE WHEN h.status IN ('belum_lunas', 'sebagian') THEN 0 ELSE 1 END ASC,
       h.tanggal_hutang DESC,
       h.id DESC`,
    params
  );

  const ringkasan = await getRingkasanHutang();

  return {
    hutang: rows.map(formatHutangRow),
    ringkasan,
  };
}

// =============================================================================
// 3. DETAIL HUTANG + RIWAYAT PEMBAYARAN (Admin & Kasir)
// =============================================================================
async function getHutangById(id) {
  await ensureHutangSchema();

  const [rows] = await db.query(
    `SELECT
       h.id,
       h.kode_hutang,
       h.transaksi_id,
       t.kode_transaksi,
       t.status_pembayaran AS transaksi_status,
       t.detail_barang,
       h.nama_pelanggan,
       h.telepon_pelanggan,
       h.alamat_pelanggan,
       h.total_hutang,
       h.total_dibayar,
       h.sisa_hutang,
       h.status,
       DATE_FORMAT(h.tanggal_hutang, '%Y-%m-%d') AS tanggal,
       DATE_FORMAT(h.tanggal_hutang, '%Y-%m-%d %H:%i:%s') AS tanggal_waktu,
       UNIX_TIMESTAMP(h.tanggal_hutang) AS tanggal_hutang_unix,
       h.tanggal_hutang,
       DATE_FORMAT(h.jatuh_tempo, '%Y-%m-%d') AS jatuh_tempo,
       h.keterangan,
       h.alasan_batal,
       h.user_id,
       h.dibatalkan_oleh,
       h.tanggal_batal,
       h.created_at,
       h.updated_at,
       COALESCE(u.nama, u.username, 'Pengguna') AS nama_pencatat,
       u.role AS role_pencatat,
       COALESCE(ub.nama, ub.username) AS nama_pembatal
     FROM hutang h
     LEFT JOIN transaksi t ON h.transaksi_id = t.id
     LEFT JOIN users u ON h.user_id = u.id
     LEFT JOIN users ub ON h.dibatalkan_oleh = ub.id
     WHERE h.id = ?
     LIMIT 1`,
    [id]
  );

  if (rows.length === 0) {
    const error = new Error("Data utang pelanggan tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  const [payments] = await db.query(
    `SELECT
       p.id,
       p.hutang_id,
       p.user_id,
       p.jumlah,
       p.sumber_pemasukan,
       p.metode_pembayaran,
       DATE_FORMAT(p.tanggal_pemasukan, '%Y-%m-%d') AS tanggal,
       DATE_FORMAT(p.tanggal_pemasukan, '%Y-%m-%d %H:%i:%s') AS tanggal_waktu,
       UNIX_TIMESTAMP(p.tanggal_pemasukan) AS tanggal_pemasukan_unix,
       p.tanggal_pemasukan,
       p.keterangan,
       COALESCE(u.nama, u.username, 'Pengguna') AS nama_pencatat,
       u.role AS role_pencatat
     FROM pemasukan p
     LEFT JOIN users u ON p.user_id = u.id
     WHERE p.hutang_id = ?
       AND p.sumber_pemasukan = 'pembayaran_hutang'
     ORDER BY p.tanggal_pemasukan ASC, p.id ASC`,
    [id]
  );

  const formatted = formatHutangRow(rows[0]);
  const riwayatPembayaran = payments.map(formatPembayaranRow);

  return {
    ...formatted,
    jumlah_pembayaran: riwayatPembayaran.length,
    riwayat_pembayaran: riwayatPembayaran,
  };
}

// =============================================================================
// 4. TAMBAH HUTANG PELANGGAN BARU (Admin & Kasir — user_id dari JWT)
// =============================================================================
async function createHutang(authUser, payload = {}) {
  await ensureHutangSchema();

  const namaPelanggan =
    typeof payload.nama_pelanggan === "string"
      ? payload.nama_pelanggan.trim()
      : "";
  if (!namaPelanggan || namaPelanggan.length < 2) {
    const error = new Error(
      "Nama pelanggan wajib diisi (minimal 2 karakter)."
    );
    error.statusCode = 400;
    throw error;
  }
  if (namaPelanggan.length > 120) {
    const error = new Error("Nama pelanggan maksimal 120 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const teleponPelanggan =
    payload.telepon_pelanggan !== undefined &&
    payload.telepon_pelanggan !== null
      ? String(payload.telepon_pelanggan).trim()
      : "";
  if (
    teleponPelanggan &&
    !/^[0-9+\-\s()]{6,30}$/.test(teleponPelanggan)
  ) {
    const error = new Error("Format nomor telepon pelanggan tidak valid.");
    error.statusCode = 400;
    throw error;
  }

  const alamatPelanggan =
    payload.alamat_pelanggan !== undefined && payload.alamat_pelanggan !== null
      ? String(payload.alamat_pelanggan).trim()
      : "";
  if (alamatPelanggan.length > 255) {
    const error = new Error("Alamat pelanggan maksimal 255 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const totalHutang = validatePositiveAmount(
    payload.total_hutang,
    "Total utang"
  );
  const jatuhTempo = validateOptionalYMD(
    payload.jatuh_tempo,
    "Tanggal jatuh tempo"
  );

  const keterangan =
    payload.keterangan !== undefined && payload.keterangan !== null
      ? String(payload.keterangan).trim()
      : "";
  if (keterangan.length > 500) {
    const error = new Error("Keterangan utang maksimal 500 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const kodeHutang = generateKodeHutang();

  // Integrasikan dengan tabel `transaksi` agar hutang juga tercatat di Riwayat Transaksi dengan status 'pending'
  const conn = await db.getConnection();
  let newHutangId = null;
  try {
    await conn.beginTransaction();

    const [trxRes] = await conn.query(
      `INSERT INTO transaksi
        (kode_transaksi, user_id, total, metode_pembayaran, status_pembayaran,
         nama_pelanggan, catatan_pembayaran, detail_barang, stok_dikurangi, tanggal_transaksi)
       VALUES (?, ?, ?, 'hutang', 'pending', ?, ?, '[]', 0, NOW())`,
      [
        kodeHutang,
        authUser.id,
        totalHutang,
        namaPelanggan,
        keterangan ? keterangan.slice(0, 255) : "Catatan hutang dari Buku Hutang",
      ]
    );
    const linkedTransaksiId = trxRes.insertId;

    const [result] = await conn.query(
      `INSERT INTO hutang
        (kode_hutang, transaksi_id, nama_pelanggan, telepon_pelanggan, alamat_pelanggan,
         total_hutang, total_dibayar, sisa_hutang, status, tanggal_hutang, jatuh_tempo, keterangan, user_id)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'belum_lunas', NOW(), ?, ?, ?)`,
      [
        kodeHutang,
        linkedTransaksiId,
        namaPelanggan,
        teleponPelanggan || null,
        alamatPelanggan || null,
        totalHutang,
        totalHutang,
        jatuhTempo,
        keterangan || null,
        authUser.id,
      ]
    );
    newHutangId = result.insertId;

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getHutangById(newHutangId);
}

// =============================================================================
// 5. CATAT PEMBAYARAN / CICILAN HUTANG (Admin & Kasir — Atomik & Anti-Overpay)
// =============================================================================
async function recordPembayaranHutang(authUser, hutangId, payload = {}) {
  await ensureHutangSchema();

  const nominalBayar = validatePositiveAmount(
    payload.nominal_bayar,
    "Nominal pembayaran"
  );

  const metode = String(payload.metode_pembayaran || "tunai")
    .trim()
    .toLowerCase();
  if (!["tunai", "transfer", "qris"].includes(metode)) {
    const error = new Error(
      "Metode pembayaran tidak valid. Gunakan tunai, transfer, atau qris."
    );
    error.statusCode = 400;
    throw error;
  }

  const keterangan =
    payload.keterangan !== undefined && payload.keterangan !== null
      ? String(payload.keterangan).trim()
      : "";
  if (keterangan.length > 300) {
    const error = new Error("Keterangan pembayaran maksimal 300 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT * FROM hutang WHERE id = ? FOR UPDATE`,
      [hutangId]
    );

    if (rows.length === 0) {
      const error = new Error("Data utang pelanggan tidak ditemukan.");
      error.statusCode = 404;
      throw error;
    }

    const hutang = rows[0];

    if (hutang.status === "dibatalkan") {
      const error = new Error(
        "Utang yang telah dibatalkan tidak dapat menerima pembayaran."
      );
      error.statusCode = 409;
      throw error;
    }

    const currentTotal = Number(hutang.total_hutang || 0);
    const currentDibayar = Number(hutang.total_dibayar || 0);
    const currentSisa = Math.max(
      0,
      Math.round((currentTotal - currentDibayar) * 100) / 100
    );

    if (hutang.status === "lunas" || currentSisa <= 0) {
      const error = new Error("Utang ini sudah berstatus lunas sepenuhnya.");
      error.statusCode = 409;
      throw error;
    }

    if (nominalBayar > currentSisa) {
      const error = new Error(
        `Nominal pembayaran (Rp ${nominalBayar.toLocaleString(
          "id-ID"
        )}) melebihi sisa utang saat ini (Rp ${currentSisa.toLocaleString(
          "id-ID"
        )}).`
      );
      error.statusCode = 400;
      throw error;
    }

    const nextDibayar =
      Math.round((currentDibayar + nominalBayar) * 100) / 100;
    const nextSisa = Math.max(
      0,
      Math.round((currentTotal - nextDibayar) * 100) / 100
    );
    const nextStatus = nextSisa === 0 ? "lunas" : "sebagian";

    const keteranganFinal =
      keterangan ||
      `Pembayaran hutang ${hutang.kode_hutang} (${hutang.nama_pelanggan})`;

    await conn.query(
      `INSERT INTO pemasukan
        (user_id, hutang_id, transaksi_id, keterangan, jumlah, sumber_pemasukan, metode_pembayaran, tanggal_pemasukan)
       VALUES (?, ?, ?, ?, ?, 'pembayaran_hutang', ?, NOW())`,
      [
        authUser.id,
        hutangId,
        hutang.transaksi_id || null,
        keteranganFinal,
        nominalBayar,
        metode,
      ]
    );

    await conn.query(
      `UPDATE hutang
       SET total_dibayar = ?, sisa_hutang = ?, status = ?
       WHERE id = ?`,
      [nextDibayar, nextSisa, nextStatus, hutangId]
    );

    // Sinkronkan status transaksi terkait di Riwayat Transaksi TANPA membuat transaksi baru & TANPA mengurangi stok ulang
    if (hutang.transaksi_id) {
      const nextTrxStatus =
        nextStatus === "lunas" ? "berhasil" : "dibayar_sebagian";
      await conn.query(
        `UPDATE transaksi
         SET status_pembayaran = ?
         WHERE id = ?`,
        [nextTrxStatus, hutang.transaksi_id]
      );
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getHutangById(hutangId);
}

// =============================================================================
// 6. EDIT DATA UTANG (KHUSUS ADMIN)
// =============================================================================
async function updateHutangByAdmin(hutangId, payload = {}) {
  await ensureHutangSchema();

  // Status dihitung otomatis oleh sistem, bukan diubah bebas dari payload
  if (payload.status !== undefined) {
    const error = new Error(
      "Status utang dihitung otomatis oleh sistem dari pembayaran/pembatalan dan tidak dapat diubah secara manual."
    );
    error.statusCode = 400;
    throw error;
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT * FROM hutang WHERE id = ? FOR UPDATE`,
      [hutangId]
    );

    if (rows.length === 0) {
      const error = new Error("Data utang pelanggan tidak ditemukan.");
      error.statusCode = 404;
      throw error;
    }

    const old = rows[0];
    if (old.status === "dibatalkan") {
      const error = new Error(
        "Utang yang sudah dibatalkan tidak dapat diubah kembali."
      );
      error.statusCode = 409;
      throw error;
    }

    const nextNama =
      payload.nama_pelanggan !== undefined
        ? String(payload.nama_pelanggan).trim()
        : old.nama_pelanggan;
    if (!nextNama || nextNama.length < 2 || nextNama.length > 120) {
      const error = new Error("Nama pelanggan harus 2 hingga 120 karakter.");
      error.statusCode = 400;
      throw error;
    }

    const nextTelp =
      payload.telepon_pelanggan !== undefined
        ? String(payload.telepon_pelanggan || "").trim()
        : old.telepon_pelanggan || "";
    if (nextTelp && !/^[0-9+\-\s()]{6,30}$/.test(nextTelp)) {
      const error = new Error("Format nomor telepon pelanggan tidak valid.");
      error.statusCode = 400;
      throw error;
    }

    const nextAlamat =
      payload.alamat_pelanggan !== undefined
        ? String(payload.alamat_pelanggan || "").trim()
        : old.alamat_pelanggan || "";
    if (nextAlamat.length > 255) {
      const error = new Error("Alamat pelanggan maksimal 255 karakter.");
      error.statusCode = 400;
      throw error;
    }

    const nextJatuhTempo =
      payload.jatuh_tempo !== undefined
        ? validateOptionalYMD(payload.jatuh_tempo, "Tanggal jatuh tempo")
        : old.jatuh_tempo;

    const nextKet =
      payload.keterangan !== undefined
        ? String(payload.keterangan || "").trim()
        : old.keterangan || "";
    if (nextKet.length > 500) {
      const error = new Error("Keterangan utang maksimal 500 karakter.");
      error.statusCode = 400;
      throw error;
    }

    const currentDibayar = Number(old.total_dibayar || 0);
    const nextTotal =
      payload.total_hutang !== undefined
        ? validatePositiveAmount(payload.total_hutang, "Total utang")
        : Number(old.total_hutang);

    if (nextTotal < currentDibayar) {
      const error = new Error(
        `Total utang baru tidak boleh lebih kecil dari total yang sudah dibayar (Rp ${currentDibayar.toLocaleString(
          "id-ID"
        )}).`
      );
      error.statusCode = 400;
      throw error;
    }

    const nextSisa = Math.max(
      0,
      Math.round((nextTotal - currentDibayar) * 100) / 100
    );
    const nextStatus =
      nextSisa === 0
        ? "lunas"
        : currentDibayar > 0
        ? "sebagian"
        : "belum_lunas";

    await conn.query(
      `UPDATE hutang
       SET nama_pelanggan = ?,
           telepon_pelanggan = ?,
           alamat_pelanggan = ?,
           total_hutang = ?,
           sisa_hutang = ?,
           status = ?,
           jatuh_tempo = ?,
           keterangan = ?
       WHERE id = ?`,
      [
        nextNama,
        nextTelp || null,
        nextAlamat || null,
        nextTotal,
        nextSisa,
        nextStatus,
        nextJatuhTempo,
        nextKet || null,
        hutangId,
      ]
    );

    if (old.transaksi_id) {
      const nextTrxStatus =
        nextStatus === "lunas"
          ? "berhasil"
          : nextStatus === "sebagian"
          ? "dibayar_sebagian"
          : "pending";
      await conn.query(
        `UPDATE transaksi
         SET nama_pelanggan = ?,
             total = ?,
             status_pembayaran = ?
         WHERE id = ?`,
        [nextNama, nextTotal, nextTrxStatus, old.transaksi_id]
      );
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getHutangById(hutangId);
}

// =============================================================================
// 7. BATALKAN UTANG DENGAN ALASAN WAJIB (KHUSUS ADMIN)
// =============================================================================
async function cancelHutangByAdmin(adminUser, hutangId, payload = {}) {
  await ensureHutangSchema();

  const alasan =
    typeof payload.alasan_batal === "string" ? payload.alasan_batal.trim() : "";

  if (!alasan || alasan.length < 5) {
    const error = new Error(
      "Alasan pembatalan utang wajib diisi secara jelas (minimal 5 karakter)."
    );
    error.statusCode = 400;
    throw error;
  }
  if (alasan.length > 300) {
    const error = new Error("Alasan pembatalan maksimal 300 karakter.");
    error.statusCode = 400;
    throw error;
  }

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT * FROM hutang WHERE id = ? FOR UPDATE`,
      [hutangId]
    );

    if (rows.length === 0) {
      const error = new Error("Data utang pelanggan tidak ditemukan.");
      error.statusCode = 404;
      throw error;
    }

    const old = rows[0];
    if (old.status === "dibatalkan") {
      const error = new Error("Data utang ini sudah dibatalkan sebelumnya.");
      error.statusCode = 409;
      throw error;
    }
    if (old.status === "lunas") {
      const error = new Error(
        "Utang yang sudah lunas tidak dapat dibatalkan."
      );
      error.statusCode = 409;
      throw error;
    }

    await conn.query(
      `UPDATE hutang
       SET status = 'dibatalkan',
           sisa_hutang = 0,
           alasan_batal = ?,
           dibatalkan_oleh = ?,
           tanggal_batal = NOW()
       WHERE id = ?`,
      [alasan, adminUser.id, hutangId]
    );

    // Sinkronkan pembatalan pada transaksi terkait & kembalikan stok jika belum ada pembayaran masuk
    if (old.transaksi_id) {
      const [trxRows] = await conn.query(
        `SELECT * FROM transaksi WHERE id = ? FOR UPDATE`,
        [old.transaksi_id]
      );
      if (trxRows.length > 0) {
        const trx = trxRows[0];
        let nextStokDikembalikan = Number(trx.stok_dikembalikan || 0);
        if (
          Number(trx.stok_dikurangi || 0) === 1 &&
          nextStokDikembalikan === 0 &&
          Number(old.total_dibayar || 0) === 0
        ) {
          const items = parseDetailBarangSafe(trx.detail_barang, trx.id);
          for (const item of items) {
            if (item.barang_id > 0 && item.jumlah > 0) {
              await conn.query(
                `UPDATE barang SET stok = stok + ? WHERE id = ?`,
                [item.jumlah, item.barang_id]
              );
            }
          }
          nextStokDikembalikan = 1;
        }
        await conn.query(
          `UPDATE transaksi
           SET status_pembayaran = 'dibatalkan',
               deleted_at = NOW(),
               deleted_by = ?,
               stok_dikembalikan = ?
           WHERE id = ?`,
          [adminUser.id, nextStokDikembalikan, old.transaksi_id]
        );
      }
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getHutangById(hutangId);
}

module.exports = {
  ensureHutangSchema,
  getRingkasanHutang,
  getAllHutang,
  getHutangById,
  createHutang,
  recordPembayaranHutang,
  updateHutangByAdmin,
  cancelHutangByAdmin,
};

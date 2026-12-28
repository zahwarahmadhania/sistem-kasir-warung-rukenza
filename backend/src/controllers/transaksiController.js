const crypto = require("node:crypto");
const db = require("../config/database");
const {
  migratePengembalianSchema,
} = require("../migrations/migrate-pengembalian");
const { migrateHutangSchema } = require("../migrations/migrate-hutang");
const {
  migrateQrisAndHutangSchema,
} = require("../migrations/migrate-qris-hutang");

let schemaInitialized = false;

// Cache pencegahan transaksi ganda (Idempotency & In-Flight Lock)
const inFlightRequests = new Set();
const processedIdempotencyKeys = new Map();
const IDEMPOTENCY_TTL_MS = 60 * 1000;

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
  if (
    unixSeconds !== undefined &&
    unixSeconds !== null &&
    Number.isFinite(Number(unixSeconds))
  ) {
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

function cleanupIdempotencyCache() {
  const now = Date.now();
  for (const [key, timestamp] of processedIdempotencyKeys.entries()) {
    if (now - timestamp > IDEMPOTENCY_TTL_MS) {
      processedIdempotencyKeys.delete(key);
    }
  }
}

/**
 * Konfigurasi publik QRIS Mitra Warung Rukenza (tanpa Midtrans)
 */
function getQrisMitraConfig() {
  return {
    aktif: true,
    nama_merchant: "Warung Rukenza",
    penyedia: "QRIS Mitra Warung Rukenza",
    image_url: "/qris-mitra.svg",
    instruksi:
      "Tunjukkan QRIS Mitra Warung Rukenza kepada pelanggan untuk dipindai, lalu pastikan bukti pembayaran berhasil diterima sebelum Kasir menekan tombol konfirmasi.",
  };
}

/**
 * Helper aman untuk mem-parsing kolom JSON `transaksi.detail_barang`
 */
function parseDetailBarang(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Sanitasi item detail_barang untuk respons API POS & Riwayat
 * (Menyembunyikan `harga_beli_satuan` agar rahasia kulak tidak pernah terkirim ke Kasir)
 */
function formatPublicDetailItems(raw, transaksiId) {
  return parseDetailBarang(raw).map((d, idx) => ({
    id: d.id ?? idx + 1,
    transaksi_id: transaksiId,
    barang_id: Number(d.barang_id),
    kode_barang: d.kode_barang || `BRG-${d.barang_id}`,
    nama_barang: d.nama_barang || "Barang",
    kategori: d.kategori || null,
    jumlah: Number(d.jumlah || 0),
    harga_satuan: Number(d.harga_satuan || 0),
    subtotal: Number(d.subtotal || 0),
  }));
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

/**
 * Memastikan seluruh kolom transaksi, pengembalian, hutang, dan QRIS Mitra tersedia di MySQL.
 */
async function ensureTransaksiSchema() {
  if (schemaInitialized) return;

  const [cols] = await db.query(
    `SELECT COLUMN_NAME
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND LOWER(TABLE_NAME) = 'transaksi'`
  );
  const existingCols = new Set(cols.map((c) => c.COLUMN_NAME.toLowerCase()));

  const columnsToAdd = [
    ["uang_diterima", "DECIMAL(12, 2) NULL DEFAULT NULL"],
    ["kembalian", "DECIMAL(12, 2) NULL DEFAULT NULL"],
    ["detail_barang", "JSON NULL DEFAULT NULL"],
    ["stok_dikurangi", "TINYINT(1) NOT NULL DEFAULT 0"],
    ["stok_dikembalikan", "TINYINT(1) NOT NULL DEFAULT 0"],
    ["deleted_at", "TIMESTAMP NULL DEFAULT NULL"],
    ["deleted_by", "INT NULL DEFAULT NULL"],
  ];

  for (const [colName, colDef] of columnsToAdd) {
    if (!existingCols.has(colName)) {
      await db.query(`ALTER TABLE transaksi ADD COLUMN ${colName} ${colDef}`);
    }
  }

  if (!existingCols.has("stok_dikurangi")) {
    await db.query(
      `UPDATE transaksi SET stok_dikurangi = 1 WHERE status_pembayaran = 'berhasil'`
    );
  }

  await migratePengembalianSchema(db);
  await migrateHutangSchema(db);
  await migrateQrisAndHutangSchema(db);

  schemaInitialized = true;
}

// Membuat kode transaksi unik: TRX-YYYYMMDD-HHMMSS-XXXX (WIB)
function generateKodeTransaksi() {
  const p = extractJakartaParts(new Date());
  const datePart = `${p.year}${p.month}${p.day}`;
  const timePart = `${p.hour}${p.minute}${p.second}`;
  const randPart = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `TRX-${datePart}-${timePart}-${randPart}`;
}

/**
 * Mengambil detail satu transaksi beserta daftar item, info konfirmasi QRIS Mitra,
 * dan info Buku Hutang + riwayat pembayaran cicilan (jika transaksi hutang).
 */
async function getTransaksiById(user, id) {
  await ensureTransaksiSchema();

  const [rows] = await db.query(
    `SELECT
       t.id,
       t.kode_transaksi,
       t.user_id,
       t.total,
       t.metode_pembayaran,
       t.status_pembayaran,
       t.status_pengembalian,
       t.tanggal_transaksi,
       UNIX_TIMESTAMP(t.tanggal_transaksi) AS tanggal_transaksi_unix,
       t.uang_diterima,
       t.kembalian,
       t.detail_barang,
       t.nama_pelanggan,
       t.catatan_pembayaran,
       t.dikonfirmasi_oleh,
       t.waktu_konfirmasi,
       UNIX_TIMESTAMP(t.waktu_konfirmasi) AS waktu_konfirmasi_unix,
       t.stok_dikurangi,
       t.stok_dikembalikan,
       t.deleted_at,
       t.deleted_by,
       COALESCE(u.nama, u.username, 'Kasir') AS nama_kasir,
       u.username AS username_kasir,
       COALESCE(ud.nama, ud.username) AS nama_penghapus,
       COALESCE(uk.nama, uk.username) AS nama_konfirmator,
       h.id AS hutang_id,
       h.kode_hutang,
       h.nama_pelanggan AS hutang_nama_pelanggan,
       h.telepon_pelanggan AS hutang_telepon_pelanggan,
       h.total_dibayar AS hutang_total_dibayar,
       h.sisa_hutang AS hutang_sisa_hutang,
       h.status AS hutang_status,
       DATE_FORMAT(h.jatuh_tempo, '%Y-%m-%d') AS hutang_jatuh_tempo
     FROM transaksi t
     LEFT JOIN users u ON t.user_id = u.id
     LEFT JOIN users ud ON t.deleted_by = ud.id
     LEFT JOIN users uk ON t.dikonfirmasi_oleh = uk.id
     LEFT JOIN hutang h ON h.transaksi_id = t.id
     WHERE t.id = ?
     LIMIT 1`,
    [id]
  );

  if (rows.length === 0) {
    const error = new Error("Transaksi tidak ditemukan");
    error.statusCode = 404;
    throw error;
  }

  const trx = rows[0];

  if (
    user &&
    user.role === "kasir" &&
    Number(trx.user_id) !== Number(user.id)
  ) {
    const error = new Error(
      "Akses ditolak. Anda hanya dapat melihat detail transaksi milik Anda sendiri."
    );
    error.statusCode = 403;
    throw error;
  }

  const [retRows] = await db.query(
    `SELECT barang_id, COALESCE(SUM(jumlah_dikembalikan), 0) AS sudah_dikembalikan
     FROM detail_pengembalian
     WHERE transaksi_id = ?
     GROUP BY barang_id`,
    [trx.id]
  );
  const retMap = new Map(
    retRows.map((r) => [Number(r.barang_id), Number(r.sudah_dikembalikan || 0)])
  );

  const [refundAgg] = await db.query(
    `SELECT COALESCE(SUM(total_refund), 0) AS total_direfund,
            COALESCE(SUM(total_qty_dikembalikan), 0) AS total_qty_direfund
     FROM pengembalian
     WHERE transaksi_id = ?`,
    [trx.id]
  );

  let riwayatPembayaranHutang = [];
  if (trx.hutang_id) {
    const [payRows] = await db.query(
      `SELECT
         p.id,
         p.hutang_id,
         p.transaksi_id,
         p.user_id,
         p.jumlah,
         p.metode_pembayaran,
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
      [trx.hutang_id]
    );
    riwayatPembayaranHutang = payRows.map((p) => {
      const ts = buildWibTimestampFields(
        p.tanggal_pemasukan_unix,
        p.tanggal_pemasukan
      );
      return {
        id: Number(p.id),
        hutang_id: Number(p.hutang_id),
        transaksi_id: p.transaksi_id ? Number(p.transaksi_id) : Number(trx.id),
        nominal_bayar: Number(p.jumlah || 0),
        metode_pembayaran: p.metode_pembayaran || "tunai",
        tanggal_waktu: ts.tanggal_waktu || p.tanggal_waktu,
        tanggal_pembayaran: ts.tanggal_iso_wib || p.tanggal_pemasukan,
        tanggal_pembayaran_wib: ts.tanggal_wib_label,
        keterangan: p.keterangan || "",
        nama_pencatat: p.nama_pencatat || "Pengguna",
        role_pencatat: p.role_pencatat || null,
      };
    });
  }

  const details = formatPublicDetailItems(trx.detail_barang, trx.id).map(
    (item) => {
      const sudah = retMap.get(Number(item.barang_id)) || 0;
      const sisa = Math.max(0, Number(item.jumlah || 0) - sudah);
      return {
        ...item,
        sudah_dikembalikan: sudah,
        sisa_dapat_dikembalikan: sisa,
      };
    }
  );

  const totalDirefund = Number(refundAgg[0]?.total_direfund || 0);
  const totalQtyDirefund = Number(refundAgg[0]?.total_qty_direfund || 0);
  const sisaQtyBisaDirefund = details.reduce(
    (acc, d) => acc + Number(d.sisa_dapat_dikembalikan || 0),
    0
  );

  const trxTs = buildWibTimestampFields(
    trx.tanggal_transaksi_unix,
    trx.tanggal_transaksi
  );
  const konfTs = trx.waktu_konfirmasi
    ? buildWibTimestampFields(trx.waktu_konfirmasi_unix, trx.waktu_konfirmasi)
    : null;

  return {
    id: Number(trx.id),
    kode_transaksi: trx.kode_transaksi,
    user_id: Number(trx.user_id),
    total: Number(trx.total),
    metode_pembayaran: trx.metode_pembayaran,
    status_pembayaran: trx.status_pembayaran,
    status_pengembalian: trx.status_pengembalian || "tidak_ada",
    tanggal_transaksi: trxTs.tanggal_iso_wib || trx.tanggal_transaksi,
    tanggal_transaksi_wib: trxTs.tanggal_wib_label,
    uang_diterima:
      trx.uang_diterima !== null ? Number(trx.uang_diterima) : null,
    kembalian: trx.kembalian !== null ? Number(trx.kembalian) : null,
    nama_pelanggan: trx.nama_pelanggan || trx.hutang_nama_pelanggan || null,
    catatan_pembayaran: trx.catatan_pembayaran || null,
    dikonfirmasi_oleh: trx.dikonfirmasi_oleh
      ? Number(trx.dikonfirmasi_oleh)
      : null,
    nama_konfirmator: trx.nama_konfirmator || null,
    waktu_konfirmasi: konfTs ? konfTs.tanggal_iso_wib : null,
    waktu_konfirmasi_wib: konfTs ? konfTs.tanggal_wib_label : null,
    nama_kasir: trx.nama_kasir,
    username_kasir: trx.username_kasir,
    stok_dikurangi: Number(trx.stok_dikurangi || 0),
    stok_dikembalikan: Number(trx.stok_dikembalikan || 0),
    deleted_at: trx.deleted_at || null,
    deleted_by: trx.deleted_by ? Number(trx.deleted_by) : null,
    nama_penghapus: trx.nama_penghapus || null,
    bisa_dihapus: trx.status_pembayaran !== "dibatalkan" && !trx.deleted_at,
    bisa_dikonfirmasi_manual:
      trx.status_pembayaran === "pending" &&
      ["qris", "transfer"].includes(trx.metode_pembayaran),
    hutang_id: trx.hutang_id ? Number(trx.hutang_id) : null,
    kode_hutang: trx.kode_hutang || null,
    telepon_pelanggan: trx.hutang_telepon_pelanggan || null,
    jatuh_tempo: trx.hutang_jatuh_tempo || null,
    hutang_status: trx.hutang_status || null,
    total_dibayar: trx.hutang_id
      ? Number(trx.hutang_total_dibayar || 0)
      : trx.status_pembayaran === "berhasil"
      ? Number(trx.total)
      : 0,
    sisa_hutang: trx.hutang_id ? Number(trx.hutang_sisa_hutang || 0) : 0,
    riwayat_pembayaran: riwayatPembayaranHutang,
    total_direfund: totalDirefund,
    total_qty_direfund: totalQtyDirefund,
    sisa_qty_bisa_direfund: sisaQtyBisaDirefund,
    bisa_direfund:
      trx.status_pembayaran === "berhasil" &&
      details.length > 0 &&
      sisaQtyBisaDirefund > 0,
    jumlah_item: details.reduce((acc, d) => acc + Number(d.jumlah || 0), 0),
    detail_barang: details,
  };
}

/**
 * Mengambil daftar riwayat transaksi beserta rincian barang & status hutang terintegrasi
 */
async function getAllTransaksi(user, filters = {}) {
  await ensureTransaksiSchema();

  const whereClauses = [];
  const params = [];

  if (user.role === "kasir") {
    whereClauses.push("t.user_id = ?");
    params.push(user.id);
  }

  if (
    filters.status &&
    ["pending", "dibayar_sebagian", "berhasil", "gagal", "dibatalkan"].includes(
      filters.status
    )
  ) {
    whereClauses.push("t.status_pembayaran = ?");
    params.push(filters.status);
  } else if (
    filters.status &&
    ["dikembalikan_sebagian", "dikembalikan"].includes(filters.status)
  ) {
    whereClauses.push("t.status_pengembalian = ?");
    params.push(filters.status);
  }

  if (
    filters.metode &&
    ["tunai", "transfer", "qris", "hutang"].includes(filters.metode)
  ) {
    whereClauses.push("t.metode_pembayaran = ?");
    params.push(filters.metode);
  }

  if (filters.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(filters.tanggal)) {
    whereClauses.push("DATE(t.tanggal_transaksi) = ?");
    params.push(filters.tanggal);
  }

  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    whereClauses.push(
      `(t.kode_transaksi LIKE ? OR COALESCE(u.nama, u.username, '') LIKE ? OR COALESCE(t.nama_pelanggan, h.nama_pelanggan, '') LIKE ?)`
    );
    params.push(q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const [rows] = await db.query(
    `SELECT
       t.id,
       t.kode_transaksi,
       t.user_id,
       t.total,
       t.metode_pembayaran,
       t.status_pembayaran,
       t.status_pengembalian,
       t.tanggal_transaksi,
       UNIX_TIMESTAMP(t.tanggal_transaksi) AS tanggal_transaksi_unix,
       t.uang_diterima,
       t.kembalian,
       t.detail_barang,
       t.nama_pelanggan,
       t.catatan_pembayaran,
       t.dikonfirmasi_oleh,
       t.waktu_konfirmasi,
       UNIX_TIMESTAMP(t.waktu_konfirmasi) AS waktu_konfirmasi_unix,
       t.stok_dikurangi,
       t.stok_dikembalikan,
       t.deleted_at,
       t.deleted_by,
       COALESCE(u.nama, u.username, 'Kasir') AS nama_kasir,
       u.username AS username_kasir,
       COALESCE(ud.nama, ud.username) AS nama_penghapus,
       COALESCE(uk.nama, uk.username) AS nama_konfirmator,
       h.id AS hutang_id,
       h.kode_hutang,
       h.nama_pelanggan AS hutang_nama_pelanggan,
       h.total_dibayar AS hutang_total_dibayar,
       h.sisa_hutang AS hutang_sisa_hutang,
       h.status AS hutang_status
     FROM transaksi t
     LEFT JOIN users u ON t.user_id = u.id
     LEFT JOIN users ud ON t.deleted_by = ud.id
     LEFT JOIN users uk ON t.dikonfirmasi_oleh = uk.id
     LEFT JOIN hutang h ON h.transaksi_id = t.id
     ${whereSql}
     ORDER BY t.tanggal_transaksi DESC, t.id DESC`,
    params
  );

  if (rows.length === 0) {
    return {
      transaksi: [],
      ringkasan: {
        total_transaksi: 0,
        transaksi_berhasil: 0,
        transaksi_pending: 0,
        transaksi_dibayar_sebagian: 0,
        total_nominal_berhasil: 0,
      },
    };
  }

  const trxIds = rows.map((r) => r.id);
  const [refundHeaderRows] = await db.query(
    `SELECT transaksi_id,
            COALESCE(SUM(total_refund), 0) AS total_direfund,
            COALESCE(SUM(total_qty_dikembalikan), 0) AS total_qty_direfund
     FROM pengembalian
     WHERE transaksi_id IN (?)
     GROUP BY transaksi_id`,
    [trxIds]
  );
  const refundHeaderMap = new Map(
    refundHeaderRows.map((r) => [
      Number(r.transaksi_id),
      {
        total_direfund: Number(r.total_direfund || 0),
        total_qty_direfund: Number(r.total_qty_direfund || 0),
      },
    ])
  );

  const [refundDetailRows] = await db.query(
    `SELECT transaksi_id, barang_id,
            COALESCE(SUM(jumlah_dikembalikan), 0) AS sudah_dikembalikan
     FROM detail_pengembalian
     WHERE transaksi_id IN (?)
     GROUP BY transaksi_id, barang_id`,
    [trxIds]
  );
  const refundItemMap = new Map();
  for (const rd of refundDetailRows) {
    refundItemMap.set(
      `${Number(rd.transaksi_id)}:${Number(rd.barang_id)}`,
      Number(rd.sudah_dikembalikan || 0)
    );
  }

  const transaksiList = rows.map((r) => {
    const items = formatPublicDetailItems(r.detail_barang, r.id).map((item) => {
      const sudah =
        refundItemMap.get(`${Number(r.id)}:${Number(item.barang_id)}`) || 0;
      const sisa = Math.max(0, Number(item.jumlah || 0) - sudah);
      return {
        ...item,
        sudah_dikembalikan: sudah,
        sisa_dapat_dikembalikan: sisa,
      };
    });
    const refAgg = refundHeaderMap.get(Number(r.id)) || {
      total_direfund: 0,
      total_qty_direfund: 0,
    };
    const sisaQty = items.reduce(
      (acc, i) => acc + Number(i.sisa_dapat_dikembalikan || 0),
      0
    );
    const trxTs = buildWibTimestampFields(
      r.tanggal_transaksi_unix,
      r.tanggal_transaksi
    );
    const konfTs = r.waktu_konfirmasi
      ? buildWibTimestampFields(r.waktu_konfirmasi_unix, r.waktu_konfirmasi)
      : null;

    return {
      id: Number(r.id),
      kode_transaksi: r.kode_transaksi,
      user_id: Number(r.user_id),
      total: Number(r.total),
      metode_pembayaran: r.metode_pembayaran,
      status_pembayaran: r.status_pembayaran,
      status_pengembalian: r.status_pengembalian || "tidak_ada",
      tanggal_transaksi: trxTs.tanggal_iso_wib || r.tanggal_transaksi,
      tanggal_transaksi_wib: trxTs.tanggal_wib_label,
      uang_diterima:
        r.uang_diterima !== null ? Number(r.uang_diterima) : null,
      kembalian: r.kembalian !== null ? Number(r.kembalian) : null,
      nama_pelanggan: r.nama_pelanggan || r.hutang_nama_pelanggan || null,
      catatan_pembayaran: r.catatan_pembayaran || null,
      dikonfirmasi_oleh: r.dikonfirmasi_oleh
        ? Number(r.dikonfirmasi_oleh)
        : null,
      nama_konfirmator: r.nama_konfirmator || null,
      waktu_konfirmasi: konfTs ? konfTs.tanggal_iso_wib : null,
      waktu_konfirmasi_wib: konfTs ? konfTs.tanggal_wib_label : null,
      nama_kasir: r.nama_kasir,
      username_kasir: r.username_kasir,
      stok_dikurangi: Number(r.stok_dikurangi || 0),
      stok_dikembalikan: Number(r.stok_dikembalikan || 0),
      deleted_at: r.deleted_at || null,
      deleted_by: r.deleted_by ? Number(r.deleted_by) : null,
      nama_penghapus: r.nama_penghapus || null,
      bisa_dihapus: r.status_pembayaran !== "dibatalkan" && !r.deleted_at,
      bisa_dikonfirmasi_manual:
        r.status_pembayaran === "pending" &&
        ["qris", "transfer"].includes(r.metode_pembayaran),
      hutang_id: r.hutang_id ? Number(r.hutang_id) : null,
      kode_hutang: r.kode_hutang || null,
      hutang_status: r.hutang_status || null,
      total_dibayar: r.hutang_id
        ? Number(r.hutang_total_dibayar || 0)
        : r.status_pembayaran === "berhasil"
        ? Number(r.total)
        : 0,
      sisa_hutang: r.hutang_id ? Number(r.hutang_sisa_hutang || 0) : 0,
      total_direfund: refAgg.total_direfund,
      total_qty_direfund: refAgg.total_qty_direfund,
      sisa_qty_bisa_direfund: sisaQty,
      bisa_direfund:
        r.status_pembayaran === "berhasil" && items.length > 0 && sisaQty > 0,
      jumlah_item: items.reduce((acc, i) => acc + Number(i.jumlah || 0), 0),
      detail_barang: items,
    };
  });

  const berhasilList = transaksiList.filter(
    (t) => t.status_pembayaran === "berhasil"
  );
  const pendingList = transaksiList.filter(
    (t) => t.status_pembayaran === "pending"
  );
  const sebagianList = transaksiList.filter(
    (t) => t.status_pembayaran === "dibayar_sebagian"
  );

  return {
    transaksi: transaksiList,
    ringkasan: {
      total_transaksi: transaksiList.length,
      transaksi_berhasil: berhasilList.length,
      transaksi_pending: pendingList.length,
      transaksi_dibayar_sebagian: sebagianList.length,
      total_nominal_berhasil: berhasilList.reduce(
        (acc, t) => acc + Number(t.total || 0),
        0
      ),
    },
  };
}

/**
 * Menyimpan transaksi baru ke database MySQL:
 * - 'tunai': langsung 'berhasil' & stok dikurangi (stok_dikurangi = 1).
 * - 'qris' / 'transfer' (QRIS Mitra / Transfer Manual):
 *   - Jika konfirmasi_langsung === true: langsung 'berhasil', catat konfirmator & waktu konfirmasi, kurangi stok (stok_dikurangi = 1).
 *   - Jika konfirmasi_langsung === false: disimpan sebagai 'pending' (stok_dikurangi = 0), stok baru dikurangi saat Kasir menekan Konfirmasi Bayar.
 * - 'hutang' (Terintegrasi Buku Hutang <-> Riwayat Transaksi):
 *   - Disimpan sebagai 'pending' pada tabel `transaksi` DAN membuat catatan terhubung di tabel `hutang` (`transaksi_id`).
 *   - Stok barang LANGSUNG dikurangi saat transaksi hutang pertama kali dibuat (`stok_dikurangi = 1`).
 */
async function createTransaksi(user, payload = {}) {
  await ensureTransaksiSchema();
  cleanupIdempotencyCache();

  const {
    items,
    metode_pembayaran,
    uang_diterima,
    idempotency_key,
    konfirmasi_langsung = false,
    catatan_pembayaran,
    nama_pelanggan,
    telepon_pelanggan,
    alamat_pelanggan,
    jatuh_tempo,
    keterangan,
  } = payload;

  if (!Array.isArray(items) || items.length === 0) {
    const error = new Error(
      "Keranjang belanja kosong. Pilih minimal satu barang untuk bertransaksi."
    );
    error.statusCode = 400;
    throw error;
  }

  const metode = String(metode_pembayaran || "tunai").toLowerCase();
  if (!["tunai", "transfer", "qris", "hutang"].includes(metode)) {
    const error = new Error(
      "Metode pembayaran tidak valid. Gunakan tunai, qris, transfer, atau hutang."
    );
    error.statusCode = 400;
    throw error;
  }

  let namaPelangganClean = null;
  let teleponPelangganClean = null;
  let alamatPelangganClean = null;
  let jatuhTempoClean = null;
  let keteranganClean = null;
  let catatanPembayaranClean =
    catatan_pembayaran !== undefined && catatan_pembayaran !== null
      ? String(catatan_pembayaran).trim().slice(0, 255) || null
      : null;

  if (metode === "hutang") {
    namaPelangganClean =
      typeof nama_pelanggan === "string" ? nama_pelanggan.trim() : "";
    if (!namaPelangganClean || namaPelangganClean.length < 2) {
      const error = new Error(
        "Nama pelanggan wajib diisi (minimal 2 karakter) untuk transaksi hutang."
      );
      error.statusCode = 400;
      throw error;
    }
    if (namaPelangganClean.length > 120) {
      const error = new Error("Nama pelanggan maksimal 120 karakter.");
      error.statusCode = 400;
      throw error;
    }

    teleponPelangganClean =
      telepon_pelanggan !== undefined && telepon_pelanggan !== null
        ? String(telepon_pelanggan).trim()
        : "";
    if (
      teleponPelangganClean &&
      !/^[0-9+\-\s()]{6,30}$/.test(teleponPelangganClean)
    ) {
      const error = new Error("Format nomor telepon pelanggan tidak valid.");
      error.statusCode = 400;
      throw error;
    }

    alamatPelangganClean =
      alamat_pelanggan !== undefined && alamat_pelanggan !== null
        ? String(alamat_pelanggan).trim()
        : "";
    if (alamatPelangganClean.length > 255) {
      const error = new Error("Alamat pelanggan maksimal 255 karakter.");
      error.statusCode = 400;
      throw error;
    }

    jatuhTempoClean = validateOptionalYMD(
      jatuh_tempo,
      "Tanggal jatuh tempo"
    );

    keteranganClean =
      keterangan !== undefined && keterangan !== null
        ? String(keterangan).trim()
        : "";
    if (keteranganClean.length > 500) {
      const error = new Error("Keterangan hutang maksimal 500 karakter.");
      error.statusCode = 400;
      throw error;
    }
  }

  const consolidatedMap = new Map();
  for (const rawItem of items) {
    const barangId = Number(rawItem?.barang_id ?? rawItem?.id);
    const jumlah = Number(rawItem?.jumlah ?? rawItem?.quantity);

    if (
      !Number.isInteger(barangId) ||
      barangId <= 0 ||
      !Number.isInteger(jumlah) ||
      jumlah <= 0
    ) {
      const error = new Error(
        "ID barang dan jumlah pembelian harus berupa bilangan bulat positif lebih dari nol."
      );
      error.statusCode = 400;
      throw error;
    }

    consolidatedMap.set(
      barangId,
      (consolidatedMap.get(barangId) || 0) + jumlah
    );
  }

  const lockKey = idempotency_key
    ? `key:${user.id}:${String(idempotency_key).trim()}`
    : null;

  if (lockKey) {
    if (inFlightRequests.has(lockKey) || processedIdempotencyKeys.has(lockKey)) {
      const error = new Error(
        "Transaksi ini sedang diproses atau sudah berhasil disimpan (mencegah transaksi ganda)."
      );
      error.statusCode = 409;
      throw error;
    }
    inFlightRequests.add(lockKey);
  }

  const conn = await db.getConnection();
  let transaksiId = null;

  try {
    await conn.beginTransaction();

    const barangIds = Array.from(consolidatedMap.keys());

    // Kunci baris barang dengan FOR UPDATE
    const [dbBarangRows] = await conn.query(
      `SELECT id, kode_barang, nama_barang, kategori, harga_beli, harga_jual, stok
       FROM barang
       WHERE id IN (?)
       FOR UPDATE`,
      [barangIds]
    );

    const barangMap = new Map(dbBarangRows.map((b) => [Number(b.id), b]));

    let totalBelanja = 0;
    const verifiedDetails = [];

    for (const [barangId, jumlahDiminta] of consolidatedMap.entries()) {
      const dbBarang = barangMap.get(barangId);
      if (!dbBarang) {
        const error = new Error(
          `Barang dengan ID ${barangId} tidak ditemukan di database.`
        );
        error.statusCode = 404;
        throw error;
      }

      const stokTersedia = Number(dbBarang.stok);
      if (jumlahDiminta > stokTersedia) {
        const error = new Error(
          `Stok barang "${dbBarang.nama_barang}" tidak mencukupi (Tersedia: ${stokTersedia} unit, Diminta: ${jumlahDiminta} unit).`
        );
        error.statusCode = 400;
        throw error;
      }

      const hargaSatuan = Number(dbBarang.harga_jual);
      const hargaBeliSatuan =
        dbBarang.harga_beli !== null && dbBarang.harga_beli !== undefined
          ? Number(dbBarang.harga_beli)
          : null;
      const subtotal = hargaSatuan * jumlahDiminta;
      totalBelanja += subtotal;

      verifiedDetails.push({
        id: verifiedDetails.length + 1,
        barang_id: barangId,
        kode_barang: dbBarang.kode_barang,
        nama_barang: dbBarang.nama_barang,
        kategori: dbBarang.kategori || null,
        jumlah: jumlahDiminta,
        harga_satuan: hargaSatuan,
        harga_beli_satuan: hargaBeliSatuan,
        subtotal,
      });
    }

    let statusPembayaran = "pending";
    let uangDiterimaFinal = null;
    let kembalianFinal = null;
    let stokDikurangiFlag = 0;
    let dikonfirmasiOleh = null;
    let setWaktuKonfirmasi = false;

    if (metode === "tunai") {
      if (
        uang_diterima === undefined ||
        uang_diterima === null ||
        uang_diterima === ""
      ) {
        const error = new Error(
          "Jumlah uang tunai yang diterima wajib diisi untuk pembayaran tunai."
        );
        error.statusCode = 400;
        throw error;
      }

      const nominalUang = Number(uang_diterima);
      if (!Number.isFinite(nominalUang) || nominalUang < 0) {
        const error = new Error("Jumlah uang yang diterima tidak valid.");
        error.statusCode = 400;
        throw error;
      }

      if (nominalUang < totalBelanja) {
        const error = new Error(
          `Uang yang diterima (Rp ${nominalUang.toLocaleString(
            "id-ID"
          )}) kurang dari total belanja (Rp ${totalBelanja.toLocaleString(
            "id-ID"
          )}).`
        );
        error.statusCode = 400;
        throw error;
      }

      statusPembayaran = "berhasil";
      uangDiterimaFinal = nominalUang;
      kembalianFinal = nominalUang - totalBelanja;
      stokDikurangiFlag = 1;
    } else if (metode === "hutang") {
      // Transaksi hutang langsung tercatat dengan status 'pending' dan stok LANGSUNG berkurang
      statusPembayaran = "pending";
      stokDikurangiFlag = 1;
    } else if (konfirmasi_langsung === true) {
      // QRIS Mitra / Transfer yang sudah diverifikasi langsung oleh Kasir
      statusPembayaran = "berhasil";
      stokDikurangiFlag = 1;
      dikonfirmasiOleh = user.id;
      setWaktuKonfirmasi = true;
      if (!catatanPembayaranClean) {
        catatanPembayaranClean =
          metode === "qris"
            ? "Dikonfirmasi langsung oleh kasir via QRIS Mitra Warung Rukenza"
            : "Dikonfirmasi langsung oleh kasir via Transfer Bank Manual";
      }
    }

    const kodeTransaksi = generateKodeTransaksi();

    const [insertTrxResult] = await conn.query(
      `INSERT INTO transaksi
        (kode_transaksi, user_id, total, metode_pembayaran, status_pembayaran,
         uang_diterima, kembalian, detail_barang, nama_pelanggan, catatan_pembayaran,
         dikonfirmasi_oleh, waktu_konfirmasi, stok_dikurangi, tanggal_transaksi)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${
         setWaktuKonfirmasi ? "NOW()" : "NULL"
       }, ?, NOW())`,
      [
        kodeTransaksi,
        user.id,
        totalBelanja,
        metode,
        statusPembayaran,
        uangDiterimaFinal,
        kembalianFinal,
        JSON.stringify(verifiedDetails),
        namaPelangganClean,
        catatanPembayaranClean,
        dikonfirmasiOleh,
        stokDikurangiFlag,
      ]
    );

    transaksiId = insertTrxResult.insertId;

    // Kurangi stok secara atomik jika stokDikurangiFlag === 1 (Tunai, Hutang, atau QRIS/Transfer konfirmasi langsung)
    if (stokDikurangiFlag === 1) {
      for (const item of verifiedDetails) {
        const [upd] = await conn.query(
          `UPDATE barang
           SET stok = stok - ?
           WHERE id = ? AND stok >= ?`,
          [item.jumlah, item.barang_id, item.jumlah]
        );

        if (upd.affectedRows === 0) {
          const error = new Error(
            `Gagal memperbarui stok untuk barang "${item.nama_barang}".`
          );
          error.statusCode = 409;
          throw error;
        }
      }
    }

    // Jika metode === 'hutang', buat catatan terintegrasi di tabel `hutang` menggunakan transaksi_id yang sama
    if (metode === "hutang") {
      const ringkasanBarang = verifiedDetails
        .map((d) => `${d.nama_barang} (${d.jumlah}x)`)
        .join(", ");
      const ketHutang =
        keteranganClean || `Transaksi POS ${kodeTransaksi}: ${ringkasanBarang}`.slice(0, 500);

      await conn.query(
        `INSERT INTO hutang
          (kode_hutang, transaksi_id, nama_pelanggan, telepon_pelanggan, alamat_pelanggan,
           total_hutang, total_dibayar, sisa_hutang, status, tanggal_hutang, jatuh_tempo, keterangan, user_id)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'belum_lunas', NOW(), ?, ?, ?)`,
        [
          kodeTransaksi,
          transaksiId,
          namaPelangganClean,
          teleponPelangganClean || null,
          alamatPelangganClean || null,
          totalBelanja,
          totalBelanja,
          jatuhTempoClean,
          ketHutang,
          user.id,
        ]
      );
    }

    await conn.commit();

    if (lockKey) {
      processedIdempotencyKeys.set(lockKey, Date.now());
    }
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    if (lockKey) {
      inFlightRequests.delete(lockKey);
    }
    conn.release();
  }

  return getTransaksiById(user, transaksiId);
}

/**
 * Konfirmasi pembayaran manual oleh Kasir/Admin untuk transaksi QRIS Mitra atau Transfer Bank
 * yang sebelumnya disimpan berstatus 'pending'.
 * - Atomik & idempoten: stok dikurangi tepat 1 kali jika stok_dikurangi === 0.
 * - Tidak berlaku untuk transaksi 'hutang' (pelunasan hutang wajib melalui modul pembayaran cicilan).
 */
async function confirmManualPayment(user, transaksiId, payload = {}) {
  await ensureTransaksiSchema();

  const catatanInput =
    payload && typeof payload.catatan_pembayaran === "string"
      ? payload.catatan_pembayaran.trim().slice(0, 255)
      : "";

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    const [trxRows] = await conn.query(
      `SELECT * FROM transaksi WHERE id = ? FOR UPDATE`,
      [transaksiId]
    );

    if (trxRows.length === 0) {
      const error = new Error("Transaksi tidak ditemukan.");
      error.statusCode = 404;
      throw error;
    }

    const trx = trxRows[0];

    if (
      user &&
      user.role === "kasir" &&
      Number(trx.user_id) !== Number(user.id)
    ) {
      const error = new Error(
        "Akses ditolak. Kasir hanya dapat mengonfirmasi transaksi miliknya sendiri."
      );
      error.statusCode = 403;
      throw error;
    }

    if (trx.metode_pembayaran === "hutang") {
      const error = new Error(
        "Transaksi hutang harus dilunasi melalui pencatatan pembayaran/cicilan Buku Hutang."
      );
      error.statusCode = 400;
      throw error;
    }

    if (trx.metode_pembayaran === "tunai") {
      const error = new Error(
        "Transaksi tunai tidak memerlukan konfirmasi pembayaran manual."
      );
      error.statusCode = 400;
      throw error;
    }

    if (trx.status_pembayaran === "berhasil") {
      await conn.commit();
      const existing = await getTransaksiById(user, trx.id);
      return {
        idempotent: true,
        message: "Pembayaran transaksi ini sudah dikonfirmasi berhasil sebelumnya.",
        data: existing,
      };
    }

    if (trx.status_pembayaran !== "pending") {
      const error = new Error(
        `Transaksi berstatus "${trx.status_pembayaran}" tidak dapat dikonfirmasi sebagai berhasil.`
      );
      error.statusCode = 409;
      throw error;
    }

    const alreadyDeducted = Number(trx.stok_dikurangi || 0) === 1;

    if (!alreadyDeducted) {
      const details = parseDetailBarang(trx.detail_barang);
      if (details.length > 0) {
        const barangIds = details.map((d) => Number(d.barang_id));
        const [lockedBarang] = await conn.query(
          `SELECT id, nama_barang, stok FROM barang WHERE id IN (?) FOR UPDATE`,
          [barangIds]
        );
        const stokMap = new Map(
          lockedBarang.map((b) => [Number(b.id), Number(b.stok)])
        );

        for (const item of details) {
          const bId = Number(item.barang_id);
          const qty = Number(item.jumlah);
          const currentStok = stokMap.get(bId) ?? 0;

          if (currentStok < qty) {
            const error = new Error(
              `Stok barang "${
                item.nama_barang || bId
              }" tidak mencukupi saat konfirmasi pembayaran (Tersedia: ${currentStok}, Dibutuhkan: ${qty}).`
            );
            error.statusCode = 409;
            throw error;
          }

          await conn.query(
            `UPDATE barang SET stok = stok - ? WHERE id = ? AND stok >= ?`,
            [qty, bId, qty]
          );
          stokMap.set(bId, currentStok - qty);
        }
      }
    }

    const defaultCatatan =
      trx.metode_pembayaran === "qris"
        ? "Pembayaran QRIS Mitra dikonfirmasi oleh kasir"
        : "Pembayaran Transfer Bank dikonfirmasi oleh kasir";

    await conn.query(
      `UPDATE transaksi
       SET status_pembayaran = 'berhasil',
           stok_dikurangi = 1,
           dikonfirmasi_oleh = ?,
           waktu_konfirmasi = NOW(),
           catatan_pembayaran = ?
       WHERE id = ?`,
      [
        user.id,
        catatanInput || trx.catatan_pembayaran || defaultCatatan,
        trx.id,
      ]
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  const updated = await getTransaksiById(user, transaksiId);
  return {
    idempotent: false,
    message:
      "Pembayaran berhasil dikonfirmasi dan stok barang telah diperbarui.",
    data: updated,
  };
}

/**
 * Menghapus / membatalkan transaksi secara aman (soft delete -> status_pembayaran = 'dibatalkan')
 * dan mengembalikan stok barang secara atomik HANYA jika stok sebelumnya benar-benar sudah dikurangi.
 */
async function deleteTransaksi(user, id) {
  await ensureTransaksiSchema();

  const conn = await db.getConnection();
  let totalQtyDikembalikan = 0;
  let stokSebelumnyaDikurangi = false;
  let metodePembayaranAsli = "tunai";
  let statusSebelumnya = "berhasil";
  const restoredItems = [];

  try {
    await conn.beginTransaction();

    const [trxRows] = await conn.query(
      `SELECT * FROM transaksi WHERE id = ? FOR UPDATE`,
      [id]
    );

    if (trxRows.length === 0) {
      const error = new Error("Transaksi tidak ditemukan.");
      error.statusCode = 404;
      throw error;
    }

    const trx = trxRows[0];

    if (
      user &&
      user.role === "kasir" &&
      Number(trx.user_id) !== Number(user.id)
    ) {
      const error = new Error(
        "Akses ditolak. Kasir hanya dapat menghapus transaksi miliknya sendiri."
      );
      error.statusCode = 403;
      throw error;
    }

    if (trx.status_pembayaran === "dibatalkan" || trx.deleted_at) {
      const error = new Error(
        "Transaksi ini sudah dibatalkan sebelumnya dan tidak dapat diproses ulang."
      );
      error.statusCode = 409;
      throw error;
    }

    metodePembayaranAsli = trx.metode_pembayaran || "tunai";
    statusSebelumnya = trx.status_pembayaran || "pending";
    stokSebelumnyaDikurangi = Number(trx.stok_dikurangi || 0) === 1;
    let nextStokDikembalikan = Number(trx.stok_dikembalikan || 0);

    if (stokSebelumnyaDikurangi && nextStokDikembalikan === 0) {
      const detailItems = parseDetailBarang(trx.detail_barang);

      const [prevRefRows] = await conn.query(
        `SELECT barang_id, COALESCE(SUM(jumlah_dikembalikan), 0) AS sudah_dikembalikan
         FROM detail_pengembalian
         WHERE transaksi_id = ?
         GROUP BY barang_id`,
        [id]
      );
      const prevRefMap = new Map(
        prevRefRows.map((r) => [
          Number(r.barang_id),
          Number(r.sudah_dikembalikan || 0),
        ])
      );

      const qtyByBarang = new Map();
      for (const item of detailItems) {
        const bid = Number(item.barang_id);
        const qty = Number(item.jumlah || 0);
        if (!Number.isInteger(bid) || bid <= 0 || qty <= 0) continue;
        const curr = qtyByBarang.get(bid) || {
          barang_id: bid,
          nama_barang: item.nama_barang || "Barang",
          jumlah: 0,
        };
        curr.jumlah += qty;
        qtyByBarang.set(bid, curr);
      }

      const barangIds = Array.from(qtyByBarang.keys());
      if (barangIds.length > 0) {
        const [existingBarang] = await conn.query(
          `SELECT id, stok FROM barang WHERE id IN (?) FOR UPDATE`,
          [barangIds]
        );
        const existingSet = new Set(existingBarang.map((b) => Number(b.id)));

        for (const [bid, info] of qtyByBarang.entries()) {
          const alreadyReturned = prevRefMap.get(bid) || 0;
          const qtyToRestore = Math.max(0, info.jumlah - alreadyReturned);
          if (qtyToRestore > 0 && existingSet.has(bid)) {
            await conn.query(
              `UPDATE barang SET stok = stok + ? WHERE id = ?`,
              [qtyToRestore, bid]
            );
            totalQtyDikembalikan += qtyToRestore;
            restoredItems.push({
              barang_id: bid,
              nama_barang: info.nama_barang,
              jumlah_dikembalikan: qtyToRestore,
            });
          }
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
      [user.id, nextStokDikembalikan, id]
    );

    // Sinkronkan jika ada catatan hutang terkait
    await conn.query(
      `UPDATE hutang
       SET status = 'dibatalkan',
           sisa_hutang = 0,
           alasan_batal = COALESCE(alasan_batal, 'Transaksi dibatalkan dari Riwayat Transaksi'),
           dibatalkan_oleh = ?,
           tanggal_batal = NOW()
       WHERE transaksi_id = ? AND status != 'dibatalkan'`,
      [user.id, id]
    );

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  const updated = await getTransaksiById(user, id);

  let message =
    "Transaksi berhasil dibatalkan dan seluruh stok barang telah dikembalikan ke persediaan.";
  if (!stokSebelumnyaDikurangi) {
    message =
      "Transaksi pending berhasil dibatalkan. Stok barang tidak berubah karena stok sebelumnya belum dikurangi.";
  } else if (
    metodePembayaranAsli !== "tunai" &&
    statusSebelumnya === "berhasil"
  ) {
    message =
      "Transaksi berhasil dibatalkan dan stok barang telah dikembalikan. Pengembalian dana non-tunai kepada pelanggan dilakukan secara manual/terpisah.";
  }

  return {
    message,
    stok_sebelumnya_dikurangi: stokSebelumnyaDikurangi,
    total_qty_dikembalikan: totalQtyDikembalikan,
    restored_items: restoredItems,
    data: updated,
  };
}

module.exports = {
  parseDetailBarang,
  ensureTransaksiSchema,
  getQrisMitraConfig,
  getAllTransaksi,
  getTransaksiById,
  createTransaksi,
  confirmManualPayment,
  deleteTransaksi,
};

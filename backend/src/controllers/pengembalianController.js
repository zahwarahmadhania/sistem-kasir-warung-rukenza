const crypto = require("node:crypto");
const db = require("../config/database");
const {
  migratePengembalianSchema,
} = require("../migrations/migrate-pengembalian");
const {
  ensureTransaksiSchema,
  parseDetailBarang,
} = require("./transaksiController");

let schemaReady = false;

// Cache pencegahan klik ganda (Idempotency)
const inFlightRefundKeys = new Set();
const processedRefundKeys = new Map();
const REFUND_IDEMPOTENCY_TTL_MS = 60 * 1000;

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

function cleanupRefundIdempotencyCache() {
  const now = Date.now();
  for (const [key, ts] of processedRefundKeys.entries()) {
    if (now - ts > REFUND_IDEMPOTENCY_TTL_MS) {
      processedRefundKeys.delete(key);
    }
  }
}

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
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === "24" ? "00" : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

function buildWibFields(unixSeconds, fallbackVal) {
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
      tanggal_waktu: null,
      tanggal_iso_wib: null,
      tanggal_wib_label: "-",
    };
  }
  const p = extractJakartaParts(dt);
  const tanggal = `${p.year}-${p.month}-${p.day}`;
  const jam = `${p.hour}:${p.minute}:${p.second}`;
  const monthName = BULAN_ID[Number(p.month) - 1] || p.month;
  return {
    tanggal,
    tanggal_waktu: `${tanggal} ${jam}`,
    tanggal_iso_wib: `${tanggal}T${jam}+07:00`,
    tanggal_wib_label: `${Number(p.day)} ${monthName} ${p.year}, ${jam} WIB`,
  };
}

function generateKodePengembalian() {
  const p = extractJakartaParts(new Date());
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `RFD-${p.year}${p.month}${p.day}-${p.hour}${p.minute}${p.second}-${rand}`;
}

async function ensurePengembalianSchema() {
  if (schemaReady) return;
  await ensureTransaksiSchema();
  await migratePengembalianSchema(db);
  schemaReady = true;
}

function formatPengembalianHeader(row, detailItems = []) {
  const ts = buildWibFields(
    row.tanggal_pengembalian_unix,
    row.tanggal_pengembalian
  );
  return {
    id: Number(row.id),
    kode_pengembalian: row.kode_pengembalian,
    transaksi_id: Number(row.transaksi_id),
    kode_transaksi: row.kode_transaksi,
    user_id: Number(row.user_id),
    nama_petugas: row.nama_petugas || "Petugas",
    role_petugas: row.role_petugas || null,
    total_refund: Number(row.total_refund || 0),
    total_qty_dikembalikan: Number(row.total_qty_dikembalikan || 0),
    jenis_pengembalian: row.jenis_pengembalian,
    metode_pembayaran_asli: row.metode_pembayaran_asli,
    metode_pengembalian: row.metode_pengembalian,
    status_refund: row.status_refund,
    catatan_midtrans: row.catatan_midtrans || null,
    alasan: row.alasan || "",
    tanggal: ts.tanggal,
    tanggal_waktu: ts.tanggal_waktu,
    tanggal_pengembalian: ts.tanggal_iso_wib || row.tanggal_pengembalian,
    tanggal_pengembalian_wib: ts.tanggal_wib_label,
    detail_barang: detailItems,
  };
}

/**
 * Mengambil detail transaksi + status kelayakan pengembalian + jumlah sudah dikembalikan per item
 */
async function getRefundInfoForTransaksi(user, transaksiId) {
  await ensurePengembalianSchema();

  const [trxRows] = await db.query(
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
       t.detail_barang,
       COALESCE(u.nama, u.username, 'Kasir') AS nama_kasir
     FROM transaksi t
     LEFT JOIN users u ON t.user_id = u.id
     WHERE t.id = ?
     LIMIT 1`,
    [transaksiId]
  );

  if (trxRows.length === 0) {
    const error = new Error("Transaksi tidak ditemukan.");
    error.statusCode = 404;
    throw error;
  }

  const trx = trxRows[0];

  if (user && user.role === "kasir" && Number(trx.user_id) !== Number(user.id)) {
    const error = new Error(
      "Akses ditolak. Kasir hanya dapat melihat atau memproses pengembalian pada transaksi miliknya sendiri."
    );
    error.statusCode = 403;
    throw error;
  }

  const [returnedAggRows] = await db.query(
    `SELECT barang_id, COALESCE(SUM(jumlah_dikembalikan), 0) AS sudah_dikembalikan
     FROM detail_pengembalian
     WHERE transaksi_id = ?
     GROUP BY barang_id`,
    [transaksiId]
  );

  const returnedMap = new Map(
    returnedAggRows.map((r) => [Number(r.barang_id), Number(r.sudah_dikembalikan || 0)])
  );

  const rawItems = parseDetailBarang(trx.detail_barang);
  const items = rawItems.map((item, idx) => {
    const barangId = Number(item.barang_id);
    const qtyDibeli = Number(item.jumlah || 0);
    const sudahDikembalikan = returnedMap.get(barangId) || 0;
    const sisaDapatDikembalikan = Math.max(0, qtyDibeli - sudahDikembalikan);
    return {
      detail_item_index: idx,
      barang_id: barangId,
      kode_barang: item.kode_barang || `BRG-${barangId}`,
      nama_barang: item.nama_barang || "Barang",
      harga_satuan: Number(item.harga_satuan || 0),
      jumlah_dibeli: qtyDibeli,
      sudah_dikembalikan: sudahDikembalikan,
      sisa_dapat_dikembalikan: sisaDapatDikembalikan,
      subtotal: Number(item.subtotal || 0),
    };
  });

  // Ambil riwayat pengembalian untuk transaksi ini
  const [refundRows] = await db.query(
    `SELECT
       p.*,
       UNIX_TIMESTAMP(p.tanggal_pengembalian) AS tanggal_pengembalian_unix,
       COALESCE(u.nama, u.username, 'Petugas') AS nama_petugas,
       u.role AS role_petugas
     FROM pengembalian p
     LEFT JOIN users u ON p.user_id = u.id
     WHERE p.transaksi_id = ?
     ORDER BY p.tanggal_pengembalian ASC, p.id ASC`,
    [transaksiId]
  );

  let detailByRefundId = new Map();
  if (refundRows.length > 0) {
    const refundIds = refundRows.map((r) => r.id);
    const [detailRows] = await db.query(
      `SELECT
         id, pengembalian_id, transaksi_id, detail_item_index,
         barang_id, kode_barang, nama_barang,
         jumlah_dikembalikan, harga_satuan, subtotal_refund
       FROM detail_pengembalian
       WHERE pengembalian_id IN (?)
       ORDER BY id ASC`,
      [refundIds]
    );
    for (const d of detailRows) {
      const pid = Number(d.pengembalian_id);
      if (!detailByRefundId.has(pid)) detailByRefundId.set(pid, []);
      detailByRefundId.get(pid).push({
        id: Number(d.id),
        barang_id: Number(d.barang_id),
        kode_barang: d.kode_barang || `BRG-${d.barang_id}`,
        nama_barang: d.nama_barang,
        jumlah_dikembalikan: Number(d.jumlah_dikembalikan),
        harga_satuan: Number(d.harga_satuan),
        subtotal_refund: Number(d.subtotal_refund),
      });
    }
  }

  const riwayatPengembalian = refundRows.map((r) =>
    formatPengembalianHeader(r, detailByRefundId.get(Number(r.id)) || [])
  );

  const totalQtySisa = items.reduce((sum, i) => sum + i.sisa_dapat_dikembalikan, 0);
  const totalSudahDirefund = riwayatPengembalian.reduce(
    (sum, r) => sum + Number(r.total_refund || 0),
    0
  );
  const trxTs = buildWibFields(trx.tanggal_transaksi_unix, trx.tanggal_transaksi);

  const isNonTunai = trx.metode_pembayaran !== "tunai";

  return {
    transaksi_id: Number(trx.id),
    kode_transaksi: trx.kode_transaksi,
    tanggal_transaksi: trxTs.tanggal_iso_wib || trx.tanggal_transaksi,
    tanggal_transaksi_wib: trxTs.tanggal_wib_label,
    nama_kasir: trx.nama_kasir,
    total_transaksi: Number(trx.total || 0),
    metode_pembayaran: trx.metode_pembayaran,
    status_pembayaran: trx.status_pembayaran,
    status_pengembalian: trx.status_pengembalian || "tidak_ada",
    total_sudah_direfund: Math.round(totalSudahDirefund * 100) / 100,
    sisa_qty_dapat_dikembalikan: totalQtySisa,
    bisa_direfund:
      trx.status_pembayaran === "berhasil" && items.length > 0 && totalQtySisa > 0,
    midtrans_auto_refund_supported: false,
    catatan_midtrans: isNonTunai
      ? "Pembayaran non-tunai (QRIS Mitra / Transfer) diproses dan dicatat sebagai pengembalian dana (refund) manual oleh Kasir/Admin."
      : null,
    items,
    riwayat_pengembalian: riwayatPengembalian,
  };
}

/**
 * Memproses Pengembalian Barang (Sebagian atau Penuh) secara atomik dalam MySQL Transaction:
 * - Validasi hak akses, status_pembayaran === 'berhasil', jumlah <= sisa, alasan wajib
 * - Menambah stok barang secara konsisten di dalam transaksi database
 * - Memperbarui transaksi.status_pengembalian ('dikembalikan_sebagian' / 'dikembalikan')
 * - Tidak pernah menghapus transaksi asli
 */
async function createPengembalian(user, transaksiId, payload = {}) {
  await ensurePengembalianSchema();
  cleanupRefundIdempotencyCache();

  const idempotencyKey =
    typeof payload.idempotency_key === "string"
      ? payload.idempotency_key.trim()
      : "";

  if (idempotencyKey) {
    if (
      inFlightRefundKeys.has(idempotencyKey) ||
      processedRefundKeys.has(idempotencyKey)
    ) {
      const error = new Error(
        "Permintaan pengembalian ini sedang atau sudah diproses. Hindari menekan tombol konfirmasi lebih dari satu kali."
      );
      error.statusCode = 409;
      throw error;
    }
    inFlightRefundKeys.add(idempotencyKey);
  }

  try {
    const alasan =
      typeof payload.alasan === "string" ? payload.alasan.trim() : "";
    if (!alasan || alasan.length < 3) {
      const error = new Error(
        "Alasan pengembalian wajib diisi (minimal 3 karakter)."
      );
      error.statusCode = 400;
      throw error;
    }
    if (alasan.length > 300) {
      const error = new Error("Alasan pengembalian maksimal 300 karakter.");
      error.statusCode = 400;
      throw error;
    }

    const metodePengembalian = String(payload.metode_pengembalian || "tunai")
      .trim()
      .toLowerCase();
    if (!["tunai", "transfer", "qris_manual"].includes(metodePengembalian)) {
      const error = new Error(
        "Metode pengembalian uang tidak valid. Gunakan tunai, transfer, atau qris_manual."
      );
      error.statusCode = 400;
      throw error;
    }

    if (!Array.isArray(payload.items) || payload.items.length === 0) {
      const error = new Error(
        "Pilih minimal satu barang dengan jumlah pengembalian lebih dari nol."
      );
      error.statusCode = 400;
      throw error;
    }

    // Validasi & konsolidasi item permintaan (cegah duplikasi barang_id dalam satu request)
    const requestedMap = new Map();
    for (const rawItem of payload.items) {
      const barangId = Number(rawItem?.barang_id);
      const qty = Number(rawItem?.jumlah);

      if (!Number.isInteger(barangId) || barangId <= 0) {
        const error = new Error("ID barang yang dikembalikan tidak valid.");
        error.statusCode = 400;
        throw error;
      }
      if (!Number.isInteger(qty) || qty <= 0) {
        const error = new Error(
          "Jumlah barang yang dikembalikan harus berupa bilangan bulat lebih dari nol."
        );
        error.statusCode = 400;
        throw error;
      }
      if (requestedMap.has(barangId)) {
        const error = new Error(
          "Barang yang sama tidak boleh dikirim dua kali dalam satu pengembalian."
        );
        error.statusCode = 400;
        throw error;
      }
      requestedMap.set(barangId, qty);
    }

    const conn = await db.getConnection();
    let createdRefundId = null;

    try {
      await conn.beginTransaction();

      // 1. Kunci baris transaksi asli dengan FOR UPDATE
      const [trxRows] = await conn.query(
        `SELECT * FROM transaksi WHERE id = ? FOR UPDATE`,
        [transaksiId]
      );

      if (trxRows.length === 0) {
        const error = new Error("Transaksi asli tidak ditemukan.");
        error.statusCode = 404;
        throw error;
      }

      const trx = trxRows[0];

      // 2. Validasi hak akses RBAC
      if (
        user &&
        user.role === "kasir" &&
        Number(trx.user_id) !== Number(user.id)
      ) {
        const error = new Error(
          "Akses ditolak. Kasir hanya dapat memproses pengembalian pada transaksi miliknya sendiri."
        );
        error.statusCode = 403;
        throw error;
      }

      // 3. Validasi status pembayaran (pending / gagal DILARANG direfund)
      if (trx.status_pembayaran !== "berhasil") {
        const error = new Error(
          `Transaksi dengan status pembayaran "${trx.status_pembayaran}" tidak dapat direfund. Hanya transaksi berstatus "berhasil" yang dapat dikembalikan.`
        );
        error.statusCode = 400;
        throw error;
      }

      // 4. Parse rincian barang asli transaksi
      const originalItems = parseDetailBarang(trx.detail_barang);
      if (originalItems.length === 0) {
        const error = new Error(
          "Transaksi ini tidak memiliki rincian barang sehingga tidak dapat diproses pengembaliannya."
        );
        error.statusCode = 400;
        throw error;
      }

      const originalItemMap = new Map();
      originalItems.forEach((item, idx) => {
        const bid = Number(item.barang_id);
        originalItemMap.set(bid, {
          ...item,
          detail_item_index: idx,
          barang_id: bid,
          jumlah: Number(item.jumlah || 0),
          harga_satuan: Number(item.harga_satuan || 0),
          harga_beli_satuan:
            item.harga_beli_satuan !== null &&
            item.harga_beli_satuan !== undefined
              ? Number(item.harga_beli_satuan)
              : null,
        });
      });

      // 5. Kunci & hitung barang yang sudah pernah dikembalikan sebelumnya
      const [prevDetailRows] = await conn.query(
        `SELECT barang_id, jumlah_dikembalikan
         FROM detail_pengembalian
         WHERE transaksi_id = ?
         FOR UPDATE`,
        [transaksiId]
      );

      const prevReturnedMap = new Map();
      for (const r of prevDetailRows) {
        const bid = Number(r.barang_id);
        prevReturnedMap.set(
          bid,
          (prevReturnedMap.get(bid) || 0) + Number(r.jumlah_dikembalikan || 0)
        );
      }

      // 6. Validasi setiap item terhadap sisa yang dapat dikembalikan
      const verifiedItems = [];
      let totalRefund = 0;
      let totalQtyDikembalikan = 0;

      for (const [barangId, qtyReturn] of requestedMap.entries()) {
        const orig = originalItemMap.get(barangId);
        if (!orig) {
          const error = new Error(
            `Barang dengan ID ${barangId} tidak terdapat dalam transaksi ${trx.kode_transaksi}.`
          );
          error.statusCode = 400;
          throw error;
        }

        const sudahDikembalikan = prevReturnedMap.get(barangId) || 0;
        const sisaBisaDikembalikan = orig.jumlah - sudahDikembalikan;

        if (sisaBisaDikembalikan <= 0) {
          const error = new Error(
            `Barang "${orig.nama_barang}" sudah dikembalikan seluruhnya sebelumnya.`
          );
          error.statusCode = 400;
          throw error;
        }

        if (qtyReturn > sisaBisaDikembalikan) {
          const error = new Error(
            `Jumlah pengembalian "${orig.nama_barang}" (${qtyReturn}) melebihi sisa yang dapat dikembalikan (${sisaBisaDikembalikan}).`
          );
          error.statusCode = 400;
          throw error;
        }

        const subtotalRefund =
          Math.round(qtyReturn * orig.harga_satuan * 100) / 100;
        totalRefund += subtotalRefund;
        totalQtyDikembalikan += qtyReturn;

        verifiedItems.push({
          detail_item_index: orig.detail_item_index,
          barang_id: barangId,
          kode_barang: orig.kode_barang || `BRG-${barangId}`,
          nama_barang: orig.nama_barang || "Barang",
          jumlah_dikembalikan: qtyReturn,
          harga_satuan: orig.harga_satuan,
          harga_beli_satuan: orig.harga_beli_satuan,
          subtotal_refund: subtotalRefund,
        });
      }

      totalRefund = Math.round(totalRefund * 100) / 100;

      // 7. Kunci baris tabel `barang` terkait agar penambahan stok aman dari race condition
      const barangIds = verifiedItems.map((i) => i.barang_id);
      const [dbBarangRows] = await conn.query(
        `SELECT id, nama_barang, stok FROM barang WHERE id IN (?) FOR UPDATE`,
        [barangIds]
      );
      const existingBarangSet = new Set(dbBarangRows.map((b) => Number(b.id)));
      for (const item of verifiedItems) {
        if (!existingBarangSet.has(item.barang_id)) {
          const error = new Error(
            `Master barang "${item.nama_barang}" (ID ${item.barang_id}) tidak ditemukan di tabel barang sehingga stok tidak dapat dikembalikan.`
          );
          error.statusCode = 409;
          throw error;
        }
      }

      // 8. Hitung apakah setelah pengembalian ini seluruh item transaksi sudah dikembalikan
      let remainingAfterRefund = 0;
      for (const [bid, orig] of originalItemMap.entries()) {
        const prevQty = prevReturnedMap.get(bid) || 0;
        const currQty = requestedMap.get(bid) || 0;
        remainingAfterRefund += Math.max(0, orig.jumlah - prevQty - currQty);
      }

      const jenisPengembalian =
        remainingAfterRefund === 0 ? "penuh" : "sebagian";
      const nextStatusPengembalian =
        remainingAfterRefund === 0 ? "dikembalikan" : "dikembalikan_sebagian";

      const isNonTunai = trx.metode_pembayaran !== "tunai";
      const statusRefund = isNonTunai ? "manual_tercatat" : "selesai";
      const catatanMidtrans = isNonTunai
        ? "Pembayaran asli menggunakan metode non-tunai (Midtrans Sandbox). Refund API otomatis belum diaktifkan; pengembalian dana dicatat secara manual."
        : null;

      const kodePengembalian = generateKodePengembalian();

      // 9. Simpan header pengembalian (tanggal_pengembalian otomatis dari server NOW())
      const [insertRes] = await conn.query(
        `INSERT INTO pengembalian
          (kode_pengembalian, transaksi_id, kode_transaksi, user_id,
           total_refund, total_qty_dikembalikan, jenis_pengembalian,
           metode_pembayaran_asli, metode_pengembalian, status_refund,
           catatan_midtrans, alasan, tanggal_pengembalian)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
        [
          kodePengembalian,
          transaksiId,
          trx.kode_transaksi,
          user.id,
          totalRefund,
          totalQtyDikembalikan,
          jenisPengembalian,
          trx.metode_pembayaran,
          metodePengembalian,
          statusRefund,
          catatanMidtrans,
          alasan,
        ]
      );
      createdRefundId = insertRes.insertId;

      // 10. Simpan detail pengembalian & tambahkan stok barang kembali secara atomik
      for (const item of verifiedItems) {
        await conn.query(
          `INSERT INTO detail_pengembalian
            (pengembalian_id, transaksi_id, detail_item_index, barang_id,
             kode_barang, nama_barang, jumlah_dikembalikan, harga_satuan,
             harga_beli_satuan, subtotal_refund)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            createdRefundId,
            transaksiId,
            item.detail_item_index,
            item.barang_id,
            item.kode_barang,
            item.nama_barang,
            item.jumlah_dikembalikan,
            item.harga_satuan,
            item.harga_beli_satuan,
            item.subtotal_refund,
          ]
        );

        await conn.query(
          `UPDATE barang SET stok = stok + ? WHERE id = ?`,
          [item.jumlah_dikembalikan, item.barang_id]
        );
      }

      // 11. Perbarui status_pengembalian pada transaksi asli (transaksi asli TIDAK dihapus)
      await conn.query(
        `UPDATE transaksi SET status_pengembalian = ? WHERE id = ?`,
        [nextStatusPengembalian, transaksiId]
      );

      await conn.commit();

      if (idempotencyKey) {
        processedRefundKeys.set(idempotencyKey, Date.now());
      }
    } catch (error) {
      await conn.rollback();
      throw error;
    } finally {
      conn.release();
    }

    const updatedInfo = await getRefundInfoForTransaksi(user, transaksiId);
    const createdRecord = updatedInfo.riwayat_pengembalian.find(
      (r) => r.id === createdRefundId
    );

    return {
      pengembalian: createdRecord || null,
      transaksi_refund_info: updatedInfo,
    };
  } finally {
    if (idempotencyKey) {
      inFlightRefundKeys.delete(idempotencyKey);
    }
  }
}

/**
 * Mengambil seluruh daftar riwayat pengembalian barang (Admin semua, Kasir milik transaksi/petugas sendiri)
 */
async function getAllPengembalian(user, filters = {}) {
  await ensurePengembalianSchema();

  const whereClauses = [];
  const params = [];

  if (user && user.role === "kasir") {
    whereClauses.push("(t.user_id = ? OR p.user_id = ?)");
    params.push(user.id, user.id);
  }

  if (filters.start_ts && filters.end_ts) {
    whereClauses.push(
      "p.tanggal_pengembalian >= ? AND p.tanggal_pengembalian <= ?"
    );
    params.push(filters.start_ts, filters.end_ts);
  }

  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    whereClauses.push(
      "(p.kode_pengembalian LIKE ? OR p.kode_transaksi LIKE ? OR p.alasan LIKE ?)"
    );
    params.push(q, q, q);
  }

  const whereSql =
    whereClauses.length > 0 ? `WHERE ${whereClauses.join(" AND ")}` : "";

  const [rows] = await db.query(
    `SELECT
       p.*,
       UNIX_TIMESTAMP(p.tanggal_pengembalian) AS tanggal_pengembalian_unix,
       COALESCE(u.nama, u.username, 'Petugas') AS nama_petugas,
       u.role AS role_petugas
     FROM pengembalian p
     LEFT JOIN transaksi t ON p.transaksi_id = t.id
     LEFT JOIN users u ON p.user_id = u.id
     ${whereSql}
     ORDER BY p.tanggal_pengembalian DESC, p.id DESC`,
    params
  );

  if (rows.length === 0) return [];

  const refundIds = rows.map((r) => r.id);
  const [detailRows] = await db.query(
    `SELECT
       id, pengembalian_id, transaksi_id, detail_item_index,
       barang_id, kode_barang, nama_barang,
       jumlah_dikembalikan, harga_satuan, subtotal_refund
     FROM detail_pengembalian
     WHERE pengembalian_id IN (?)
     ORDER BY id ASC`,
    [refundIds]
  );

  const detailMap = new Map();
  for (const d of detailRows) {
    const pid = Number(d.pengembalian_id);
    if (!detailMap.has(pid)) detailMap.set(pid, []);
    detailMap.get(pid).push({
      id: Number(d.id),
      barang_id: Number(d.barang_id),
      kode_barang: d.kode_barang || `BRG-${d.barang_id}`,
      nama_barang: d.nama_barang,
      jumlah_dikembalikan: Number(d.jumlah_dikembalikan),
      harga_satuan: Number(d.harga_satuan),
      subtotal_refund: Number(d.subtotal_refund),
    });
  }

  return rows.map((r) =>
    formatPengembalianHeader(r, detailMap.get(Number(r.id)) || [])
  );
}

module.exports = {
  ensurePengembalianSchema,
  getRefundInfoForTransaksi,
  createPengembalian,
  getAllPengembalian,
};

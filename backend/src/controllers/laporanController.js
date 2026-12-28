const db = require("../config/database");
const {
  ensureTransaksiSchema,
  parseDetailBarang,
} = require("./transaksiController");
const { ensurePengeluaranSchema } = require("./pengeluaranController");
const {
  ensurePengembalianSchema,
  getAllPengembalian,
} = require("./pengembalianController");

const BULAN_PENDEK_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

function formatLocalYMD(dateObj) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(
    dateObj.getDate()
  )}`;
}

function isValidCalendarYMD(str) {
  if (typeof str !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(str.trim())) {
    return false;
  }
  const [y, m, d] = str.trim().split("-").map(Number);
  if (y < 2000 || y > 2099) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() + 1 === m &&
    check.getUTCDate() === d
  );
}

function formatShortDateLabel(ymd) {
  const [, m, d] = ymd.split("-").map(Number);
  return `${String(d).padStart(2, "0")} ${BULAN_PENDEK_ID[m - 1] || ""}`;
}

function formatMonthLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return `${BULAN_PENDEK_ID[m - 1] || ""} ${y}`;
}

/**
 * Memvalidasi & menerjemahkan preset periode laporan atau rentang tanggal manual
 * Presets: 'hari_ini' | 'kemarin' | '7_hari' | 'bulan_ini' | 'bulan_lalu' | 'manual'
 */
function resolveReportDateRange(query = {}) {
  const now = new Date();
  const todayYMD = formatLocalYMD(now);
  const rawPreset = String(query.preset || "").trim().toLowerCase();
  const rawStart = query.start_date ? String(query.start_date).trim() : "";
  const rawEnd = query.end_date ? String(query.end_date).trim() : "";

  // Jika start_date atau end_date diberikan secara eksplisit (atau preset === 'manual')
  if (rawPreset === "manual" || rawStart || rawEnd) {
    if (!rawStart || !rawEnd) {
      const error = new Error(
        "Rentang tanggal manual wajib menyertakan tanggal mulai (start_date) dan tanggal selesai (end_date)."
      );
      error.statusCode = 400;
      throw error;
    }

    if (!isValidCalendarYMD(rawStart) || !isValidCalendarYMD(rawEnd)) {
      const error = new Error(
        "Format rentang tanggal tidak valid. Gunakan format kalender YYYY-MM-DD yang sah."
      );
      error.statusCode = 400;
      throw error;
    }

    if (rawStart > rawEnd) {
      const error = new Error(
        "Tanggal mulai (start_date) tidak boleh lebih besar dari tanggal selesai (end_date)."
      );
      error.statusCode = 400;
      throw error;
    }

    return {
      preset: rawPreset || "manual",
      start_date: rawStart,
      end_date: rawEnd,
      start_ts: `${rawStart} 00:00:00`,
      end_ts: `${rawEnd} 23:59:59`,
      label:
        rawStart === rawEnd
          ? `Tanggal ${rawStart}`
          : `${rawStart} s/d ${rawEnd}`,
    };
  }

  const preset = [
    "hari_ini",
    "kemarin",
    "7_hari",
    "bulan_ini",
    "bulan_lalu",
  ].includes(rawPreset)
    ? rawPreset
    : "bulan_ini";

  let startDate = todayYMD;
  let endDate = todayYMD;
  let label = "Hari Ini";

  if (preset === "hari_ini") {
    startDate = todayYMD;
    endDate = todayYMD;
    label = "Hari Ini";
  } else if (preset === "kemarin") {
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    startDate = formatLocalYMD(yest);
    endDate = startDate;
    label = "Kemarin";
  } else if (preset === "7_hari") {
    const sevenAgo = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 6
    );
    startDate = formatLocalYMD(sevenAgo);
    endDate = todayYMD;
    label = "7 Hari Terakhir";
  } else if (preset === "bulan_ini") {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1);
    startDate = formatLocalYMD(firstDay);
    endDate = todayYMD;
    label = "Bulan Ini";
  } else if (preset === "bulan_lalu") {
    const firstPrev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastPrev = new Date(now.getFullYear(), now.getMonth(), 0);
    startDate = formatLocalYMD(firstPrev);
    endDate = formatLocalYMD(lastPrev);
    label = "Bulan Sebelumnya";
  }

  return {
    preset,
    start_date: startDate,
    end_date: endDate,
    start_ts: `${startDate} 00:00:00`,
    end_ts: `${endDate} 23:59:59`,
    label,
  };
}

async function ensureAllReportSchemas() {
  await ensureTransaksiSchema();
  await ensurePengeluaranSchema();
  await ensurePengembalianSchema();
}

/**
 * 1. GET /api/laporan/ringkasan
 * Menghitung ringkasan keuangan dari database MySQL:
 * - Hanya transaksi `status_pembayaran = 'berhasil'` yang dihitung sebagai penjualan/pemasukan sah.
 * - Transaksi `pending` & `gagal` TIDAK dihitung sebagai pemasukan.
 * - Pembayaran Tunai & Midtrans (QRIS/Transfer) tidak pernah dihitung ganda.
 * - Membedakan secara tegas:
 *   a) Laba Kotor = Pemasukan Penjualan Berhasil - HPP Barang Terjual
 *   b) Selisih Kas Operasional = Pemasukan Penjualan Berhasil - Total Pengeluaran (tanpa HPP)
 *   c) Keuntungan Bersih = Laba Kotor - Biaya Operasional Non-Stok (serta informasi Laba Kotor - Total Pengeluaran)
 */
async function getRingkasanLaporan(query = {}) {
  await ensureAllReportSchemas();
  const range = resolveReportDateRange(query);

  // Agregasi tabel transaksi dalam periode terpilih (satu baris = satu transaksi unik)
  const [trxAggRows] = await db.query(
    `SELECT
       COALESCE(SUM(CASE WHEN t.status_pembayaran = 'berhasil' THEN t.total ELSE 0 END), 0) AS pemasukan_berhasil,
       COALESCE(SUM(CASE WHEN t.status_pembayaran = 'berhasil' AND t.metode_pembayaran = 'tunai' THEN t.total ELSE 0 END), 0) AS pemasukan_tunai,
       COALESCE(SUM(CASE WHEN t.status_pembayaran = 'berhasil' AND t.metode_pembayaran IN ('qris', 'transfer') THEN t.total ELSE 0 END), 0) AS pemasukan_non_tunai,
       COALESCE(SUM(CASE WHEN t.status_pembayaran = 'berhasil' THEN 1 ELSE 0 END), 0) AS jumlah_transaksi_berhasil,
       COALESCE(SUM(CASE WHEN t.status_pembayaran IN ('pending', 'dibayar_sebagian') THEN 1 ELSE 0 END), 0) AS jumlah_transaksi_pending,
       COALESCE(SUM(CASE WHEN t.status_pembayaran IN ('pending', 'dibayar_sebagian') THEN t.total ELSE 0 END), 0) AS nominal_transaksi_pending,
       COALESCE(SUM(CASE WHEN t.status_pembayaran = 'gagal' THEN 1 ELSE 0 END), 0) AS jumlah_transaksi_gagal,
       COALESCE(SUM(CASE WHEN t.status_pembayaran = 'gagal' THEN t.total ELSE 0 END), 0) AS nominal_transaksi_gagal
     FROM transaksi t
     WHERE t.tanggal_transaksi >= ? AND t.tanggal_transaksi <= ?`,
    [range.start_ts, range.end_ts]
  );

  // Hitung HPP & jumlah item terjual HANYA dari kolom JSON `transaksi.detail_barang` pada transaksi 'berhasil'
  const [berhasilDetailRows] = await db.query(
    `SELECT t.id, t.detail_barang
     FROM transaksi t
     WHERE t.status_pembayaran = 'berhasil'
       AND t.tanggal_transaksi >= ? AND t.tanggal_transaksi <= ?`,
    [range.start_ts, range.end_ts]
  );

  const [barangRows] = await db.query(`SELECT id, harga_beli FROM barang`);
  const hargaBeliMap = new Map(
    barangRows.map((b) => [
      Number(b.id),
      b.harga_beli !== null && b.harga_beli !== undefined
        ? Number(b.harga_beli)
        : null,
    ])
  );

  let jumlahItemTerjual = 0;
  let totalHppCalc = 0;
  let itemSnapshotHistoris = 0;
  let itemEstimasiHargaKini = 0;
  let itemTanpaHargaBeli = 0;
  let trxTanpaDetail = 0;

  for (const row of berhasilDetailRows) {
    const items = parseDetailBarang(row.detail_barang);
    if (items.length === 0) {
      trxTanpaDetail += 1;
      continue;
    }
    for (const item of items) {
      const qty = Number(item.jumlah || 0);
      jumlahItemTerjual += qty;
      const hasSnap =
        item.harga_beli_satuan !== null &&
        item.harga_beli_satuan !== undefined &&
        Number.isFinite(Number(item.harga_beli_satuan));
      if (hasSnap) {
        totalHppCalc += qty * Number(item.harga_beli_satuan);
        itemSnapshotHistoris += qty;
      } else {
        const masterBeli = hargaBeliMap.get(Number(item.barang_id));
        if (masterBeli !== null && masterBeli !== undefined) {
          totalHppCalc += qty * masterBeli;
          itemEstimasiHargaKini += qty;
        } else {
          itemTanpaHargaBeli += qty;
        }
      }
    }
  }

  // Agregasi pengembalian barang (refund) dalam periode terpilih
  const [refundAggRows] = await db.query(
    `SELECT
       COALESCE(SUM(p.total_refund), 0) AS total_refund,
       COALESCE(SUM(p.total_qty_dikembalikan), 0) AS total_qty_direfund,
       COUNT(DISTINCT p.transaksi_id) AS jumlah_transaksi_direfund,
       COUNT(*) AS jumlah_catatan_pengembalian
     FROM pengembalian p
     WHERE p.tanggal_pengembalian >= ? AND p.tanggal_pengembalian <= ?`,
    [range.start_ts, range.end_ts]
  );

  // Hitung HPP barang yang dikembalikan agar Laba Kotor tetap akurat
  const [refundDetailHppRows] = await db.query(
    `SELECT dp.barang_id, dp.jumlah_dikembalikan, dp.harga_beli_satuan
     FROM detail_pengembalian dp
     INNER JOIN pengembalian p ON dp.pengembalian_id = p.id
     WHERE p.tanggal_pengembalian >= ? AND p.tanggal_pengembalian <= ?`,
    [range.start_ts, range.end_ts]
  );
  let totalHppDirefund = 0;
  for (const rd of refundDetailHppRows) {
    const qty = Number(rd.jumlah_dikembalikan || 0);
    const beli =
      rd.harga_beli_satuan !== null &&
      rd.harga_beli_satuan !== undefined &&
      Number.isFinite(Number(rd.harga_beli_satuan))
        ? Number(rd.harga_beli_satuan)
        : hargaBeliMap.get(Number(rd.barang_id)) || 0;
    totalHppDirefund += qty * beli;
  }
  totalHppDirefund = Math.round(totalHppDirefund * 100) / 100;

  // Agregasi tabel pengeluaran dalam periode terpilih
  const [expAggRows] = await db.query(
    `SELECT
       COALESCE(SUM(p.jumlah), 0) AS total_pengeluaran,
       COALESCE(
         SUM(CASE WHEN LOWER(p.kategori) = 'pembelian stok barang' THEN p.jumlah ELSE 0 END),
         0
       ) AS pengeluaran_pembelian_stok,
       COALESCE(
         SUM(CASE WHEN LOWER(p.kategori) != 'pembelian stok barang' THEN p.jumlah ELSE 0 END),
         0
       ) AS pengeluaran_operasional_non_stok,
       COUNT(*) AS jumlah_transaksi_pengeluaran
     FROM pengeluaran p
     WHERE p.tanggal_pengeluaran >= ? AND p.tanggal_pengeluaran <= ?`,
    [range.start_ts, range.end_ts]
  );

  const trxAgg = trxAggRows[0] || {};
  const expAgg = expAggRows[0] || {};
  const refAgg = refundAggRows[0] || {};

  const totalPenjualanKotor = Number(trxAgg.pemasukan_berhasil || 0);
  const totalRefund = Math.round(Number(refAgg.total_refund || 0) * 100) / 100;
  const penjualanBersih =
    Math.round((totalPenjualanKotor - totalRefund) * 100) / 100;
  const totalPenjualan = totalPenjualanKotor;
  const totalPemasukanBerhasil = penjualanBersih;
  const pemasukanTunai = Number(trxAgg.pemasukan_tunai || 0);
  const pemasukanNonTunai = Number(trxAgg.pemasukan_non_tunai || 0);
  const jumlahTransaksiBerhasil = Number(
    trxAgg.jumlah_transaksi_berhasil || 0
  );

  const totalHppKotor = Math.round(totalHppCalc * 100) / 100;
  const totalHpp = Math.max(
    0,
    Math.round((totalHppKotor - totalHppDirefund) * 100) / 100
  );
  const labaKotor = Math.round((penjualanBersih - totalHpp) * 100) / 100;

  const totalPengeluaran = Number(expAgg.total_pengeluaran || 0);
  const pengeluaranPembelianStok = Number(
    expAgg.pengeluaran_pembelian_stok || 0
  );
  const pengeluaranOperasionalNonStok = Number(
    expAgg.pengeluaran_operasional_non_stok || 0
  );

  // 1) Selisih arus kas masuk dikurangi seluruh pengeluaran tercatat (BELUM dikurangi HPP)
  const selisihPemasukanPengeluaran =
    totalPemasukanBerhasil - totalPengeluaran;

  // 2) Keuntungan Bersih Akuntansi = Laba Kotor (Omzet Berhasil - HPP) - Biaya Operasional Non-Stok
  //    (Memisahkan kategori 'Pembelian Stok Barang' agar modal barang tidak terpotong dua kali dengan HPP)
  const keuntunganBersih = labaKotor - pengeluaranOperasionalNonStok;
  const labaKotorDikurangiSemuaPengeluaran = labaKotor - totalPengeluaran;

  let keteranganMetodologiHpp =
    "HPP dihitung dari rincian barang terjual pada transaksi berstatus berhasil dikalikan harga beli satuan yang tersimpan saat transaksi.";
  if (itemEstimasiHargaKini > 0 || trxTanpaDetail > 0) {
    const notes = [];
    if (itemEstimasiHargaKini > 0) {
      notes.push(
        `${itemEstimasiHargaKini} unit barang berasal dari transaksi historis sebelum pencatatan snapshot harga_beli_satuan sehingga HPP diestimasi menggunakan harga_beli barang saat ini di master barang`
      );
    }
    if (trxTanpaDetail > 0) {
      notes.push(
        `${trxTanpaDetail} transaksi historis tidak memiliki rincian item pada detail_barang sehingga HPP transaksi tersebut bernilai Rp 0`
      );
    }
    keteranganMetodologiHpp = `Keterbatasan Data Historis: ${notes.join(
      "; "
    )}. Transaksi baru telah otomatis merekam snapshot harga_beli_satuan.`;
  }

  return {
    periode: {
      preset: range.preset,
      start_date: range.start_date,
      end_date: range.end_date,
      label: range.label,
    },
    ringkasan: {
      total_penjualan: totalPenjualan,
      total_penjualan_kotor: totalPenjualanKotor,
      total_refund: totalRefund,
      penjualan_bersih: penjualanBersih,
      jumlah_transaksi_direfund: Number(refAgg.jumlah_transaksi_direfund || 0),
      jumlah_catatan_pengembalian: Number(
        refAgg.jumlah_catatan_pengembalian || 0
      ),
      total_qty_direfund: Number(refAgg.total_qty_direfund || 0),
      total_pemasukan_berhasil: totalPemasukanBerhasil,
      pemasukan_tunai: pemasukanTunai,
      pemasukan_non_tunai: pemasukanNonTunai,
      jumlah_transaksi_berhasil: jumlahTransaksiBerhasil,
      jumlah_item_terjual: jumlahItemTerjual,
      jumlah_transaksi_pending: Number(trxAgg.jumlah_transaksi_pending || 0),
      nominal_transaksi_pending: Number(trxAgg.nominal_transaksi_pending || 0),
      jumlah_transaksi_gagal: Number(trxAgg.jumlah_transaksi_gagal || 0),
      nominal_transaksi_gagal: Number(trxAgg.nominal_transaksi_gagal || 0),
      total_hpp: totalHpp,
      total_hpp_kotor: totalHppKotor,
      total_hpp_direfund: totalHppDirefund,
      laba_kotor: labaKotor,
      total_pengeluaran: totalPengeluaran,
      pengeluaran_operasional_non_stok: pengeluaranOperasionalNonStok,
      pengeluaran_pembelian_stok: pengeluaranPembelianStok,
      jumlah_transaksi_pengeluaran: Number(
        expAgg.jumlah_transaksi_pengeluaran || 0
      ),
      selisih_pemasukan_pengeluaran: selisihPemasukanPengeluaran,
      keuntungan_bersih: keuntunganBersih,
      keuntungan_bersih_setelah_semua_pengeluaran:
        labaKotorDikurangiSemuaPengeluaran,
      definisi_keuntungan_bersih:
        "Keuntungan Bersih = Laba Kotor (Pemasukan Penjualan Berhasil − HPP Barang Terjual) − Pengeluaran Operasional Non-Stok",
      catatan_hpp: {
        tersedia: true,
        menggunakan_estimasi_historis:
          itemEstimasiHargaKini > 0 || trxTanpaDetail > 0,
        item_snapshot_historis: itemSnapshotHistoris,
        item_estimasi_harga_beli_saat_ini: itemEstimasiHargaKini,
        item_tanpa_harga_beli: itemTanpaHargaBeli,
        transaksi_tanpa_detail: trxTanpaDetail,
        keterangan: keteranganMetodologiHpp,
      },
    },
  };
}

/**
 * 2. GET /api/laporan/penjualan
 * Mengambil daftar transaksi penjualan sesuai periode tanggal, status, metode, dan pencarian.
 */
async function getLaporanPenjualan(query = {}) {
  await ensureAllReportSchemas();
  const range = resolveReportDateRange(query);

  const whereClauses = [
    "t.tanggal_transaksi >= ?",
    "t.tanggal_transaksi <= ?",
  ];
  const params = [range.start_ts, range.end_ts];

  const statusFilter = String(query.status || "ALL").trim().toLowerCase();
  if (["berhasil", "pending", "gagal"].includes(statusFilter)) {
    whereClauses.push("t.status_pembayaran = ?");
    params.push(statusFilter);
  }

  const metodeFilter = String(query.metode || "ALL").trim().toLowerCase();
  if (["tunai", "qris", "transfer"].includes(metodeFilter)) {
    whereClauses.push("t.metode_pembayaran = ?");
    params.push(metodeFilter);
  }

  if (typeof query.search === "string" && query.search.trim()) {
    const q = `%${query.search.trim()}%`;
    whereClauses.push(
      "(t.kode_transaksi LIKE ? OR COALESCE(u.nama, u.username, '') LIKE ?)"
    );
    params.push(q, q);
  }

  const [rows] = await db.query(
    `SELECT
       t.id,
       t.kode_transaksi,
       t.user_id,
       t.total,
       t.metode_pembayaran,
       t.status_pembayaran,
       t.status_pengembalian,
       t.midtrans_payment_type,
       t.detail_barang,
       DATE_FORMAT(t.tanggal_transaksi, '%Y-%m-%d') AS tanggal,
       DATE_FORMAT(t.tanggal_transaksi, '%Y-%m-%d %H:%i:%s') AS tanggal_waktu,
       t.tanggal_transaksi,
       COALESCE(u.nama, u.username, 'Kasir') AS nama_kasir
     FROM transaksi t
     LEFT JOIN users u ON t.user_id = u.id
     WHERE ${whereClauses.join(" AND ")}
     ORDER BY t.tanggal_transaksi DESC, t.id DESC`,
    params
  );

  const [barangRows] = await db.query(`SELECT id, harga_beli FROM barang`);
  const hargaBeliMap = new Map(
    barangRows.map((b) => [Number(b.id), Number(b.harga_beli || 0)])
  );

  const penjualan = rows.map((r) => {
    const isBerhasil = r.status_pembayaran === "berhasil";
    const totalVal = Number(r.total || 0);
    const items = parseDetailBarang(r.detail_barang);
    const jumlahItem = items.reduce((acc, i) => acc + Number(i.jumlah || 0), 0);
    const hppVal = isBerhasil
      ? items.reduce((acc, i) => {
          const beli =
            i.harga_beli_satuan !== null && i.harga_beli_satuan !== undefined
              ? Number(i.harga_beli_satuan)
              : hargaBeliMap.get(Number(i.barang_id)) || 0;
          return acc + Number(i.jumlah || 0) * beli;
        }, 0)
      : 0;
    return {
      id: Number(r.id),
      kode_transaksi: r.kode_transaksi,
      tanggal: r.tanggal,
      tanggal_waktu: r.tanggal_waktu,
      tanggal_transaksi: r.tanggal_transaksi,
      nama_kasir: r.nama_kasir,
      jumlah_item: jumlahItem,
      total: totalVal,
      metode_pembayaran: r.metode_pembayaran,
      midtrans_payment_type: r.midtrans_payment_type || null,
      status_pembayaran: r.status_pembayaran,
      status_pengembalian: r.status_pengembalian || "tidak_ada",
      masuk_pemasukan: isBerhasil,
      hpp_transaksi: hppVal,
      laba_kotor_transaksi: isBerhasil ? totalVal - hppVal : 0,
    };
  });

  const berhasilOnly = penjualan.filter(
    (item) => item.status_pembayaran === "berhasil"
  );

  return {
    periode: {
      preset: range.preset,
      start_date: range.start_date,
      end_date: range.end_date,
      label: range.label,
    },
    penjualan,
    rekap_terfilter: {
      jumlah_baris: penjualan.length,
      jumlah_transaksi_berhasil: berhasilOnly.length,
      total_pemasukan_berhasil: berhasilOnly.reduce(
        (acc, t) => acc + t.total,
        0
      ),
      total_item_berhasil: berhasilOnly.reduce(
        (acc, t) => acc + t.jumlah_item,
        0
      ),
    },
  };
}

/**
 * 3. GET /api/laporan/pengeluaran
 * Mengambil daftar pengeluaran dari tabel `pengeluaran` sesuai filter tanggal, kategori, & pencarian.
 */
async function getLaporanPengeluaran(query = {}) {
  await ensureAllReportSchemas();
  const range = resolveReportDateRange(query);

  const whereClauses = [
    "p.tanggal_pengeluaran >= ?",
    "p.tanggal_pengeluaran <= ?",
  ];
  const params = [range.start_ts, range.end_ts];

  if (
    typeof query.kategori === "string" &&
    query.kategori.trim() &&
    query.kategori.trim().toUpperCase() !== "ALL"
  ) {
    whereClauses.push("LOWER(p.kategori) = LOWER(?)");
    params.push(query.kategori.trim());
  }

  if (typeof query.search === "string" && query.search.trim()) {
    const q = `%${query.search.trim()}%`;
    whereClauses.push(
      `(p.nama_pengeluaran LIKE ? OR COALESCE(p.keterangan, '') LIKE ? OR p.kategori LIKE ? OR COALESCE(u.nama, u.username, '') LIKE ?)`
    );
    params.push(q, q, q, q);
  }

  const [rows] = await db.query(
    `SELECT
       p.id,
       p.user_id,
       DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m-%d') AS tanggal,
       DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m-%d %H:%i:%s') AS tanggal_waktu,
       p.tanggal_pengeluaran,
       p.kategori,
       p.nama_pengeluaran,
       p.keterangan,
       p.jumlah,
       COALESCE(u.nama, u.username, 'Admin') AS nama_admin
     FROM pengeluaran p
     LEFT JOIN users u ON p.user_id = u.id
     WHERE ${whereClauses.join(" AND ")}
     ORDER BY p.tanggal_pengeluaran DESC, p.id DESC`,
    params
  );

  const pengeluaran = rows.map((r) => {
    const nom = Number(r.jumlah || 0);
    return {
      id: Number(r.id),
      user_id: Number(r.user_id),
      tanggal: r.tanggal,
      tanggal_waktu: r.tanggal_waktu,
      tanggal_pengeluaran: r.tanggal_pengeluaran,
      kategori: r.kategori || "Lainnya",
      nama_pengeluaran: r.nama_pengeluaran || r.keterangan || "",
      keterangan: r.keterangan || "",
      nominal: nom,
      jumlah: nom,
      nama_admin: r.nama_admin || "Admin",
    };
  });

  return {
    periode: {
      preset: range.preset,
      start_date: range.start_date,
      end_date: range.end_date,
      label: range.label,
    },
    pengeluaran,
    rekap_terfilter: {
      jumlah_transaksi_pengeluaran: pengeluaran.length,
      total_pengeluaran: pengeluaran.reduce((acc, p) => acc + p.nominal, 0),
    },
  };
}

function buildDateListBetween(startYMD, endYMD) {
  const [sy, sm, sd] = startYMD.split("-").map(Number);
  const [ey, em, ed] = endYMD.split("-").map(Number);
  const start = new Date(sy, sm - 1, sd);
  const end = new Date(ey, em - 1, ed);
  const diffDays = Math.round((end - start) / (1000 * 60 * 60 * 24));

  // Jika rentang <= 62 hari, hasilkan deret harian berurutan penuh agar grafik harian rapi
  if (diffDays < 0 || diffDays > 62) {
    return null;
  }

  const dates = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    dates.push(formatLocalYMD(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

/**
 * 4. GET /api/laporan/grafik
 * Menyediakan data untuk 4 grafik laporan:
 * 1) Penjualan harian (berdasarkan transaksi berhasil dalam periode terpilih)
 * 2) Pemasukan dan pengeluaran (perbandingan pada periode terpilih)
 * 3) Ringkasan penjualan bulanan (6 bulan terakhir hingga bulan end_date)
 * 4) Distribusi pengeluaran berdasarkan kategori (dalam periode terpilih)
 */
async function getGrafikLaporan(query = {}) {
  await ensureAllReportSchemas();
  const range = resolveReportDateRange(query);

  // Query 1: Agregasi penjualan berhasil per hari dalam rentang filter
  const [salesDailyRows] = await db.query(
    `SELECT
       DATE_FORMAT(t.tanggal_transaksi, '%Y-%m-%d') AS tanggal,
       COALESCE(SUM(t.total), 0) AS penjualan_berhasil,
       COUNT(*) AS jumlah_transaksi
     FROM transaksi t
     WHERE t.status_pembayaran = 'berhasil'
       AND t.tanggal_transaksi >= ? AND t.tanggal_transaksi <= ?
     GROUP BY DATE_FORMAT(t.tanggal_transaksi, '%Y-%m-%d')
     ORDER BY tanggal ASC`,
    [range.start_ts, range.end_ts]
  );

  // Query 2: Agregasi pengeluaran per hari dalam rentang filter
  const [expDailyRows] = await db.query(
    `SELECT
       DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m-%d') AS tanggal,
       COALESCE(SUM(p.jumlah), 0) AS total_pengeluaran,
       COUNT(*) AS jumlah_pengeluaran
     FROM pengeluaran p
     WHERE p.tanggal_pengeluaran >= ? AND p.tanggal_pengeluaran <= ?
     GROUP BY DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m-%d')
     ORDER BY tanggal ASC`,
    [range.start_ts, range.end_ts]
  );

  const salesMap = new Map(
    salesDailyRows.map((r) => [
      r.tanggal,
      {
        penjualan_berhasil: Number(r.penjualan_berhasil || 0),
        jumlah_transaksi: Number(r.jumlah_transaksi || 0),
      },
    ])
  );
  const expMap = new Map(
    expDailyRows.map((r) => [
      r.tanggal,
      {
        total_pengeluaran: Number(r.total_pengeluaran || 0),
        jumlah_pengeluaran: Number(r.jumlah_pengeluaran || 0),
      },
    ])
  );

  const fullDates = buildDateListBetween(range.start_date, range.end_date);
  const activeDates =
    fullDates ||
    Array.from(new Set([...salesMap.keys(), ...expMap.keys()])).sort();

  const penjualanHarian = activeDates.map((tgl) => {
    const s = salesMap.get(tgl) || {
      penjualan_berhasil: 0,
      jumlah_transaksi: 0,
    };
    return {
      tanggal: tgl,
      label: formatShortDateLabel(tgl),
      penjualan_berhasil: s.penjualan_berhasil,
      jumlah_transaksi: s.jumlah_transaksi,
    };
  });

  const pemasukanVsPengeluaran = activeDates.map((tgl) => {
    const pemasukan = salesMap.get(tgl)?.penjualan_berhasil || 0;
    const pengeluaran = expMap.get(tgl)?.total_pengeluaran || 0;
    return {
      tanggal: tgl,
      label: formatShortDateLabel(tgl),
      pemasukan,
      pengeluaran,
      selisih: pemasukan - pengeluaran,
    };
  });

  // Query 3: Ringkasan penjualan bulanan (6 bulan terakhir berakhir pada bulan end_date)
  const [ey, em] = range.end_date.split("-").map(Number);
  const sixMonthsStartObj = new Date(ey, em - 6, 1);
  const sixMonthsEndObj = new Date(ey, em, 0);
  const monthStartTs = `${formatLocalYMD(sixMonthsStartObj)} 00:00:00`;
  const monthEndTs = `${formatLocalYMD(sixMonthsEndObj)} 23:59:59`;

  const [monthlySalesRows] = await db.query(
    `SELECT
       DATE_FORMAT(t.tanggal_transaksi, '%Y-%m') AS bulan,
       COALESCE(SUM(t.total), 0) AS penjualan_berhasil,
       COUNT(*) AS jumlah_transaksi
     FROM transaksi t
     WHERE t.status_pembayaran = 'berhasil'
       AND t.tanggal_transaksi >= ? AND t.tanggal_transaksi <= ?
     GROUP BY DATE_FORMAT(t.tanggal_transaksi, '%Y-%m')
     ORDER BY bulan ASC`,
    [monthStartTs, monthEndTs]
  );

  const [monthlyExpRows] = await db.query(
    `SELECT
       DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m') AS bulan,
       COALESCE(SUM(p.jumlah), 0) AS total_pengeluaran
     FROM pengeluaran p
     WHERE p.tanggal_pengeluaran >= ? AND p.tanggal_pengeluaran <= ?
     GROUP BY DATE_FORMAT(p.tanggal_pengeluaran, '%Y-%m')
     ORDER BY bulan ASC`,
    [monthStartTs, monthEndTs]
  );

  const monthlySalesMap = new Map(
    monthlySalesRows.map((r) => [
      r.bulan,
      {
        penjualan_berhasil: Number(r.penjualan_berhasil || 0),
        jumlah_transaksi: Number(r.jumlah_transaksi || 0),
      },
    ])
  );
  const monthlyExpMap = new Map(
    monthlyExpRows.map((r) => [r.bulan, Number(r.total_pengeluaran || 0)])
  );

  const penjualanBulanan = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(ey, em - 1 - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
      2,
      "0"
    )}`;
    const ms = monthlySalesMap.get(ym) || {
      penjualan_berhasil: 0,
      jumlah_transaksi: 0,
    };
    const me = monthlyExpMap.get(ym) || 0;
    penjualanBulanan.push({
      bulan: ym,
      label: formatMonthLabel(ym),
      penjualan_berhasil: ms.penjualan_berhasil,
      pengeluaran: me,
      jumlah_transaksi: ms.jumlah_transaksi,
    });
  }

  // Query 4: Distribusi pengeluaran berdasarkan kategori dalam rentang filter
  const [distKategoriRows] = await db.query(
    `SELECT
       COALESCE(NULLIF(TRIM(p.kategori), ''), 'Lainnya') AS kategori,
       COALESCE(SUM(p.jumlah), 0) AS total,
       COUNT(*) AS jumlah_transaksi
     FROM pengeluaran p
     WHERE p.tanggal_pengeluaran >= ? AND p.tanggal_pengeluaran <= ?
     GROUP BY COALESCE(NULLIF(TRIM(p.kategori), ''), 'Lainnya')
     ORDER BY total DESC`,
    [range.start_ts, range.end_ts]
  );

  const grandTotalKat = distKategoriRows.reduce(
    (acc, r) => acc + Number(r.total || 0),
    0
  );

  const distribusiPengeluaranKategori = distKategoriRows.map((r) => {
    const val = Number(r.total || 0);
    const pct =
      grandTotalKat > 0
        ? Math.round((val / grandTotalKat) * 1000) / 10
        : 0;
    return {
      kategori: r.kategori,
      total: val,
      jumlah_transaksi: Number(r.jumlah_transaksi || 0),
      persentase: pct,
    };
  });

  return {
    periode: {
      preset: range.preset,
      start_date: range.start_date,
      end_date: range.end_date,
      label: range.label,
    },
    penjualan_harian: penjualanHarian,
    pemasukan_vs_pengeluaran: pemasukanVsPengeluaran,
    penjualan_bulanan: penjualanBulanan,
    distribusi_pengeluaran_kategori: distribusiPengeluaranKategori,
  };
}

/**
 * 5. GET /api/laporan/pengembalian
 * Mengambil riwayat pengembalian barang (refund) dalam periode tanggal laporan.
 */
async function getLaporanPengembalian(query = {}) {
  await ensureAllReportSchemas();
  const range = resolveReportDateRange(query);

  const pengembalian = await getAllPengembalian(
    { role: "admin" },
    {
      start_ts: range.start_ts,
      end_ts: range.end_ts,
      search: query.search || "",
    }
  );

  const totalRefund = pengembalian.reduce(
    (acc, r) => acc + Number(r.total_refund || 0),
    0
  );
  const totalQty = pengembalian.reduce(
    (acc, r) => acc + Number(r.total_qty_dikembalikan || 0),
    0
  );
  const uniqueTrx = new Set(pengembalian.map((r) => r.transaksi_id)).size;

  return {
    periode: {
      preset: range.preset,
      start_date: range.start_date,
      end_date: range.end_date,
      label: range.label,
    },
    pengembalian,
    rekap_terfilter: {
      total_refund: Math.round(totalRefund * 100) / 100,
      total_qty_direfund: totalQty,
      jumlah_catatan_pengembalian: pengembalian.length,
      jumlah_transaksi_direfund: uniqueTrx,
    },
  };
}

module.exports = {
  resolveReportDateRange,
  getRingkasanLaporan,
  getLaporanPenjualan,
  getLaporanPengeluaran,
  getLaporanPengembalian,
  getGrafikLaporan,
};

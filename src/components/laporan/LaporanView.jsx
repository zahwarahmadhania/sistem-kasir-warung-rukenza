import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Wallet,
  TrendingUp,
  ArrowDownCircle,
  CheckCircle2,
  ReceiptText,
  RefreshCw,
  Printer,
  FileText,
  FileSpreadsheet,
  Calendar,
  AlertCircle,
  Info,
} from "lucide-react";
import {
  PageHeader,
  StatisticCard,
  PrimaryButton,
  SecondaryButton,
  SearchInput,
  StatusBadge,
  Pagination,
} from "../ui";
import { formatRupiah } from "../../utils/formatters";
import { reportService } from "../../services/reportService";
import {
  DailySalesChart,
  IncomeVsExpenseChart,
  MonthlySalesChart,
  ExpenseCategoryChart,
} from "./ReportCharts";
import {
  exportLaporanToExcel,
  exportLaporanToPdfDocument,
} from "../../utils/reportExporters";

const PRESET_FILTERS = [
  { id: "hari_ini", label: "Hari Ini" },
  { id: "kemarin", label: "Kemarin" },
  { id: "7_hari", label: "7 Hari Terakhir" },
  { id: "bulan_ini", label: "Bulan Ini" },
  { id: "bulan_lalu", label: "Bulan Sebelumnya" },
  { id: "manual", label: "Rentang Manual" },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  "Pembelian Stok Barang",
  "Operasional",
  "Listrik dan Air",
  "Transportasi",
  "Perlengkapan",
  "Lainnya",
];

function getTodayYMD() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getFirstDayOfMonthYMD() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${yyyy}-${mm}-01`;
}

function formatDateTimeDisplay(val) {
  if (!val) return "-";
  const str = String(val);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    const [dPart, tPart] = str.split(" ");
    const [y, m, d] = dPart.split("-").map(Number);
    const dateFmt = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(y, m - 1, d));
    return `${dateFmt} • ${tPart.slice(0, 5)}`;
  }
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return str;
  return dt.toLocaleString("id-ID");
}

function formatDateOnlyDisplay(val) {
  if (!val) return "-";
  const clean = String(val).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split("-").map(Number);
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(y, m - 1, d));
  }
  return clean;
}

function getStatusBadgeVariant(status) {
  const s = String(status || "").toLowerCase();
  if (s === "berhasil") return "success";
  if (s === "gagal") return "danger";
  return "warning";
}

export default function LaporanView({ currentUser, token, onShowToast }) {
  const isAdmin = currentUser?.role === "admin";

  // Filter Periode Tanggal Utama
  const [preset, setPreset] = useState("bulan_ini");
  const [manualStartInput, setManualStartInput] = useState(() =>
    getFirstDayOfMonthYMD()
  );
  const [manualEndInput, setManualEndInput] = useState(() => getTodayYMD());
  const [appliedManualRange, setAppliedManualRange] = useState(() => ({
    start_date: getFirstDayOfMonthYMD(),
    end_date: getTodayYMD(),
  }));

  // Data dari 4 Endpoint Backend MySQL
  const [periodeInfo, setPeriodeInfo] = useState({
    preset: "bulan_ini",
    start_date: getFirstDayOfMonthYMD(),
    end_date: getTodayYMD(),
    label: "Bulan Ini",
  });
  const [ringkasan, setRingkasan] = useState(null);
  const [penjualanList, setPenjualanList] = useState([]);
  const [pengeluaranList, setPengeluaranList] = useState([]);
  const [grafikData, setGrafikData] = useState({
    penjualan_harian: [],
    pemasukan_vs_pengeluaran: [],
    penjualan_bulanan: [],
    distribusi_pengeluaran_kategori: [],
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filter Tabel Laporan Penjualan
  const [searchPenjualan, setSearchPenjualan] = useState("");
  const [filterMetodePenjualan, setFilterMetodePenjualan] = useState("ALL");
  const [filterStatusPenjualan, setFilterStatusPenjualan] = useState("berhasil");
  const [pagePenjualan, setPagePenjualan] = useState(1);

  // Filter Tabel Laporan Pengeluaran (Tanggal mengikuti periode laporan + opsional tanggal spesifik & kategori)
  const [searchPengeluaran, setSearchPengeluaran] = useState("");
  const [filterKategoriPengeluaran, setFilterKategoriPengeluaran] =
    useState("ALL");
  const [filterTanggalSpesifikPengeluaran, setFilterTanggalSpesifikPengeluaran] =
    useState("");
  const [pagePengeluaran, setPagePengeluaran] = useState(1);

  const PAGE_SIZE = 8;

  const queryParams = useMemo(() => {
    if (preset === "manual") {
      return {
        preset: "manual",
        start_date: appliedManualRange.start_date,
        end_date: appliedManualRange.end_date,
      };
    }
    return { preset };
  }, [preset, appliedManualRange]);

  const reloadLaporan = useCallback(async () => {
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken || !isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [ringkasanRes, penjualanRes, pengeluaranRes, grafikRes] =
        await Promise.all([
          reportService.getRingkasan(queryParams, activeToken),
          reportService.getPenjualan(queryParams, activeToken),
          reportService.getPengeluaran(queryParams, activeToken),
          reportService.getGrafik(queryParams, activeToken),
        ]);

      if (ringkasanRes?.periode) {
        setPeriodeInfo(ringkasanRes.periode);
      }
      setRingkasan(ringkasanRes?.data || null);
      setPenjualanList(
        Array.isArray(penjualanRes?.data) ? penjualanRes.data : []
      );
      setPengeluaranList(
        Array.isArray(pengeluaranRes?.data) ? pengeluaranRes.data : []
      );
      if (grafikRes?.data) {
        setGrafikData(grafikRes.data);
      }
    } catch (err) {
      setError(
        err.message ||
          "Gagal memuat laporan usaha dari server MySQL. Pastikan server backend aktif."
      );
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin, queryParams]);

  useEffect(() => {
    let active = true;
    async function load() {
      const activeToken = token || sessionStorage.getItem("token");
      if (!activeToken || !isAdmin) {
        if (active) setLoading(false);
        return;
      }

      setLoading(true);
      setError("");
      try {
        const [ringkasanRes, penjualanRes, pengeluaranRes, grafikRes] =
          await Promise.all([
            reportService.getRingkasan(queryParams, activeToken),
            reportService.getPenjualan(queryParams, activeToken),
            reportService.getPengeluaran(queryParams, activeToken),
            reportService.getGrafik(queryParams, activeToken),
          ]);

        if (!active) return;

        if (ringkasanRes?.periode) {
          setPeriodeInfo(ringkasanRes.periode);
        }
        setRingkasan(ringkasanRes?.data || null);
        setPenjualanList(
          Array.isArray(penjualanRes?.data) ? penjualanRes.data : []
        );
        setPengeluaranList(
          Array.isArray(pengeluaranRes?.data) ? pengeluaranRes.data : []
        );
        if (grafikRes?.data) {
          setGrafikData(grafikRes.data);
        }
      } catch (err) {
        if (!active) return;
        setError(
          err.message || "Gagal memuat data laporan usaha dari database MySQL."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [token, isAdmin, queryParams]);

  const kategoriPengeluaranOptions = useMemo(() => {
    const set = new Set(DEFAULT_EXPENSE_CATEGORIES);
    for (const p of pengeluaranList) {
      if (p.kategori && p.kategori.trim()) {
        set.add(p.kategori.trim());
      }
    }
    return Array.from(set);
  }, [pengeluaranList]);

  // Data Laporan Penjualan terfilter di tabel
  const filteredPenjualan = useMemo(() => {
    const q = searchPenjualan.trim().toLowerCase();
    return penjualanList.filter((item) => {
      const matchSearch =
        !q ||
        `${item.kode_transaksi || ""} ${item.nama_kasir || ""}`
          .toLowerCase()
          .includes(q);
      const matchMetode =
        filterMetodePenjualan === "ALL" ||
        String(item.metode_pembayaran || "").toLowerCase() ===
          filterMetodePenjualan.toLowerCase();
      const matchStatus =
        filterStatusPenjualan === "ALL" ||
        String(item.status_pembayaran || "").toLowerCase() ===
          filterStatusPenjualan.toLowerCase();
      return matchSearch && matchMetode && matchStatus;
    });
  }, [
    penjualanList,
    searchPenjualan,
    filterMetodePenjualan,
    filterStatusPenjualan,
  ]);

  // Data Laporan Pengeluaran terfilter di tabel
  const filteredPengeluaran = useMemo(() => {
    const q = searchPengeluaran.trim().toLowerCase();
    return pengeluaranList.filter((item) => {
      const matchSearch =
        !q ||
        `${item.nama_pengeluaran || ""} ${item.keterangan || ""} ${
          item.kategori || ""
        } ${item.nama_admin || ""}`
          .toLowerCase()
          .includes(q);
      const matchKategori =
        filterKategoriPengeluaran === "ALL" ||
        String(item.kategori || "").toLowerCase() ===
          filterKategoriPengeluaran.toLowerCase();
      const matchTanggal =
        !filterTanggalSpesifikPengeluaran ||
        String(item.tanggal || "").slice(0, 10) ===
          filterTanggalSpesifikPengeluaran;
      return matchSearch && matchKategori && matchTanggal;
    });
  }, [
    pengeluaranList,
    searchPengeluaran,
    filterKategoriPengeluaran,
    filterTanggalSpesifikPengeluaran,
  ]);

  // Proteksi role komponen: Kasir dilarang mengakses
  if (!isAdmin) {
    return null;
  }

  const totalPagesPenjualan = Math.max(
    1,
    Math.ceil(filteredPenjualan.length / PAGE_SIZE)
  );
  const safePagePenjualan = Math.min(pagePenjualan, totalPagesPenjualan);
  const paginatedPenjualan = filteredPenjualan.slice(
    (safePagePenjualan - 1) * PAGE_SIZE,
    safePagePenjualan * PAGE_SIZE
  );

  const totalPagesPengeluaran = Math.max(
    1,
    Math.ceil(filteredPengeluaran.length / PAGE_SIZE)
  );
  const safePagePengeluaran = Math.min(pagePengeluaran, totalPagesPengeluaran);
  const paginatedPengeluaran = filteredPengeluaran.slice(
    (safePagePengeluaran - 1) * PAGE_SIZE,
    safePagePengeluaran * PAGE_SIZE
  );

  function handleSelectPreset(newPreset) {
    setPreset(newPreset);
    setPagePenjualan(1);
    setPagePengeluaran(1);
    setFilterTanggalSpesifikPengeluaran("");
  }

  function handleApplyManualRange(e) {
    e.preventDefault();
    if (!manualStartInput || !manualEndInput) {
      onShowToast?.("Pilih tanggal mulai dan tanggal selesai.", "warning");
      return;
    }
    if (manualStartInput > manualEndInput) {
      onShowToast?.(
        "Tanggal mulai tidak boleh melebihi tanggal selesai.",
        "error"
      );
      return;
    }
    setAppliedManualRange({
      start_date: manualStartInput,
      end_date: manualEndInput,
    });
    setPreset("manual");
    setPagePenjualan(1);
    setPagePengeluaran(1);
    setFilterTanggalSpesifikPengeluaran("");
  }

  function handleExportExcel() {
    exportLaporanToExcel({
      periode: periodeInfo,
      ringkasan,
      penjualan: filteredPenjualan,
      pengeluaran: filteredPengeluaran,
      adminName: currentUser?.name || "Administrator",
      kategoriPengeluaranFilter: filterKategoriPengeluaran,
      statusPenjualanFilter: filterStatusPenjualan,
    });
    onShowToast?.(
      `File Excel laporan periode ${periodeInfo.start_date} s/d ${periodeInfo.end_date} berhasil diunduh.`,
      "success"
    );
  }

  function handleExportPdf() {
    exportLaporanToPdfDocument({
      periode: periodeInfo,
      ringkasan,
      penjualan: filteredPenjualan,
      pengeluaran: filteredPengeluaran,
      adminName: currentUser?.name || "Administrator",
      kategoriPengeluaranFilter: filterKategoriPengeluaran,
      statusPenjualanFilter: filterStatusPenjualan,
    });
    onShowToast?.(
      "Membuka pratinjau dokumen PDF A4 (pilih 'Save as PDF' pada dialog cetak).",
      "success"
    );
  }

  const totalPengeluaranTerfilter = filteredPengeluaran.reduce(
    (acc, p) => acc + Number(p.nominal ?? p.jumlah ?? 0),
    0
  );

  return (
    <div className="laporan-page-root">
      <PageHeader
        eyebrow="ANALITIK & LAPORAN KEUANGAN USAHA"
        title="Laporan Usaha Warung"
        subtitle="Rekapitulasi penjualan berhasil, pemasukan kas & Midtrans, HPP, pengeluaran operasional, serta perhitungan laba dari database MySQL."
        actions={
          <div className="no-print" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={reloadLaporan}
            >
              Muat Ulang
            </SecondaryButton>
            <SecondaryButton icon={Printer} onClick={() => window.print()}>
              Cetak Laporan
            </SecondaryButton>
            <SecondaryButton icon={FileText} onClick={handleExportPdf}>
              Ekspor PDF
            </SecondaryButton>
            <PrimaryButton icon={FileSpreadsheet} onClick={handleExportExcel}>
              Ekspor Excel
            </PrimaryButton>
          </div>
        }
      />

      {/* Panel Filter Periode Tanggal Utama */}
      <div className="table-card" style={{ padding: "16px 20px", marginBottom: "20px" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div
            className="no-print"
            style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}
          >
            <span
              style={{
                fontSize: "12px",
                fontWeight: 700,
                color: "var(--text-muted)",
                marginRight: "4px",
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <Calendar size={14} color="var(--primary)" />
              PERIODE:
            </span>
            {PRESET_FILTERS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`quick-cash-chip ${
                  preset === p.id ? "active-preset-chip" : ""
                }`}
                style={
                  preset === p.id
                    ? {
                        background: "var(--primary)",
                        color: "#FFFFFF",
                        borderColor: "var(--primary)",
                      }
                    : undefined
                }
                onClick={() => handleSelectPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <StatusBadge variant="success">
            Periode Aktif: {periodeInfo.label} ({periodeInfo.start_date} s/d{" "}
            {periodeInfo.end_date})
          </StatusBadge>
        </div>

        {preset === "manual" && (
          <form
            onSubmit={handleApplyManualRange}
            className="no-print"
            style={{
              display: "flex",
              alignItems: "flex-end",
              gap: "12px",
              flexWrap: "wrap",
              marginTop: "14px",
              paddingTop: "14px",
              borderTop: "1px solid var(--border-color)",
            }}
          >
            <div>
              <label
                htmlFor="laporan-start-date"
                style={{
                  display: "block",
                  fontSize: "11.5px",
                  fontWeight: 700,
                  marginBottom: "4px",
                }}
              >
                Dari Tanggal
              </label>
              <input
                id="laporan-start-date"
                type="date"
                className="form-input-field"
                style={{ height: "38px", width: "auto" }}
                value={manualStartInput}
                onChange={(e) => setManualStartInput(e.target.value)}
                required
              />
            </div>
            <div>
              <label
                htmlFor="laporan-end-date"
                style={{
                  display: "block",
                  fontSize: "11.5px",
                  fontWeight: 700,
                  marginBottom: "4px",
                }}
              >
                Sampai Tanggal
              </label>
              <input
                id="laporan-end-date"
                type="date"
                className="form-input-field"
                style={{ height: "38px", width: "auto" }}
                value={manualEndInput}
                onChange={(e) => setManualEndInput(e.target.value)}
                required
              />
            </div>
            <PrimaryButton type="submit" style={{ height: "38px" }}>
              Terapkan Rentang
            </PrimaryButton>
          </form>
        )}
      </div>

      {error && (
        <div className="notice-box error">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {/* 5 Kartu Ringkasan Laporan */}
      <div className="laporan-summary-grid">
        <StatisticCard
          title="Total Penjualan"
          value={formatRupiah(ringkasan?.total_penjualan ?? 0)}
          note={
            (ringkasan?.jumlah_transaksi_pending ?? 0) > 0
              ? `${ringkasan.jumlah_transaksi_pending} trx pending (${formatRupiah(
                  ringkasan.nominal_transaksi_pending
                )}) tidak dihitung`
              : "Hanya dari penjualan berstatus berhasil"
          }
          icon={TrendingUp}
          variant="green"
        />
        <StatisticCard
          title="Pemasukan Penjualan Berhasil"
          value={formatRupiah(ringkasan?.total_pemasukan_berhasil ?? 0)}
          note={`Tunai ${formatRupiah(
            ringkasan?.pemasukan_tunai ?? 0
          )} • Non-Tunai ${formatRupiah(ringkasan?.pemasukan_non_tunai ?? 0)}`}
          icon={Wallet}
          variant="green"
        />
        <StatisticCard
          title="Total Pengeluaran"
          value={formatRupiah(ringkasan?.total_pengeluaran ?? 0)}
          note={`${
            ringkasan?.jumlah_transaksi_pengeluaran ?? 0
          } catatan pengeluaran tersimpan`}
          icon={ArrowDownCircle}
          variant="red"
        />
        <StatisticCard
          title="Keuntungan Bersih"
          value={formatRupiah(ringkasan?.keuntungan_bersih ?? 0)}
          note="Laba Kotor (Omzet − HPP) − Operasional Non-Stok"
          icon={CheckCircle2}
          variant={(ringkasan?.keuntungan_bersih ?? 0) >= 0 ? "green" : "red"}
        />
        <StatisticCard
          title="Jumlah Transaksi Berhasil"
          value={ringkasan?.jumlah_transaksi_berhasil ?? 0}
          note={`${
            ringkasan?.jumlah_item_terjual ?? 0
          } unit barang terjual lunas`}
          icon={ReceiptText}
          variant="blue"
        />
      </div>

      {/* Panel Rincian Perhitungan Keuangan (Membedakan Laba Kotor, Arus Kas, & Keuntungan Bersih) */}
      <div className="table-card" style={{ marginBottom: "24px" }}>
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Rincian Perhitungan Laba &amp; Arus Kas Operasional</h2>
            <p>
              Pemisahan tegas antara Laba Kotor (setelah HPP), Keuntungan Bersih
              Akuntansi, dan Selisih Pemasukan dikurangi Pengeluaran.
            </p>
          </div>
          <StatusBadge variant="neutral" showDot={false}>
            Anti-Hitung Ganda Tunai &amp; Midtrans
          </StatusBadge>
        </div>

        <div className="financial-breakdown-grid">
          <div className="breakdown-panel">
            <h3 style={{ fontSize: "13px", fontWeight: 800, marginBottom: "10px", color: "var(--primary-dark)" }}>
              A. Perhitungan Laba Akuntansi (Memperhitungkan HPP)
            </h3>
            <div className="breakdown-row">
              <span>1. Pemasukan Penjualan Berhasil (Omzet Sah)</span>
              <strong>
                {formatRupiah(ringkasan?.total_pemasukan_berhasil ?? 0)}
              </strong>
            </div>
            <div className="breakdown-row muted">
              <span>2. (−) Harga Pokok Penjualan / HPP Barang Terjual</span>
              <span>− {formatRupiah(ringkasan?.total_hpp ?? 0)}</span>
            </div>
            <div className="breakdown-row subtotal">
              <span>(=) Laba Kotor (Gross Profit)</span>
              <strong style={{ color: "var(--primary-dark)" }}>
                {formatRupiah(ringkasan?.laba_kotor ?? 0)}
              </strong>
            </div>
            <div className="breakdown-row muted">
              <span>
                3. (−) Biaya Operasional Warung (Non-Pembelian Stok)
              </span>
              <span>
                −{" "}
                {formatRupiah(
                  ringkasan?.pengeluaran_operasional_non_stok ?? 0
                )}
              </span>
            </div>
            <div className="breakdown-row total">
              <span>(=) Keuntungan Bersih (Net Profit)</span>
              <strong
                style={{
                  color:
                    (ringkasan?.keuntungan_bersih ?? 0) >= 0
                      ? "var(--primary-dark)"
                      : "var(--danger)",
                }}
              >
                {formatRupiah(ringkasan?.keuntungan_bersih ?? 0)}
              </strong>
            </div>
          </div>

          <div className="breakdown-panel">
            <h3 style={{ fontSize: "13px", fontWeight: 800, marginBottom: "10px", color: "var(--text-main)" }}>
              B. Selisih Pemasukan − Pengeluaran (Arus Kas, Bukan Laba Bersih)
            </h3>
            <div className="breakdown-row">
              <span>Total Pemasukan Penjualan Berhasil</span>
              <strong>
                {formatRupiah(ringkasan?.total_pemasukan_berhasil ?? 0)}
              </strong>
            </div>
            <div className="breakdown-row muted">
              <span>
                (−) Seluruh Pengeluaran Tercatat (Operasional + Belanja Stok{" "}
                {formatRupiah(ringkasan?.pengeluaran_pembelian_stok ?? 0)})
              </span>
              <span>− {formatRupiah(ringkasan?.total_pengeluaran ?? 0)}</span>
            </div>
            <div className="breakdown-row subtotal">
              <span>
                (=) Selisih Pemasukan − Pengeluaran (Belum Dikurangi HPP)
              </span>
              <strong>
                {formatRupiah(ringkasan?.selisih_pemasukan_pengeluaran ?? 0)}
              </strong>
            </div>

            <div
              className={`notice-box ${
                ringkasan?.catatan_hpp?.menggunakan_estimasi_historis
                  ? "warning"
                  : "info"
              }`}
              style={{ marginTop: "12px", marginBottom: 0, fontSize: "12px" }}
            >
              <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {ringkasan?.catatan_hpp?.keterangan ||
                  "Transaksi pending, gagal, atau kedaluwarsa tidak dihitung ke dalam pemasukan."}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Grafik Laporan */}
      <div className="charts-grid-two">
        <div className="table-card" style={{ marginBottom: 0 }}>
          <div className="table-header-bar">
            <div className="table-title-area">
              <h2>Grafik Penjualan Harian</h2>
              <p>Omzet transaksi berhasil per hari pada periode terpilih.</p>
            </div>
          </div>
          <div style={{ padding: "16px 20px" }}>
            <DailySalesChart data={grafikData.penjualan_harian} />
          </div>
        </div>

        <div className="table-card" style={{ marginBottom: 0 }}>
          <div className="table-header-bar">
            <div className="table-title-area">
              <h2>Grafik Pemasukan dan Pengeluaran</h2>
              <p>Perbandingan pemasukan penjualan berhasil vs pengeluaran.</p>
            </div>
          </div>
          <div style={{ padding: "16px 20px" }}>
            <IncomeVsExpenseChart data={grafikData.pemasukan_vs_pengeluaran} />
          </div>
        </div>

        <div className="table-card" style={{ marginBottom: 0 }}>
          <div className="table-header-bar">
            <div className="table-title-area">
              <h2>Ringkasan Penjualan Bulanan</h2>
              <p>Tren akumulasi penjualan berhasil selama 6 bulan terakhir.</p>
            </div>
          </div>
          <div style={{ padding: "16px 20px" }}>
            <MonthlySalesChart data={grafikData.penjualan_bulanan} />
          </div>
        </div>

        <div className="table-card" style={{ marginBottom: 0 }}>
          <div className="table-header-bar">
            <div className="table-title-area">
              <h2>Distribusi Pengeluaran per Kategori</h2>
              <p>Proporsi biaya pengeluaran berdasarkan kategori aktif.</p>
            </div>
          </div>
          <div style={{ padding: "16px 20px" }}>
            <ExpenseCategoryChart
              data={grafikData.distribusi_pengeluaran_kategori}
            />
          </div>
        </div>
      </div>

      {/* Tabel 1: Laporan Penjualan */}
      <div className="table-card">
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Laporan Penjualan</h2>
            <p>
              Rincian transaksi penjualan pada periode {periodeInfo.start_date}{" "}
              s/d {periodeInfo.end_date}.
            </p>
          </div>
          <StatusBadge variant="success">
            {ringkasan?.jumlah_transaksi_berhasil ?? 0} Transaksi Berhasil ={" "}
            {formatRupiah(ringkasan?.total_pemasukan_berhasil ?? 0)}
          </StatusBadge>
        </div>

        <div className="table-toolbar no-print">
          <div className="table-filters" style={{ flex: 1 }}>
            <SearchInput
              value={searchPenjualan}
              onChange={(val) => {
                setSearchPenjualan(val);
                setPagePenjualan(1);
              }}
              placeholder="Cari kode transaksi atau nama kasir..."
            />

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 160 }}
              value={filterStatusPenjualan}
              onChange={(e) => {
                setFilterStatusPenjualan(e.target.value);
                setPagePenjualan(1);
              }}
              aria-label="Filter Status Penjualan"
            >
              <option value="berhasil">Status: Berhasil (Pemasukan Sah)</option>
              <option value="ALL">Semua Status Transaksi</option>
              <option value="pending">Pending (Tidak Dihitung)</option>
              <option value="gagal">Gagal (Tidak Dihitung)</option>
            </select>

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 150 }}
              value={filterMetodePenjualan}
              onChange={(e) => {
                setFilterMetodePenjualan(e.target.value);
                setPagePenjualan(1);
              }}
              aria-label="Filter Metode Pembayaran"
            >
              <option value="ALL">Semua Metode</option>
              <option value="tunai">Tunai</option>
              <option value="qris">QRIS</option>
              <option value="transfer">Transfer VA</option>
            </select>

            {(searchPenjualan ||
              filterMetodePenjualan !== "ALL" ||
              filterStatusPenjualan !== "berhasil") && (
              <SecondaryButton
                style={{ height: 40, padding: "0 12px", fontSize: "12.5px" }}
                onClick={() => {
                  setSearchPenjualan("");
                  setFilterMetodePenjualan("ALL");
                  setFilterStatusPenjualan("berhasil");
                  setPagePenjualan(1);
                }}
              >
                Reset
              </SecondaryButton>
            )}
          </div>

          <span className="table-count-text">
            Menampilkan {filteredPenjualan.length} dari {penjualanList.length}{" "}
            transaksi
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kode Transaksi</th>
                <th>Tanggal dan Jam</th>
                <th>Nama Kasir</th>
                <th>Jumlah Item</th>
                <th>Metode Pembayaran</th>
                <th>Status Pembayaran</th>
                <th style={{ textAlign: "right" }}>Total Transaksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    Memuat laporan penjualan dari database MySQL...
                  </td>
                </tr>
              ) : paginatedPenjualan.length === 0 ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    <h3>Tidak Ada Data Penjualan</h3>
                    <p>
                      Belum ada transaksi yang cocok dengan filter periode dan
                      status pada rentang ini.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedPenjualan.map((trx) => (
                  <tr key={trx.id}>
                    <td>
                      <span className="product-code-badge">
                        {trx.kode_transaksi}
                      </span>
                    </td>
                    <td style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                      {formatDateTimeDisplay(
                        trx.tanggal_waktu || trx.tanggal_transaksi
                      )}
                    </td>
                    <td className="product-name-cell">
                      {trx.nama_kasir || "Kasir"}
                    </td>
                    <td>
                      <strong>{trx.jumlah_item ?? 0}</strong> item
                    </td>
                    <td>
                      <span
                        className="category-pill"
                        style={{ textTransform: "uppercase" }}
                      >
                        {trx.metode_pembayaran}
                      </span>
                    </td>
                    <td>
                      <StatusBadge
                        variant={getStatusBadgeVariant(trx.status_pembayaran)}
                      >
                        {trx.status_pembayaran}
                      </StatusBadge>
                      {trx.status_pembayaran !== "berhasil" && (
                        <span
                          style={{
                            display: "block",
                            fontSize: "10.5px",
                            color: "var(--text-muted)",
                            marginTop: 2,
                          }}
                        >
                          Tidak masuk pemasukan
                        </span>
                      )}
                    </td>
                    <td
                      className="price-selling"
                      style={{
                        textAlign: "right",
                        opacity: trx.status_pembayaran === "berhasil" ? 1 : 0.6,
                      }}
                    >
                      {formatRupiah(trx.total)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={safePagePenjualan}
          totalPages={totalPagesPenjualan}
          totalItems={filteredPenjualan.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPagePenjualan}
        />
      </div>

      {/* Tabel 2: Laporan Pengeluaran */}
      <div className="table-card">
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Laporan Pengeluaran</h2>
            <p>
              Daftar pengeluaran warung dari tabel pengeluaran pada periode{" "}
              {periodeInfo.start_date} s/d {periodeInfo.end_date}.
            </p>
          </div>
          <StatusBadge variant="danger">
            Total Terfilter: {formatRupiah(totalPengeluaranTerfilter)}
          </StatusBadge>
        </div>

        <div className="table-toolbar no-print">
          <div className="table-filters" style={{ flex: 1 }}>
            <SearchInput
              value={searchPengeluaran}
              onChange={(val) => {
                setSearchPengeluaran(val);
                setPagePengeluaran(1);
              }}
              placeholder="Cari nama pengeluaran, keterangan, atau admin..."
            />

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 185 }}
              value={filterKategoriPengeluaran}
              onChange={(e) => {
                setFilterKategoriPengeluaran(e.target.value);
                setPagePengeluaran(1);
              }}
              aria-label="Filter Kategori Pengeluaran"
            >
              <option value="ALL">Semua Kategori</option>
              {kategoriPengeluaranOptions.map((kat) => (
                <option key={kat} value={kat}>
                  {kat}
                </option>
              ))}
            </select>

            <input
              type="date"
              className="form-input-field"
              style={{ width: "auto", height: 40 }}
              min={periodeInfo.start_date}
              max={periodeInfo.end_date}
              value={filterTanggalSpesifikPengeluaran}
              onChange={(e) => {
                setFilterTanggalSpesifikPengeluaran(e.target.value);
                setPagePengeluaran(1);
              }}
              aria-label="Filter Tanggal Spesifik Pengeluaran"
            />

            {(searchPengeluaran ||
              filterKategoriPengeluaran !== "ALL" ||
              filterTanggalSpesifikPengeluaran) && (
              <SecondaryButton
                style={{ height: 40, padding: "0 12px", fontSize: "12.5px" }}
                onClick={() => {
                  setSearchPengeluaran("");
                  setFilterKategoriPengeluaran("ALL");
                  setFilterTanggalSpesifikPengeluaran("");
                  setPagePengeluaran(1);
                }}
              >
                Reset
              </SecondaryButton>
            )}
          </div>

          <span className="table-count-text">
            Menampilkan {filteredPengeluaran.length} dari{" "}
            {pengeluaranList.length} pengeluaran
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Tanggal Pengeluaran</th>
                <th>Kategori</th>
                <th>Nama Pengeluaran</th>
                <th>Keterangan</th>
                <th>Admin Pencatat</th>
                <th style={{ textAlign: "right" }}>Nominal</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" className="table-empty-state">
                    Memuat laporan pengeluaran dari database MySQL...
                  </td>
                </tr>
              ) : paginatedPengeluaran.length === 0 ? (
                <tr>
                  <td colSpan="6" className="table-empty-state">
                    <h3>Belum Ada Data Pengeluaran</h3>
                    <p>
                      Tidak ada catatan pengeluaran pada rentang tanggal atau
                      filter kategori yang dipilih.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedPengeluaran.map((item) => (
                  <tr key={item.id}>
                    <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>
                      {formatDateOnlyDisplay(
                        item.tanggal || item.tanggal_pengeluaran
                      )}
                    </td>
                    <td>
                      <span className="category-pill">
                        {item.kategori || "Lainnya"}
                      </span>
                    </td>
                    <td className="product-name-cell">
                      {item.nama_pengeluaran}
                    </td>
                    <td
                      style={{
                        maxWidth: "260px",
                        fontSize: "12.5px",
                        color: item.keterangan
                          ? "var(--text-muted)"
                          : "var(--text-light)",
                      }}
                    >
                      {item.keterangan ? item.keterangan : "-"}
                    </td>
                    <td>{item.nama_admin || "Admin"}</td>
                    <td
                      style={{
                        textAlign: "right",
                        fontWeight: 700,
                        color: "var(--danger)",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {formatRupiah(item.nominal ?? item.jumlah ?? 0)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={safePagePengeluaran}
          totalPages={totalPagesPengeluaran}
          totalItems={filteredPengeluaran.length}
          pageSize={PAGE_SIZE}
          onPageChange={setPagePengeluaran}
        />
      </div>
    </div>
  );
}

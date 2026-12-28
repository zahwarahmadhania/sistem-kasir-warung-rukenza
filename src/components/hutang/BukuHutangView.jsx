import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  Wallet,
  CheckCircle2,
  Clock,
  RefreshCw,
  Plus,
  Eye,
  Banknote,
  Pencil,
  Ban,
  AlertCircle,
  UserCheck,
} from "lucide-react";
import {
  PageHeader,
  StatisticCard,
  PrimaryButton,
  SecondaryButton,
  SearchInput,
  StatusBadge,
  Modal,
  Pagination,
} from "../ui";
import { formatRupiah } from "../../utils/formatters";
import { debtService } from "../../services/debtService";

function getDebtStatusInfo(status) {
  const s = String(status || "").toLowerCase();
  if (s === "lunas") return { label: "Lunas", variant: "success" };
  if (s === "sebagian") return { label: "Sebagian", variant: "warning" };
  if (s === "dibatalkan") return { label: "Dibatalkan", variant: "neutral" };
  return { label: "Belum Lunas", variant: "danger" };
}

const BULAN_INDONESIA = [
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

function formatDateTimeWib(val) {
  if (!val) return "-";
  const str = String(val).trim();

  // Jika sudah dalam format "YYYY-MM-DD HH:mm:ss" (WIB dari server)
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    const [dPart, tPart] = str.split(" ");
    const [y, m, d] = dPart.split("-").map(Number);
    const monthName = BULAN_INDONESIA[m - 1] || String(m);
    return `${d} ${monthName} ${y}, ${tPart} WIB`;
  }

  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return str;

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(dt);

  const map = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  const monthName = BULAN_INDONESIA[Number(map.month) - 1] || map.month;
  return `${Number(map.day)} ${monthName} ${map.year}, ${hour}:${map.minute}:${map.second} WIB`;
}

function formatDateTimeId(val) {
  return formatDateTimeWib(val);
}

function formatDateOnlyId(val) {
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

const EMPTY_DEBT_FORM = {
  nama_pelanggan: "",
  telepon_pelanggan: "",
  alamat_pelanggan: "",
  total_hutang: "",
  jatuh_tempo: "",
  keterangan: "",
};

const EMPTY_PAY_FORM = {
  nominal_bayar: "",
  metode_pembayaran: "tunai",
  keterangan: "",
};

export default function BukuHutangView({ currentUser, token, onShowToast }) {
  const isAdmin = currentUser?.role === "admin";

  const [hutangList, setHutangList] = useState([]);
  const [ringkasan, setRingkasan] = useState({
    total_piutang_aktif: 0,
    total_hutang_tercatat: 0,
    total_sudah_dibayar: 0,
    jumlah_hutang_aktif: 0,
    jumlah_hutang_lunas: 0,
    jumlah_hutang_dibatalkan: 0,
    total_catatan_hutang: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filter & Pagination
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [filterTanggal, setFilterTanggal] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 8;

  // Modal Tambah / Edit Utang
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState(null);
  const [debtForm, setDebtForm] = useState(EMPTY_DEBT_FORM);
  const [debtFormErrors, setDebtFormErrors] = useState({});
  const [debtModalError, setDebtModalError] = useState("");
  const [savingDebt, setSavingDebt] = useState(false);

  // Modal Detail + Riwayat Pembayaran
  const [detailDebt, setDetailDebt] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Modal Catat Pembayaran / Cicilan
  const [payTarget, setPayTarget] = useState(null);
  const [payForm, setPayForm] = useState(EMPTY_PAY_FORM);
  const [payFormError, setPayFormError] = useState("");
  const [savingPay, setSavingPay] = useState(false);

  // Modal Batalkan Utang (Khusus Admin — Wajib Alasan)
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [savingCancel, setSavingCancel] = useState(false);

  const fetchHutang = useCallback(async () => {
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const res = await debtService.getDebts({}, activeToken);
      setHutangList(Array.isArray(res.data) ? res.data : []);
      if (res.ringkasan) {
        setRingkasan(res.ringkasan);
      }
    } catch (err) {
      setError(
        err.message || "Gagal memuat data Buku Hutang dari database MySQL."
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    async function init() {
      const activeToken = token || sessionStorage.getItem("token");
      if (!activeToken) {
        if (active) setLoading(false);
        return;
      }
      try {
        const res = await debtService.getDebts({}, activeToken);
        if (!active) return;
        setHutangList(Array.isArray(res.data) ? res.data : []);
        if (res.ringkasan) {
          setRingkasan(res.ringkasan);
        }
        setError("");
      } catch (err) {
        if (!active) return;
        setError(
          err.message || "Gagal memuat data Buku Hutang dari database MySQL."
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [token]);

  const filteredHutang = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hutangList.filter((item) => {
      const matchSearch =
        !q ||
        `${item.kode_hutang || ""} ${item.nama_pelanggan || ""} ${
          item.telepon_pelanggan || ""
        } ${item.keterangan || ""} ${item.nama_pencatat || ""}`
          .toLowerCase()
          .includes(q);

      const matchStatus =
        filterStatus === "ALL" ||
        String(item.status || "").toLowerCase() === filterStatus.toLowerCase();

      const itemDate = String(
        item.tanggal || item.tanggal_hutang || ""
      ).slice(0, 10);
      const matchDate = !filterTanggal || itemDate === filterTanggal;

      return matchSearch && matchStatus && matchDate;
    });
  }, [hutangList, search, filterStatus, filterTanggal]);

  const totalPages = Math.max(1, Math.ceil(filteredHutang.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedHutang = filteredHutang.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  // ===========================================================================
  // HANDLERS
  // ===========================================================================
  function handleOpenCreate() {
    setEditingDebt(null);
    setDebtForm(EMPTY_DEBT_FORM);
    setDebtFormErrors({});
    setDebtModalError("");
    setDebtModalOpen(true);
  }

  function handleOpenEdit(item) {
    if (!isAdmin) return;
    setEditingDebt(item);
    setDebtForm({
      nama_pelanggan: item.nama_pelanggan || "",
      telepon_pelanggan: item.telepon_pelanggan || "",
      alamat_pelanggan: item.alamat_pelanggan || "",
      total_hutang: item.total_hutang ?? "",
      jatuh_tempo: item.jatuh_tempo ? String(item.jatuh_tempo).slice(0, 10) : "",
      keterangan: item.keterangan || "",
    });
    setDebtFormErrors({});
    setDebtModalError("");
    setDebtModalOpen(true);
  }

  async function handleOpenDetail(item) {
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setDetailDebt(item);
    setLoadingDetail(true);
    try {
      const res = await debtService.getDebtById(item.id, activeToken);
      if (res?.data) {
        setDetailDebt(res.data);
      }
    } catch (err) {
      onShowToast?.(err.message || "Gagal memuat detail utang.", "error");
    } finally {
      setLoadingDetail(false);
    }
  }

  function handleOpenPayModal(item) {
    setPayTarget(item);
    setPayForm({
      nominal_bayar: "",
      metode_pembayaran: "tunai",
      keterangan: "",
    });
    setPayFormError("");
  }

  async function handleSubmitDebt(e) {
    e.preventDefault();
    setDebtModalError("");

    const errs = {};
    const namaTrim = debtForm.nama_pelanggan.trim();
    const totalNum = Number(debtForm.total_hutang);

    if (!namaTrim || namaTrim.length < 2) {
      errs.nama_pelanggan = "Nama pelanggan wajib diisi (minimal 2 karakter).";
    }
    if (
      debtForm.total_hutang === "" ||
      !Number.isFinite(totalNum) ||
      totalNum <= 0
    ) {
      errs.total_hutang = "Total utang harus lebih besar dari nol.";
    } else if (editingDebt && totalNum < Number(editingDebt.total_dibayar || 0)) {
      errs.total_hutang = `Total utang tidak boleh kurang dari yang sudah dibayar (${formatRupiah(
        editingDebt.total_dibayar
      )}).`;
    }

    setDebtFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const activeToken = token || sessionStorage.getItem("token");
    setSavingDebt(true);
    try {
      const payload = {
        nama_pelanggan: namaTrim,
        telepon_pelanggan: debtForm.telepon_pelanggan.trim() || null,
        alamat_pelanggan: debtForm.alamat_pelanggan.trim() || null,
        total_hutang: totalNum,
        jatuh_tempo: debtForm.jatuh_tempo || null,
        keterangan: debtForm.keterangan.trim() || null,
      };

      const res = editingDebt
        ? await debtService.updateDebt(editingDebt.id, payload, activeToken)
        : await debtService.createDebt(payload, activeToken);

      setDebtModalOpen(false);
      onShowToast?.(
        res.message ||
          (editingDebt
            ? "Data utang berhasil diperbarui."
            : "Catatan utang pelanggan berhasil ditambahkan."),
        "success"
      );
      await fetchHutang();
      if (detailDebt && editingDebt && detailDebt.id === editingDebt.id && res.data) {
        setDetailDebt(res.data);
      }
    } catch (err) {
      const msg = err.message || "Gagal menyimpan data utang.";
      setDebtModalError(msg);
      onShowToast?.(msg, "error");
    } finally {
      setSavingDebt(false);
    }
  }

  async function handleSubmitPayment(e) {
    e.preventDefault();
    if (!payTarget) return;
    setPayFormError("");

    const nom = Number(payForm.nominal_bayar);
    const sisa = Number(payTarget.sisa_hutang || 0);

    if (payForm.nominal_bayar === "" || !Number.isFinite(nom) || nom <= 0) {
      setPayFormError("Nominal pembayaran harus lebih besar dari nol.");
      return;
    }
    if (nom > sisa) {
      setPayFormError(
        `Nominal pembayaran tidak boleh melebihi sisa utang (${formatRupiah(
          sisa
        )}).`
      );
      return;
    }

    const activeToken = token || sessionStorage.getItem("token");
    setSavingPay(true);
    try {
      const res = await debtService.recordPayment(
        payTarget.id,
        {
          nominal_bayar: nom,
          metode_pembayaran: payForm.metode_pembayaran,
          keterangan: payForm.keterangan.trim() || null,
        },
        activeToken
      );

      setPayTarget(null);
      onShowToast?.(
        res.message || "Pembayaran cicilan berhasil dicatat.",
        "success"
      );
      await fetchHutang();
      if (detailDebt && detailDebt.id === payTarget.id && res.data) {
        setDetailDebt(res.data);
      }
    } catch (err) {
      const msg = err.message || "Gagal mencatat pembayaran utang.";
      setPayFormError(msg);
      onShowToast?.(msg, "error");
    } finally {
      setSavingPay(false);
    }
  }

  async function handleSubmitCancel(e) {
    e.preventDefault();
    if (!isAdmin || !cancelTarget) return;

    const alasan = cancelReason.trim();
    if (alasan.length < 5) {
      setCancelError(
        "Alasan pembatalan wajib diisi secara jelas (minimal 5 karakter)."
      );
      return;
    }

    const activeToken = token || sessionStorage.getItem("token");
    setSavingCancel(true);
    try {
      const res = await debtService.cancelDebt(
        cancelTarget.id,
        alasan,
        activeToken
      );
      setCancelTarget(null);
      setCancelReason("");
      setCancelError("");
      onShowToast?.(res.message || "Data utang berhasil dibatalkan.", "success");
      await fetchHutang();
      if (detailDebt && detailDebt.id === cancelTarget.id && res.data) {
        setDetailDebt(res.data);
      }
    } catch (err) {
      const msg = err.message || "Gagal membatalkan data utang.";
      setCancelError(msg);
      onShowToast?.(msg, "error");
    } finally {
      setSavingCancel(false);
    }
  }

  const hasActiveFilter =
    Boolean(search.trim()) ||
    filterStatus !== "ALL" ||
    Boolean(filterTanggal);

  return (
    <div>
      <PageHeader
        eyebrow={isAdmin ? "MANAJEMEN PIUTANG PELANGGAN" : "BUKU HUTANG KASIR"}
        title="Buku Hutang Pelanggan"
        subtitle={
          isAdmin
            ? "Pantau seluruh piutang pelanggan, catat utang dan cicilan, serta kelola perubahan atau pembatalan beralasan."
            : "Catat utang pelanggan warung, terima pembayaran cicilan, dan pantau riwayat pelunasan piutang."
        }
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={fetchHutang}
            >
              Muat Ulang
            </SecondaryButton>
            <PrimaryButton icon={Plus} onClick={handleOpenCreate}>
              Tambah Utang Pelanggan
            </PrimaryButton>
          </>
        }
      />

      {error && (
        <div className="notice-box error">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {/* 4 Kartu Ringkasan Piutang */}
      <div className="stats-grid">
        <StatisticCard
          title="Total Piutang Aktif"
          value={formatRupiah(ringkasan.total_piutang_aktif ?? 0)}
          note={`${ringkasan.jumlah_hutang_aktif ?? 0} catatan belum lunas`}
          icon={Clock}
          variant="orange"
        />
        <StatisticCard
          title="Total Sudah Dibayar"
          value={formatRupiah(ringkasan.total_sudah_dibayar ?? 0)}
          note="Akumulasi cicilan & pelunasan"
          icon={Wallet}
          variant="green"
        />
        <StatisticCard
          title="Total Utang Tercatat"
          value={formatRupiah(ringkasan.total_hutang_tercatat ?? 0)}
          note="Di luar catatan yang dibatalkan"
          icon={BookOpen}
          variant="blue"
        />
        <StatisticCard
          title="Utang Lunas"
          value={`${ringkasan.jumlah_hutang_lunas ?? 0} catatan`}
          note={`${ringkasan.jumlah_hutang_dibatalkan ?? 0} catatan dibatalkan`}
          icon={CheckCircle2}
          variant="green"
        />
      </div>

      {/* Tabel Daftar Buku Hutang */}
      <div className="table-card">
        <div className="table-toolbar">
          <div className="table-filters" style={{ flex: 1 }}>
            <SearchInput
              value={search}
              onChange={(val) => {
                setSearch(val);
                setCurrentPage(1);
              }}
              placeholder="Cari kode utang, nama pelanggan, telepon, atau catatan..."
            />

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 165 }}
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Status Utang"
            >
              <option value="ALL">Semua Status</option>
              <option value="belum_lunas">Belum Lunas</option>
              <option value="sebagian">Dibayar Sebagian</option>
              <option value="lunas">Lunas</option>
              <option value="dibatalkan">Dibatalkan</option>
            </select>

            <input
              type="date"
              className="form-input-field"
              style={{ width: "auto", height: 40 }}
              value={filterTanggal}
              onChange={(e) => {
                setFilterTanggal(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Tanggal Utang"
            />

            {hasActiveFilter && (
              <SecondaryButton
                style={{ height: 40, padding: "0 12px", fontSize: "12.5px" }}
                onClick={() => {
                  setSearch("");
                  setFilterStatus("ALL");
                  setFilterTanggal("");
                  setCurrentPage(1);
                }}
              >
                Reset
              </SecondaryButton>
            )}
          </div>

          <span className="table-count-text">
            Menampilkan {filteredHutang.length} dari {hutangList.length} catatan
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kode &amp; Tanggal</th>
                <th>Pelanggan</th>
                <th style={{ textAlign: "right" }}>Total Utang</th>
                <th style={{ textAlign: "right" }}>Sudah Dibayar</th>
                <th style={{ textAlign: "right" }}>Sisa Utang</th>
                <th>Status</th>
                <th>Dicatat Oleh</th>
                <th style={{ textAlign: "right" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="8" className="table-empty-state">
                    Memuat data Buku Hutang dari database MySQL...
                  </td>
                </tr>
              ) : paginatedHutang.length === 0 ? (
                <tr>
                  <td colSpan="8" className="table-empty-state">
                    <h3>
                      {hasActiveFilter
                        ? "Data Utang Tidak Ditemukan"
                        : "Belum Ada Catatan Utang Pelanggan"}
                    </h3>
                    <p>
                      {hasActiveFilter
                        ? "Tidak ada catatan utang yang cocok dengan pencarian atau filter yang dipilih."
                        : 'Klik tombol "Tambah Utang Pelanggan" untuk mulai mencatat piutang warung.'}
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedHutang.map((item) => {
                  const st = getDebtStatusInfo(item.status);
                  const canPay =
                    item.status === "belum_lunas" || item.status === "sebagian";
                  const canAdminEdit = isAdmin && item.status !== "dibatalkan";
                  const canAdminCancel = isAdmin && canPay;

                  return (
                    <tr key={item.id}>
                      <td>
                        <span className="product-code-badge">
                          {item.kode_hutang}
                        </span>
                        <div
                          style={{
                            fontSize: "11.5px",
                            color: "var(--text-muted)",
                            marginTop: "3px",
                          }}
                        >
                          {item.tanggal_hutang_wib ||
                            formatDateTimeId(
                              item.tanggal_waktu || item.tanggal_hutang
                            )}
                        </div>
                      </td>
                      <td>
                        <div className="product-name-cell">
                          {item.nama_pelanggan}
                        </div>
                        <span
                          style={{
                            fontSize: "11.5px",
                            color: "var(--text-muted)",
                          }}
                        >
                          {item.telepon_pelanggan || "Tanpa telepon"}
                          {item.jatuh_tempo
                            ? ` • Tempo: ${formatDateOnlyId(item.jatuh_tempo)}`
                            : ""}
                        </span>
                      </td>
                      <td style={{ textAlign: "right", fontWeight: 600 }}>
                        {formatRupiah(item.total_hutang)}
                      </td>
                      <td
                        style={{
                          textAlign: "right",
                          color: "var(--primary-dark)",
                          fontWeight: 600,
                        }}
                      >
                        {formatRupiah(item.total_dibayar)}
                      </td>
                      <td
                        style={{
                          textAlign: "right",
                          fontWeight: 800,
                          color:
                            item.sisa_hutang > 0
                              ? "var(--danger)"
                              : "var(--text-muted)",
                        }}
                      >
                        {formatRupiah(item.sisa_hutang)}
                      </td>
                      <td>
                        <StatusBadge variant={st.variant}>
                          {st.label}
                        </StatusBadge>
                      </td>
                      <td style={{ fontSize: "12.5px" }}>
                        <div style={{ fontWeight: 600 }}>
                          {item.nama_pencatat}
                        </div>
                        {item.role_pencatat && (
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--text-muted)",
                              textTransform: "capitalize",
                            }}
                          >
                            {item.role_pencatat}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div
                          className="table-actions"
                          style={{ justifyContent: "flex-end" }}
                        >
                          <button
                            type="button"
                            className="action-edit-btn"
                            onClick={() => handleOpenDetail(item)}
                            title="Lihat detail & riwayat pembayaran"
                          >
                            <Eye size={13} />
                            <span>Detail</span>
                          </button>

                          {canPay && (
                            <button
                              type="button"
                              className="action-edit-btn"
                              style={{
                                background: "var(--primary-light)",
                                color: "var(--primary-dark)",
                                borderColor: "var(--primary-border)",
                              }}
                              onClick={() => handleOpenPayModal(item)}
                              title="Catat pembayaran atau cicilan"
                            >
                              <Banknote size={13} />
                              <span>Bayar</span>
                            </button>
                          )}

                          {canAdminEdit && (
                            <button
                              type="button"
                              className="action-edit-btn"
                              onClick={() => handleOpenEdit(item)}
                              title="Edit data utang (Admin)"
                            >
                              <Pencil size={13} />
                              <span>Edit</span>
                            </button>
                          )}

                          {canAdminCancel && (
                            <button
                              type="button"
                              className="action-delete-btn"
                              onClick={() => {
                                setCancelTarget(item);
                                setCancelReason("");
                                setCancelError("");
                              }}
                              title="Batalkan utang dengan alasan (Admin)"
                            >
                              <Ban size={13} />
                              <span>Batal</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          totalItems={filteredHutang.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
        />
      </div>

      {/* MODAL 1: TAMBAH / EDIT UTANG */}
      <Modal
        isOpen={debtModalOpen}
        title={
          editingDebt ? "Edit Data Utang Pelanggan" : "Tambah Utang Pelanggan"
        }
        subtitle={
          editingDebt
            ? "Perubahan data utang hanya tersedia untuk Administrator. Status utang dihitung otomatis oleh sistem."
            : "Catat data utang pelanggan baru. Identitas pencatat diambil otomatis dari akun login Anda."
        }
        onClose={() => !savingDebt && setDebtModalOpen(false)}
        maxWidth="540px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setDebtModalOpen(false)}
              disabled={savingDebt}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-modal-hutang"
              loading={savingDebt}
            >
              {editingDebt ? "Simpan Perubahan" : "Simpan Utang"}
            </PrimaryButton>
          </>
        }
      >
        <form id="form-modal-hutang" onSubmit={handleSubmitDebt} noValidate>
          {debtModalError && (
            <div className="notice-box error">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{debtModalError}</span>
            </div>
          )}

          <div className="form-row-two">
            <div className="form-group-item">
              <label htmlFor="hutang-nama">
                Nama Pelanggan <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="hutang-nama"
                type="text"
                maxLength={120}
                className={`form-input-field ${
                  debtFormErrors.nama_pelanggan ? "error" : ""
                }`}
                placeholder="Contoh: Ibu Siti / Pak Budi"
                value={debtForm.nama_pelanggan}
                onChange={(e) => {
                  setDebtForm((prev) => ({
                    ...prev,
                    nama_pelanggan: e.target.value,
                  }));
                  if (debtFormErrors.nama_pelanggan) {
                    setDebtFormErrors((prev) => ({
                      ...prev,
                      nama_pelanggan: null,
                    }));
                  }
                }}
                required
              />
              {debtFormErrors.nama_pelanggan && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{debtFormErrors.nama_pelanggan}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="hutang-telepon">Nomor Telepon (Opsional)</label>
              <input
                id="hutang-telepon"
                type="text"
                maxLength={30}
                className="form-input-field"
                placeholder="Contoh: 0812-3456-7890"
                value={debtForm.telepon_pelanggan}
                onChange={(e) =>
                  setDebtForm((prev) => ({
                    ...prev,
                    telepon_pelanggan: e.target.value,
                  }))
                }
              />
            </div>
          </div>

          <div className="form-row-two">
            <div className="form-group-item">
              <label htmlFor="hutang-total">
                Total Utang (Rp){" "}
                <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="hutang-total"
                type="number"
                min="1"
                step="any"
                className={`form-input-field ${
                  debtFormErrors.total_hutang ? "error" : ""
                }`}
                placeholder="Contoh: 50000"
                value={debtForm.total_hutang}
                onChange={(e) => {
                  setDebtForm((prev) => ({
                    ...prev,
                    total_hutang: e.target.value,
                  }));
                  if (debtFormErrors.total_hutang) {
                    setDebtFormErrors((prev) => ({
                      ...prev,
                      total_hutang: null,
                    }));
                  }
                }}
                required
              />
              {debtFormErrors.total_hutang ? (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{debtFormErrors.total_hutang}</span>
                </p>
              ) : (
                debtForm.total_hutang &&
                Number(debtForm.total_hutang) > 0 && (
                  <p
                    style={{
                      fontSize: "11.5px",
                      color: "var(--primary-dark)",
                      marginTop: "4px",
                      fontWeight: 600,
                    }}
                  >
                    Nominal: {formatRupiah(Number(debtForm.total_hutang))}
                  </p>
                )
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="hutang-tempo">
                Tanggal Jatuh Tempo (Opsional)
              </label>
              <input
                id="hutang-tempo"
                type="date"
                className="form-input-field"
                value={debtForm.jatuh_tempo}
                onChange={(e) =>
                  setDebtForm((prev) => ({
                    ...prev,
                    jatuh_tempo: e.target.value,
                  }))
                }
              />
            </div>
          </div>

          <div className="form-group-item">
            <label htmlFor="hutang-alamat">Alamat Pelanggan (Opsional)</label>
            <input
              id="hutang-alamat"
              type="text"
              maxLength={255}
              className="form-input-field"
              placeholder="Contoh: RT 02 / RW 05 depan masjid"
              value={debtForm.alamat_pelanggan}
              onChange={(e) =>
                setDebtForm((prev) => ({
                  ...prev,
                  alamat_pelanggan: e.target.value,
                }))
              }
            />
          </div>

          <div className="form-group-item" style={{ marginBottom: 0 }}>
            <label htmlFor="hutang-keterangan">
              Keterangan Barang / Catatan (Opsional)
            </label>
            <textarea
              id="hutang-keterangan"
              rows={3}
              maxLength={500}
              className="form-textarea-field"
              placeholder="Contoh: Beras 5 kg, Minyak 1L, Gula 1 kg"
              value={debtForm.keterangan}
              onChange={(e) =>
                setDebtForm((prev) => ({ ...prev, keterangan: e.target.value }))
              }
            />
          </div>
        </form>
      </Modal>

      {/* MODAL 2: CATAT PEMBAYARAN / CICILAN */}
      <Modal
        isOpen={Boolean(payTarget)}
        title={`Catat Pembayaran: ${payTarget?.nama_pelanggan || ""}`}
        subtitle={`Kode ${payTarget?.kode_hutang || ""} • Sisa utang saat ini: ${formatRupiah(
          payTarget?.sisa_hutang || 0
        )}`}
        onClose={() => !savingPay && setPayTarget(null)}
        maxWidth="470px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setPayTarget(null)}
              disabled={savingPay}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-modal-bayar-hutang"
              loading={savingPay}
            >
              Simpan Pembayaran
            </PrimaryButton>
          </>
        }
      >
        {payTarget && (
          <form
            id="form-modal-bayar-hutang"
            onSubmit={handleSubmitPayment}
            noValidate
          >
            {payFormError && (
              <div className="notice-box error">
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{payFormError}</span>
              </div>
            )}

            <div
              style={{
                padding: "12px 14px",
                background: "var(--surface-subtle)",
                border: "1px solid var(--border-color)",
                borderRadius: "10px",
                marginBottom: "16px",
                fontSize: "12.5px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>Total Utang:</span>
                <strong>{formatRupiah(payTarget.total_hutang)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>Sudah Dibayar:</span>
                <strong style={{ color: "var(--primary-dark)" }}>
                  {formatRupiah(payTarget.total_dibayar)}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800 }}>
                <span>Sisa Utang:</span>
                <span style={{ color: "var(--danger)" }}>
                  {formatRupiah(payTarget.sisa_hutang)}
                </span>
              </div>
            </div>

            <div className="form-group-item">
              <label htmlFor="pay-nominal">
                Nominal Pembayaran / Cicilan (Rp){" "}
                <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="pay-nominal"
                type="number"
                min="1"
                max={payTarget.sisa_hutang}
                step="any"
                className="form-input-field"
                placeholder="Masukkan nominal bayar"
                value={payForm.nominal_bayar}
                onChange={(e) => {
                  setPayForm((prev) => ({
                    ...prev,
                    nominal_bayar: e.target.value,
                  }));
                  if (payFormError) setPayFormError("");
                }}
                required
              />
              <div className="quick-cash-chips">
                <button
                  type="button"
                  className="quick-cash-chip"
                  onClick={() =>
                    setPayForm((prev) => ({
                      ...prev,
                      nominal_bayar: String(payTarget.sisa_hutang),
                    }))
                  }
                >
                  Bayar Lunas ({formatRupiah(payTarget.sisa_hutang)})
                </button>
              </div>
            </div>

            <div className="form-group-item">
              <label htmlFor="pay-metode">Metode Pembayaran</label>
              <select
                id="pay-metode"
                className="form-select-field"
                value={payForm.metode_pembayaran}
                onChange={(e) =>
                  setPayForm((prev) => ({
                    ...prev,
                    metode_pembayaran: e.target.value,
                  }))
                }
              >
                <option value="tunai">Tunai</option>
                <option value="qris">QRIS Mitra</option>
                <option value="transfer">Transfer Bank</option>
              </select>
            </div>

            <div className="form-group-item" style={{ marginBottom: 0 }}>
              <label htmlFor="pay-ket">Keterangan (Opsional)</label>
              <input
                id="pay-ket"
                type="text"
                maxLength={300}
                className="form-input-field"
                placeholder="Contoh: Cicilan ke-1 / Pelunasan"
                value={payForm.keterangan}
                onChange={(e) =>
                  setPayForm((prev) => ({
                    ...prev,
                    keterangan: e.target.value,
                  }))
                }
              />
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL 3: DETAIL UTANG & RIWAYAT PEMBAYARAN */}
      <Modal
        isOpen={Boolean(detailDebt)}
        title={`Detail Utang ${detailDebt?.kode_hutang || ""}`}
        subtitle="Rincian piutang pelanggan beserta jejak pencatat dan seluruh riwayat pembayaran cicilan secara kronologis."
        onClose={() => setDetailDebt(null)}
        maxWidth="740px"
        footer={
          <>
            {detailDebt &&
              (detailDebt.status === "belum_lunas" ||
                detailDebt.status === "sebagian") && (
                <PrimaryButton
                  icon={Banknote}
                  onClick={() => handleOpenPayModal(detailDebt)}
                >
                  Catat Pembayaran
                </PrimaryButton>
              )}
            <SecondaryButton onClick={() => setDetailDebt(null)}>
              Tutup
            </SecondaryButton>
          </>
        }
      >
        {detailDebt && (
          <div>
            <div
              className="detail-info-grid"
              style={{
                padding: "14px",
                background: "var(--surface-subtle)",
                border: "1px solid var(--border-color)",
                borderRadius: "10px",
                fontSize: "12.5px",
                marginBottom: "16px",
              }}
            >
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Nama Pelanggan
                </span>
                <strong>{detailDebt.nama_pelanggan}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Status Utang
                </span>
                <StatusBadge
                  variant={getDebtStatusInfo(detailDebt.status).variant}
                >
                  {getDebtStatusInfo(detailDebt.status).label}
                </StatusBadge>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Telepon / Alamat
                </span>
                <strong>
                  {detailDebt.telepon_pelanggan || "-"}
                  {detailDebt.alamat_pelanggan
                    ? ` • ${detailDebt.alamat_pelanggan}`
                    : ""}
                </strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Dicatat Oleh
                </span>
                <strong style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                  <UserCheck size={13} />
                  {detailDebt.nama_pencatat} ({detailDebt.role_pencatat || "-"})
                </strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Tanggal &amp; Jam Mulai Berutang
                </span>
                <strong>
                  {detailDebt.tanggal_hutang_wib ||
                    formatDateTimeWib(
                      detailDebt.tanggal_waktu || detailDebt.tanggal_hutang
                    )}
                </strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Total Utang / Sudah Dibayar
                </span>
                <strong>
                  {formatRupiah(detailDebt.total_hutang)} /{" "}
                  <span style={{ color: "var(--primary-dark)" }}>
                    {formatRupiah(detailDebt.total_dibayar)}
                  </span>
                </strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Sisa Utang
                </span>
                <strong style={{ color: "var(--danger)", fontSize: "14px" }}>
                  {formatRupiah(detailDebt.sisa_hutang)}
                </strong>
              </div>
              {detailDebt.kode_transaksi && (
                <div>
                  <span style={{ color: "var(--text-muted)", display: "block" }}>
                    Terhubung ke Transaksi POS
                  </span>
                  <span className="product-code-badge">
                    {detailDebt.kode_transaksi}
                  </span>
                </div>
              )}
              {detailDebt.keterangan && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <span style={{ color: "var(--text-muted)", display: "block" }}>
                    Keterangan
                  </span>
                  <span>{detailDebt.keterangan}</span>
                </div>
              )}
            </div>

            {detailDebt.status === "dibatalkan" && (
              <div className="notice-box error" style={{ marginBottom: "16px" }}>
                <Ban size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Utang Dibatalkan</strong>
                  <div style={{ fontSize: "12px", marginTop: 2 }}>
                    Alasan: {detailDebt.alasan_batal || "-"}
                    {detailDebt.nama_pembatal
                      ? ` • Oleh: ${detailDebt.nama_pembatal}`
                      : ""}
                  </div>
                </div>
              </div>
            )}

            {detailDebt.detail_barang && detailDebt.detail_barang.length > 0 && (
              <div style={{ marginBottom: "16px" }}>
                <h3
                  style={{
                    fontSize: "13.5px",
                    fontWeight: 800,
                    marginBottom: "8px",
                  }}
                >
                  Daftar Barang Transaksi ({detailDebt.detail_barang.length} jenis)
                </h3>
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Kode</th>
                        <th>Nama Barang</th>
                        <th>Harga</th>
                        <th>Qty</th>
                        <th style={{ textAlign: "right" }}>Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detailDebt.detail_barang.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <span className="product-code-badge">
                              {item.kode_barang}
                            </span>
                          </td>
                          <td className="product-name-cell">
                            {item.nama_barang}
                          </td>
                          <td>{formatRupiah(item.harga_satuan)}</td>
                          <td>{item.jumlah} unit</td>
                          <td
                            className="price-selling"
                            style={{ textAlign: "right" }}
                          >
                            {formatRupiah(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <h3 style={{ fontSize: "13.5px", fontWeight: 800, marginBottom: "10px" }}>
              Riwayat Pembayaran &amp; Cicilan Kronologis (
              {detailDebt.riwayat_pembayaran?.length || 0})
            </h3>

            {loadingDetail ? (
              <div className="table-empty-state" style={{ padding: "24px" }}>
                Memuat riwayat pembayaran...
              </div>
            ) : detailDebt.riwayat_pembayaran &&
              detailDebt.riwayat_pembayaran.length > 0 ? (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: "44px" }}>No</th>
                      <th>Tanggal &amp; Jam Pembayaran (WIB)</th>
                      <th>Metode</th>
                      <th>Diterima Oleh</th>
                      <th>Keterangan</th>
                      <th style={{ textAlign: "right" }}>Nominal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailDebt.riwayat_pembayaran.map((pay, idx) => (
                      <tr key={pay.id}>
                        <td style={{ fontSize: "12px", fontWeight: 700 }}>
                          {idx + 1}
                        </td>
                        <td
                          style={{
                            fontSize: "12px",
                            whiteSpace: "nowrap",
                            fontWeight: 600,
                          }}
                        >
                          {pay.tanggal_pembayaran_wib ||
                            formatDateTimeWib(
                              pay.tanggal_pembayaran ||
                                pay.tanggal_waktu ||
                                pay.tanggal_bayar
                            )}
                        </td>
                        <td>
                          <span
                            className="category-pill"
                            style={{ textTransform: "uppercase" }}
                          >
                            {pay.metode_pembayaran}
                          </span>
                        </td>
                        <td style={{ fontSize: "12px" }}>
                          <strong>{pay.nama_pencatat}</strong> (
                          {pay.role_pencatat || "-"})
                        </td>
                        <td style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                          {pay.keterangan || "-"}
                        </td>
                        <td
                          className="price-selling"
                          style={{ textAlign: "right", whiteSpace: "nowrap" }}
                        >
                          {formatRupiah(pay.nominal_bayar)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="notice-box info" style={{ marginBottom: 0 }}>
                <span>Belum ada riwayat pembayaran cicilan untuk utang ini.</span>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL 4: BATALKAN UTANG DENGAN ALASAN WAJIB (KHUSUS ADMIN) */}
      {isAdmin && (
        <Modal
          isOpen={Boolean(cancelTarget)}
          title="Batalkan Catatan Utang?"
          subtitle={`Konfirmasi pembatalan utang ${
            cancelTarget?.kode_hutang || ""
          } atas nama ${cancelTarget?.nama_pelanggan || ""}.`}
          onClose={() => !savingCancel && setCancelTarget(null)}
          maxWidth="460px"
          footer={
            <>
              <SecondaryButton
                onClick={() => setCancelTarget(null)}
                disabled={savingCancel}
              >
                Kembali
              </SecondaryButton>
              <button
                type="submit"
                form="form-cancel-hutang"
                className="danger-btn"
                disabled={savingCancel}
              >
                {savingCancel && <span className="spinner-ring" />}
                <span>Ya, Batalkan Utang</span>
              </button>
            </>
          }
        >
          <form id="form-cancel-hutang" onSubmit={handleSubmitCancel} noValidate>
            <div className="notice-box warning" style={{ marginBottom: "14px" }}>
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Data utang tidak dihapus dari database demi jejak audit, tetapi
                statusnya akan berubah menjadi <strong>Dibatalkan</strong> dan
                sisa piutang menjadi Rp 0.
              </span>
            </div>

            <div className="form-group-item" style={{ marginBottom: 0 }}>
              <label htmlFor="cancel-reason">
                Alasan Pembatalan{" "}
                <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <textarea
                id="cancel-reason"
                rows={3}
                maxLength={300}
                className={`form-textarea-field ${cancelError ? "error" : ""}`}
                placeholder="Tuliskan alasan pembatalan secara jelas (minimal 5 karakter)..."
                value={cancelReason}
                onChange={(e) => {
                  setCancelReason(e.target.value);
                  if (cancelError) setCancelError("");
                }}
                required
              />
              {cancelError && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{cancelError}</span>
                </p>
              )}
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

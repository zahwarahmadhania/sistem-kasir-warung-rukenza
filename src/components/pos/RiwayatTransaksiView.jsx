import { useCallback, useEffect, useState } from "react";
import {
  ReceiptText,
  CheckCircle2,
  Wallet,
  RefreshCw,
  Eye,
  Plus,
  AlertCircle,
  Printer,
  Banknote,
  QrCode,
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
import { transactionService } from "../../services/transactionService";
import { debtService } from "../../services/debtService";

function getStatusInfo(status) {
  const s = String(status || "").toLowerCase();
  if (s === "berhasil") return { label: "Berhasil", variant: "success" };
  if (s === "dibayar_sebagian")
    return { label: "Dibayar Sebagian", variant: "warning" };
  if (s === "gagal") return { label: "Gagal", variant: "danger" };
  if (s === "dibatalkan") return { label: "Dibatalkan", variant: "neutral" };
  return { label: "Pending", variant: "warning" };
}

function getMetodeLabel(metode) {
  const m = String(metode || "").toLowerCase();
  if (m === "qris") return "QRIS MITRA";
  if (m === "hutang") return "HUTANG";
  if (m === "transfer") return "TRANSFER";
  return "TUNAI";
}

export default function RiwayatTransaksiView({
  currentUser,
  token,
  onStartNewTransaction,
}) {
  const isAdmin = currentUser?.role === "admin";

  const [transaksiList, setTransaksiList] = useState([]);
  const [ringkasan, setRingkasan] = useState({
    total_transaksi: 0,
    transaksi_berhasil: 0,
    transaksi_pending: 0,
    transaksi_dibayar_sebagian: 0,
    total_nominal_berhasil: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusNotice, setStatusNotice] = useState("");

  // Filter & Search
  const [search, setSearch] = useState("");
  const [filterTanggal, setFilterTanggal] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [filterMetode, setFilterMetode] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 8;

  // Modal Detail Transaksi
  const [selectedTrx, setSelectedTrx] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Modal Konfirmasi Pembayaran QRIS Mitra / Transfer Manual
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [confirmNote, setConfirmNote] = useState("");
  const [confirming, setConfirming] = useState(false);

  // Modal Bayar Cicilan Hutang (Terintegrasi dengan Buku Hutang)
  const [payDebtTarget, setPayDebtTarget] = useState(null);
  const [payDebtForm, setPayDebtForm] = useState({
    nominal_bayar: "",
    metode_pembayaran: "tunai",
    keterangan: "",
  });
  const [payDebtError, setPayDebtError] = useState("");
  const [savingPayDebt, setSavingPayDebt] = useState(false);

  const fetchRiwayat = useCallback(async () => {
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setLoading(true);
    setError("");
    try {
      const res = await transactionService.getTransactions({}, activeToken);
      setTransaksiList(res.data || []);
      if (res.ringkasan) {
        setRingkasan(res.ringkasan);
      }
    } catch (err) {
      setError(err.message || "Gagal memuat data riwayat transaksi.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    async function initLoad() {
      const activeToken = token || sessionStorage.getItem("token");
      if (!activeToken) {
        if (active) setLoading(false);
        return;
      }
      try {
        const res = await transactionService.getTransactions({}, activeToken);
        if (!active) return;
        setTransaksiList(res.data || []);
        if (res.ringkasan) {
          setRingkasan(res.ringkasan);
        }
        setError("");
      } catch (err) {
        if (!active) return;
        setError(err.message || "Gagal memuat data riwayat transaksi.");
      } finally {
        if (active) setLoading(false);
      }
    }
    initLoad();
    return () => {
      active = false;
    };
  }, [token]);

  async function handleOpenDetail(trx) {
    setSelectedTrx(trx);
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setLoadingDetail(true);
    try {
      const res = await transactionService.getTransactionById(
        trx.id,
        activeToken
      );
      if (res?.data) {
        setSelectedTrx(res.data);
      }
    } catch {
      // Gunakan data ringkas jika gagal muat detail lanjutan
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleSubmitConfirmPayment(e) {
    e.preventDefault();
    if (!confirmTarget) return;
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setConfirming(true);
    setError("");
    setStatusNotice("");
    try {
      const res = await transactionService.confirmManualPayment(
        confirmTarget.id,
        { catatan_pembayaran: confirmNote.trim() || undefined },
        activeToken
      );
      setStatusNotice(
        res.message || "Pembayaran berhasil dikonfirmasi dan stok diperbarui."
      );
      if (selectedTrx && selectedTrx.id === confirmTarget.id && res.data) {
        setSelectedTrx(res.data);
      }
      setConfirmTarget(null);
      setConfirmNote("");
      await fetchRiwayat();
    } catch (err) {
      setError(err.message || "Gagal mengonfirmasi pembayaran.");
    } finally {
      setConfirming(false);
    }
  }

  function handleOpenPayDebtModal(trx) {
    setPayDebtTarget(trx);
    setPayDebtForm({
      nominal_bayar: String(trx.sisa_hutang || trx.total || ""),
      metode_pembayaran: "tunai",
      keterangan: "",
    });
    setPayDebtError("");
  }

  async function handleSubmitPayDebt(e) {
    e.preventDefault();
    if (!payDebtTarget?.hutang_id) return;
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    const nom = Number(payDebtForm.nominal_bayar);
    if (!Number.isFinite(nom) || nom <= 0) {
      setPayDebtError("Nominal pembayaran harus lebih besar dari nol.");
      return;
    }
    if (nom > Number(payDebtTarget.sisa_hutang || 0)) {
      setPayDebtError(
        `Nominal tidak boleh melebihi sisa hutang (${formatRupiah(
          payDebtTarget.sisa_hutang
        )}).`
      );
      return;
    }

    setSavingPayDebt(true);
    setPayDebtError("");
    setStatusNotice("");
    try {
      const res = await debtService.recordPayment(
        payDebtTarget.hutang_id,
        {
          nominal_bayar: nom,
          metode_pembayaran: payDebtForm.metode_pembayaran,
          keterangan: payDebtForm.keterangan.trim() || undefined,
        },
        activeToken
      );
      setStatusNotice(
        res.message || "Pembayaran hutang berhasil dicatat dan status transaksi diperbarui."
      );
      const updatedTrxId = payDebtTarget.id;
      setPayDebtTarget(null);
      await fetchRiwayat();
      if (selectedTrx && selectedTrx.id === updatedTrxId) {
        const fresh = await transactionService.getTransactionById(
          updatedTrxId,
          activeToken
        );
        if (fresh?.data) setSelectedTrx(fresh.data);
      }
    } catch (err) {
      setPayDebtError(err.message || "Gagal mencatat pembayaran hutang.");
    } finally {
      setSavingPayDebt(false);
    }
  }

  const filteredTransaksi = transaksiList.filter((trx) => {
    const q = search.trim().toLowerCase();
    const matchSearch =
      !q ||
      `${trx.kode_transaksi} ${trx.nama_kasir || ""} ${
        trx.nama_pelanggan || ""
      }`
        .toLowerCase()
        .includes(q);

    const matchStatus =
      filterStatus === "ALL" ||
      String(trx.status_pembayaran || "").toLowerCase() ===
        filterStatus.toLowerCase();

    const matchMetode =
      filterMetode === "ALL" ||
      String(trx.metode_pembayaran || "").toLowerCase() ===
        filterMetode.toLowerCase();

    let matchTanggal = true;
    if (filterTanggal && trx.tanggal_transaksi) {
      const d = new Date(trx.tanggal_transaksi);
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      matchTanggal = `${yyyy}-${mm}-${dd}` === filterTanggal;
    }

    return matchSearch && matchStatus && matchMetode && matchTanggal;
  });

  const totalPages = Math.max(
    1,
    Math.ceil(filteredTransaksi.length / PAGE_SIZE)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTransaksi = filteredTransaksi.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <div>
      <PageHeader
        eyebrow={
          isAdmin
            ? "REKAPITULASI TRANSAKSI WARUNG"
            : "RIWAYAT TRANSAKSI KASIR"
        }
        title={isAdmin ? "Riwayat Transaksi" : "Riwayat Transaksi Saya"}
        subtitle={
          isAdmin
            ? "Pantau seluruh riwayat transaksi penjualan (Tunai, QRIS Mitra, Transfer, dan Hutang terintegrasi) beserta rincian barang."
            : "Daftar seluruh transaksi penjualan yang telah Anda proses di kasir."
        }
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={fetchRiwayat}
            >
              Muat Ulang
            </SecondaryButton>
            {onStartNewTransaction && (
              <PrimaryButton icon={Plus} onClick={onStartNewTransaction}>
                Buat Transaksi Baru
              </PrimaryButton>
            )}
          </>
        }
      />

      {error && (
        <div className="notice-box error">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {statusNotice && (
        <div className="notice-box success">
          <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{statusNotice}</span>
        </div>
      )}

      {/* 3 Kartu Statistik Riwayat Transaksi */}
      <div className="stats-grid cols-3">
        <StatisticCard
          title="Total Transaksi"
          value={ringkasan.total_transaksi ?? transaksiList.length}
          note={
            isAdmin
              ? "Seluruh transaksi tercatat di MySQL"
              : "Transaksi yang Anda proses"
          }
          icon={ReceiptText}
          variant="blue"
        />
        <StatisticCard
          title="Transaksi Berhasil"
          value={ringkasan.transaksi_berhasil ?? 0}
          note={`${ringkasan.transaksi_pending ?? 0} pending • ${
            ringkasan.transaksi_dibayar_sebagian ?? 0
          } dibayar sebagian`}
          icon={CheckCircle2}
          variant="green"
        />
        <StatisticCard
          title="Total Nilai Transaksi Berhasil"
          value={formatRupiah(ringkasan.total_nominal_berhasil ?? 0)}
          note="Akumulasi pembayaran berstatus berhasil (lunas)"
          icon={Wallet}
          variant="green"
        />
      </div>

      {/* Tabel Riwayat Transaksi */}
      <div className="table-card">
        <div className="table-toolbar">
          <div className="table-filters" style={{ flex: 1 }}>
            <SearchInput
              value={search}
              onChange={(val) => {
                setSearch(val);
                setCurrentPage(1);
              }}
              placeholder="Cari kode transaksi, kasir, atau pelanggan..."
            />

            <input
              type="date"
              className="form-input-field"
              style={{ width: "auto", height: 40 }}
              value={filterTanggal}
              onChange={(e) => {
                setFilterTanggal(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Tanggal Transaksi"
            />

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 165 }}
              value={filterStatus}
              onChange={(e) => {
                setFilterStatus(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Status Pembayaran"
            >
              <option value="ALL">Semua Status</option>
              <option value="berhasil">Berhasil</option>
              <option value="dibayar_sebagian">Dibayar Sebagian</option>
              <option value="pending">Pending</option>
              <option value="gagal">Gagal</option>
              <option value="dibatalkan">Dibatalkan</option>
            </select>

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 155 }}
              value={filterMetode}
              onChange={(e) => {
                setFilterMetode(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Metode Pembayaran"
            >
              <option value="ALL">Semua Metode</option>
              <option value="tunai">Tunai</option>
              <option value="qris">QRIS Mitra</option>
              <option value="transfer">Transfer</option>
              <option value="hutang">Hutang</option>
            </select>

            {(search ||
              filterTanggal ||
              filterStatus !== "ALL" ||
              filterMetode !== "ALL") && (
              <SecondaryButton
                style={{ height: 40, padding: "0 12px", fontSize: "12.5px" }}
                onClick={() => {
                  setSearch("");
                  setFilterTanggal("");
                  setFilterStatus("ALL");
                  setFilterMetode("ALL");
                  setCurrentPage(1);
                }}
              >
                Reset
              </SecondaryButton>
            )}
          </div>

          <span className="table-count-text">
            Menampilkan {filteredTransaksi.length} dari {transaksiList.length}{" "}
            transaksi
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kode Transaksi</th>
                <th>Tanggal dan Waktu</th>
                <th>Kasir / Pelanggan</th>
                <th>Total</th>
                <th>Metode Pembayaran</th>
                <th>Status</th>
                <th style={{ textAlign: "right" }}>Detail &amp; Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    Memuat data riwayat transaksi dari MySQL...
                  </td>
                </tr>
              ) : paginatedTransaksi.length === 0 ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    {search ||
                    filterTanggal ||
                    filterStatus !== "ALL" ||
                    filterMetode !== "ALL"
                      ? "Tidak ada transaksi yang cocok dengan filter pencarian."
                      : "Belum ada data transaksi penjualan di database."}
                  </td>
                </tr>
              ) : (
                paginatedTransaksi.map((trx) => {
                  const statusInfo = getStatusInfo(trx.status_pembayaran);
                  const canPayDebt =
                    trx.metode_pembayaran === "hutang" &&
                    trx.hutang_id &&
                    ["pending", "dibayar_sebagian"].includes(
                      trx.status_pembayaran
                    );

                  return (
                    <tr key={trx.id}>
                      <td>
                        <span className="product-code-badge">
                          {trx.kode_transaksi}
                        </span>
                      </td>
                      <td
                        style={{
                          fontSize: "12.5px",
                          color: "var(--text-muted)",
                        }}
                      >
                        {trx.tanggal_transaksi_wib ||
                          (trx.tanggal_transaksi
                            ? new Date(trx.tanggal_transaksi).toLocaleString(
                                "id-ID"
                              )
                            : "-")}
                      </td>
                      <td>
                        <div className="product-name-cell">
                          {trx.nama_kasir || "Kasir"}
                        </div>
                        {trx.nama_pelanggan && (
                          <div
                            style={{
                              fontSize: "11.5px",
                              color: "var(--text-muted)",
                            }}
                          >
                            Pelanggan: <strong>{trx.nama_pelanggan}</strong>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="price-selling">
                          {formatRupiah(trx.total)}
                        </div>
                        {trx.metode_pembayaran === "hutang" &&
                          Number(trx.sisa_hutang || 0) > 0 && (
                            <div
                              style={{
                                fontSize: "11px",
                                color: "var(--danger)",
                                fontWeight: 600,
                              }}
                            >
                              Sisa: {formatRupiah(trx.sisa_hutang)}
                            </div>
                          )}
                      </td>
                      <td>
                        <span className="category-pill">
                          {getMetodeLabel(trx.metode_pembayaran)}
                        </span>
                      </td>
                      <td>
                        <StatusBadge variant={statusInfo.variant}>
                          {statusInfo.label}
                        </StatusBadge>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div
                          className="table-actions"
                          style={{ justifyContent: "flex-end" }}
                        >
                          {trx.bisa_dikonfirmasi_manual && (
                            <button
                              type="button"
                              className="action-edit-btn"
                              onClick={() => {
                                setConfirmTarget(trx);
                                setConfirmNote(trx.catatan_pembayaran || "");
                              }}
                              title="Konfirmasi pembayaran QRIS Mitra / Transfer telah diterima"
                            >
                              <CheckCircle2 size={13} />
                              <span>Konfirmasi Bayar</span>
                            </button>
                          )}
                          {canPayDebt && (
                            <button
                              type="button"
                              className="action-edit-btn"
                              onClick={() => handleOpenPayDebtModal(trx)}
                              title="Catat pembayaran cicilan / pelunasan hutang"
                            >
                              <Banknote size={13} />
                              <span>Bayar Cicilan</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="action-edit-btn"
                            onClick={() => handleOpenDetail(trx)}
                          >
                            <Eye size={13} />
                            <span>
                              Detail ({trx.detail_barang?.length || 0} item)
                            </span>
                          </button>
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
          totalItems={filteredTransaksi.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
        />
      </div>

      {/* Modal Konfirmasi Pembayaran QRIS Mitra / Transfer Manual */}
      <Modal
        isOpen={Boolean(confirmTarget)}
        title={`Konfirmasi Pembayaran ${confirmTarget?.kode_transaksi || ""}`}
        subtitle="Pastikan bukti pembayaran dari pelanggan telah diterima sebelum mengonfirmasi."
        onClose={() => !confirming && setConfirmTarget(null)}
        maxWidth="460px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setConfirmTarget(null)}
              disabled={confirming}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-konfirmasi-pembayaran"
              icon={CheckCircle2}
              loading={confirming}
            >
              Ya, Konfirmasi Lunas
            </PrimaryButton>
          </>
        }
      >
        {confirmTarget && (
          <form
            id="form-konfirmasi-pembayaran"
            onSubmit={handleSubmitConfirmPayment}
          >
            {confirmTarget.metode_pembayaran === "qris" && (
              <div
                style={{
                  textAlign: "center",
                  padding: "10px",
                  borderRadius: "10px",
                  background: "var(--bg-main)",
                  border: "1px solid var(--border-color)",
                  marginBottom: "14px",
                }}
              >
                <img
                  src="/qris-mitra.svg"
                  alt="QRIS Mitra Warung Rukenza"
                  style={{
                    width: "160px",
                    height: "auto",
                    borderRadius: "8px",
                    margin: "0 auto",
                    display: "block",
                  }}
                />
              </div>
            )}

            <div
              className="notice-box info"
              style={{ marginBottom: "14px", fontSize: "12.5px" }}
            >
              <QrCode size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Total tagihan{" "}
                <strong>{formatRupiah(confirmTarget.total)}</strong> via{" "}
                <strong>{getMetodeLabel(confirmTarget.metode_pembayaran)}</strong>
                . Setelah dikonfirmasi, status berubah menjadi{" "}
                <strong>Berhasil</strong> dan stok barang dikurangi satu kali.
              </span>
            </div>

            <div className="form-group-item" style={{ marginBottom: 0 }}>
              <label htmlFor="confirm-note">
                Catatan / Referensi Pembayaran (Opsional)
              </label>
              <input
                id="confirm-note"
                type="text"
                maxLength={255}
                className="form-input-field"
                placeholder="Contoh: DANA a.n. Pelanggan, bukti dicek kasir"
                value={confirmNote}
                onChange={(e) => setConfirmNote(e.target.value)}
              />
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Bayar Cicilan Hutang langsung dari Riwayat Transaksi */}
      <Modal
        isOpen={Boolean(payDebtTarget)}
        title={`Bayar Cicilan: ${payDebtTarget?.nama_pelanggan || ""}`}
        subtitle={`Transaksi ${payDebtTarget?.kode_transaksi || ""} • Sisa hutang: ${formatRupiah(
          payDebtTarget?.sisa_hutang || 0
        )}`}
        onClose={() => !savingPayDebt && setPayDebtTarget(null)}
        maxWidth="460px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setPayDebtTarget(null)}
              disabled={savingPayDebt}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-bayar-cicilan-riwayat"
              icon={Banknote}
              loading={savingPayDebt}
            >
              Simpan Pembayaran
            </PrimaryButton>
          </>
        }
      >
        {payDebtTarget && (
          <form
            id="form-bayar-cicilan-riwayat"
            onSubmit={handleSubmitPayDebt}
            noValidate
          >
            {payDebtError && (
              <div className="notice-box error">
                <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{payDebtError}</span>
              </div>
            )}

            <div
              style={{
                padding: "12px 14px",
                background: "var(--surface-subtle)",
                border: "1px solid var(--border-color)",
                borderRadius: "10px",
                marginBottom: "14px",
                fontSize: "12.5px",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>Total Transaksi Hutang:</span>
                <strong>{formatRupiah(payDebtTarget.total)}</strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                <span>Sudah Dibayar:</span>
                <strong style={{ color: "var(--primary-dark)" }}>
                  {formatRupiah(payDebtTarget.total_dibayar || 0)}
                </strong>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800 }}>
                <span>Sisa Hutang:</span>
                <span style={{ color: "var(--danger)" }}>
                  {formatRupiah(payDebtTarget.sisa_hutang || 0)}
                </span>
              </div>
            </div>

            <div className="form-group-item">
              <label htmlFor="riwayat-pay-nominal">Nominal Pembayaran (Rp) *</label>
              <input
                id="riwayat-pay-nominal"
                type="number"
                min="1"
                max={payDebtTarget.sisa_hutang}
                className="form-input-field"
                value={payDebtForm.nominal_bayar}
                onChange={(e) => {
                  setPayDebtForm((prev) => ({
                    ...prev,
                    nominal_bayar: e.target.value,
                  }));
                  setPayDebtError("");
                }}
                required
              />
              <div className="quick-cash-chips">
                <button
                  type="button"
                  className="quick-cash-chip"
                  onClick={() =>
                    setPayDebtForm((prev) => ({
                      ...prev,
                      nominal_bayar: String(payDebtTarget.sisa_hutang || 0),
                    }))
                  }
                >
                  Bayar Lunas ({formatRupiah(payDebtTarget.sisa_hutang || 0)})
                </button>
              </div>
            </div>

            <div className="form-group-item">
              <label htmlFor="riwayat-pay-metode">Metode Pembayaran</label>
              <select
                id="riwayat-pay-metode"
                className="form-select-field"
                value={payDebtForm.metode_pembayaran}
                onChange={(e) =>
                  setPayDebtForm((prev) => ({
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
              <label htmlFor="riwayat-pay-ket">Keterangan (Opsional)</label>
              <input
                id="riwayat-pay-ket"
                type="text"
                maxLength={300}
                className="form-input-field"
                placeholder="Contoh: Cicilan ke-1 / Pelunasan"
                value={payDebtForm.keterangan}
                onChange={(e) =>
                  setPayDebtForm((prev) => ({
                    ...prev,
                    keterangan: e.target.value,
                  }))
                }
              />
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Detail Transaksi */}
      <Modal
        isOpen={Boolean(selectedTrx)}
        title={`Detail Transaksi ${selectedTrx?.kode_transaksi || ""}`}
        subtitle="Rincian barang yang dibeli, informasi pembayaran, dan riwayat cicilan (jika hutang)."
        onClose={() => setSelectedTrx(null)}
        maxWidth="640px"
        footer={
          <>
            <SecondaryButton icon={Printer} onClick={() => window.print()}>
              Cetak Struk
            </SecondaryButton>
            {selectedTrx?.bisa_dikonfirmasi_manual && (
              <PrimaryButton
                icon={CheckCircle2}
                onClick={() => {
                  setConfirmTarget(selectedTrx);
                  setConfirmNote(selectedTrx.catatan_pembayaran || "");
                }}
              >
                Konfirmasi Bayar
              </PrimaryButton>
            )}
            {selectedTrx?.metode_pembayaran === "hutang" &&
              selectedTrx?.hutang_id &&
              ["pending", "dibayar_sebagian"].includes(
                selectedTrx?.status_pembayaran
              ) && (
                <PrimaryButton
                  icon={Banknote}
                  onClick={() => handleOpenPayDebtModal(selectedTrx)}
                >
                  Bayar Cicilan
                </PrimaryButton>
              )}
            <PrimaryButton onClick={() => setSelectedTrx(null)}>
              Tutup
            </PrimaryButton>
          </>
        }
      >
        {selectedTrx && (
          <div>
            <div
              className="detail-info-grid"
              style={{
                padding: "12px 14px",
                background: "var(--bg-main)",
                borderRadius: "10px",
                fontSize: "12.5px",
                marginBottom: "16px",
              }}
            >
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Kode Transaksi
                </span>
                <strong>{selectedTrx.kode_transaksi}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Tanggal &amp; Waktu
                </span>
                <strong>
                  {selectedTrx.tanggal_transaksi_wib ||
                    (selectedTrx.tanggal_transaksi
                      ? new Date(selectedTrx.tanggal_transaksi).toLocaleString(
                          "id-ID"
                        )
                      : "-")}
                </strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Kasir
                </span>
                <strong>{selectedTrx.nama_kasir || "Kasir"}</strong>
              </div>
              <div>
                <span style={{ color: "var(--text-muted)", display: "block" }}>
                  Metode &amp; Status
                </span>
                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    marginTop: 2,
                  }}
                >
                  <span className="category-pill">
                    {getMetodeLabel(selectedTrx.metode_pembayaran)}
                  </span>
                  <StatusBadge
                    variant={getStatusInfo(selectedTrx.status_pembayaran).variant}
                  >
                    {getStatusInfo(selectedTrx.status_pembayaran).label}
                  </StatusBadge>
                </div>
              </div>
              {selectedTrx.nama_pelanggan && (
                <div>
                  <span style={{ color: "var(--text-muted)", display: "block" }}>
                    Pelanggan
                  </span>
                  <strong>{selectedTrx.nama_pelanggan}</strong>
                </div>
              )}
              {selectedTrx.nama_konfirmator && (
                <div>
                  <span style={{ color: "var(--text-muted)", display: "block" }}>
                    Dikonfirmasi Oleh
                  </span>
                  <strong>
                    {selectedTrx.nama_konfirmator}
                    {selectedTrx.waktu_konfirmasi_wib
                      ? ` (${selectedTrx.waktu_konfirmasi_wib})`
                      : ""}
                  </strong>
                </div>
              )}
              {selectedTrx.catatan_pembayaran && (
                <div style={{ gridColumn: "1 / -1" }}>
                  <span style={{ color: "var(--text-muted)", display: "block" }}>
                    Catatan Pembayaran
                  </span>
                  <strong>{selectedTrx.catatan_pembayaran}</strong>
                </div>
              )}
            </div>

            <h3
              style={{
                fontSize: "13px",
                fontWeight: 700,
                marginBottom: "8px",
              }}
            >
              Daftar Barang yang Dibeli
            </h3>

            {selectedTrx.detail_barang &&
            selectedTrx.detail_barang.length > 0 ? (
              <div className="table-scroll" style={{ marginBottom: "16px" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Kode</th>
                      <th>Nama Barang</th>
                      <th>Harga Satuan</th>
                      <th>Qty</th>
                      <th style={{ textAlign: "right" }}>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedTrx.detail_barang.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <span className="product-code-badge">
                            {item.kode_barang || `#${item.barang_id}`}
                          </span>
                        </td>
                        <td className="product-name-cell">
                          {item.nama_barang || "Barang"}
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
            ) : (
              <div
                className="notice-box info"
                style={{ marginBottom: "16px" }}
              >
                <span>
                  Transaksi ini tidak memiliki rincian item barang terpisah.
                </span>
              </div>
            )}

            <div
              style={{
                padding: "14px 16px",
                background: "var(--surface-subtle)",
                border: "1px solid var(--border-color)",
                borderRadius: "10px",
                fontSize: "13px",
                marginBottom:
                  selectedTrx.metode_pembayaran === "hutang" ? "16px" : "0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "15px",
                  fontWeight: 800,
                  marginBottom:
                    selectedTrx.uang_diterima !== null ||
                    selectedTrx.metode_pembayaran === "hutang"
                      ? "8px"
                      : "0",
                }}
              >
                <span>Total Transaksi</span>
                <span style={{ color: "var(--primary-dark)" }}>
                  {formatRupiah(selectedTrx.total)}
                </span>
              </div>

              {selectedTrx.metode_pembayaran === "hutang" && (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginBottom: "4px",
                      color: "var(--text-muted)",
                    }}
                  >
                    <span>Total Sudah Dibayar</span>
                    <strong style={{ color: "var(--primary-dark)" }}>
                      {formatRupiah(selectedTrx.total_dibayar || 0)}
                    </strong>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontWeight: 700,
                    }}
                  >
                    <span>Sisa Hutang</span>
                    <strong style={{ color: "var(--danger)" }}>
                      {formatRupiah(selectedTrx.sisa_hutang || 0)}
                    </strong>
                  </div>
                </>
              )}

              {selectedTrx.uang_diterima !== null && (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginBottom: "4px",
                      color: "var(--text-muted)",
                    }}
                  >
                    <span>Uang Tunai Diterima</span>
                    <strong>{formatRupiah(selectedTrx.uang_diterima)}</strong>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      color: "var(--primary-dark)",
                      fontWeight: 700,
                    }}
                  >
                    <span>Uang Kembalian</span>
                    <strong>{formatRupiah(selectedTrx.kembalian)}</strong>
                  </div>
                </>
              )}
            </div>

            {selectedTrx.metode_pembayaran === "hutang" && (
              <div>
                <h3
                  style={{
                    fontSize: "13px",
                    fontWeight: 700,
                    marginBottom: "8px",
                  }}
                >
                  Riwayat Pembayaran Cicilan
                </h3>
                {loadingDetail ? (
                  <p style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                    Memuat riwayat pembayaran...
                  </p>
                ) : selectedTrx.riwayat_pembayaran &&
                  selectedTrx.riwayat_pembayaran.length > 0 ? (
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Waktu (WIB)</th>
                          <th>Metode</th>
                          <th>Petugas</th>
                          <th style={{ textAlign: "right" }}>Nominal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedTrx.riwayat_pembayaran.map((p) => (
                          <tr key={p.id}>
                            <td style={{ fontSize: "12px" }}>
                              {p.tanggal_pembayaran_wib}
                            </td>
                            <td>
                              <span className="category-pill">
                                {getMetodeLabel(p.metode_pembayaran)}
                              </span>
                            </td>
                            <td style={{ fontSize: "12px" }}>
                              {p.nama_pencatat}
                            </td>
                            <td
                              className="price-selling"
                              style={{ textAlign: "right" }}
                            >
                              {formatRupiah(p.nominal_bayar)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="notice-box info" style={{ marginBottom: 0 }}>
                    <span>Belum ada pembayaran cicilan untuk transaksi hutang ini.</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

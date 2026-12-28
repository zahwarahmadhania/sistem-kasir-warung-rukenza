import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownCircle,
  Calendar,
  ReceiptText,
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  AlertCircle,
} from "lucide-react";
import {
  PageHeader,
  StatisticCard,
  PrimaryButton,
  SecondaryButton,
  SearchInput,
  Modal,
  ConfirmationDialog,
  Pagination,
} from "../ui";
import { formatRupiah } from "../../utils/formatters";
import { expenseService } from "../../services/expenseService";

const DEFAULT_KATEGORI_PENGELUARAN = [
  "Pembelian Stok Barang",
  "Operasional",
  "Listrik dan Air",
  "Transportasi",
  "Perlengkapan",
  "Lainnya",
];

function getTodayLocalDate() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function formatTanggalIndonesia(dateStr) {
  if (!dateStr) return "-";
  const clean = String(dateStr).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m, d] = clean.split("-").map(Number);
    const localDate = new Date(y, m - 1, d);
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(localDate);
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return String(dateStr);
  return parsed.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function createInitialForm() {
  return {
    tanggal: getTodayLocalDate(),
    kategori: "Pembelian Stok Barang",
    nama_pengeluaran: "",
    nominal: "",
    keterangan: "",
  };
}

export default function PengeluaranView({
  currentUser,
  token,
  onShowToast,
  onRefreshDashboard,
}) {
  const isAdmin = currentUser?.role === "admin";

  const [pengeluaranList, setPengeluaranList] = useState([]);
  const [ringkasan, setRingkasan] = useState({
    pengeluaran_hari_ini: 0,
    pengeluaran_bulan_ini: 0,
    total_transaksi_pengeluaran: 0,
    transaksi_hari_ini: 0,
    transaksi_bulan_ini: 0,
    total_keseluruhan_pengeluaran: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // State Pencarian, Filter, & Pagination
  const [search, setSearch] = useState("");
  const [filterKategori, setFilterKategori] = useState("ALL");
  const [filterTanggal, setFilterTanggal] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 8;

  // State Modal Tambah / Edit Pengeluaran
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState(null);
  const [form, setForm] = useState(() => createInitialForm());
  const [formErrors, setFormErrors] = useState({});
  const [modalError, setModalError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  // State Dialog Konfirmasi Hapus
  const [itemToDelete, setItemToDelete] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const fetchPengeluaran = useCallback(async () => {
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken || !isAdmin) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const [listRes, summaryRes] = await Promise.all([
        expenseService.getExpenses({}, activeToken),
        expenseService.getExpenseSummary(activeToken),
      ]);

      setPengeluaranList(Array.isArray(listRes.data) ? listRes.data : []);
      if (summaryRes?.data) {
        setRingkasan(summaryRes.data);
      } else if (listRes?.ringkasan) {
        setRingkasan(listRes.ringkasan);
      }
    } catch (err) {
      setError(
        err.message ||
          "Gagal memuat data pengeluaran dari server MySQL. Pastikan backend berjalan di port 3000."
      );
    } finally {
      setLoading(false);
    }
  }, [token, isAdmin]);

  useEffect(() => {
    let active = true;
    async function initLoad() {
      const activeToken = token || sessionStorage.getItem("token");
      if (!activeToken || !isAdmin) {
        if (active) setLoading(false);
        return;
      }

      try {
        const [listRes, summaryRes] = await Promise.all([
          expenseService.getExpenses({}, activeToken),
          expenseService.getExpenseSummary(activeToken),
        ]);
        if (!active) return;

        setPengeluaranList(Array.isArray(listRes.data) ? listRes.data : []);
        if (summaryRes?.data) {
          setRingkasan(summaryRes.data);
        } else if (listRes?.ringkasan) {
          setRingkasan(listRes.ringkasan);
        }
        setError("");
      } catch (err) {
        if (!active) return;
        setError(
          err.message ||
            "Gagal memuat data pengeluaran dari server MySQL. Pastikan backend berjalan di port 3000."
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    initLoad();
    return () => {
      active = false;
    };
  }, [token, isAdmin]);

  // Gabungkan 6 kategori awal dengan kategori unik yang mungkin sudah ada di database
  const allKategoriOptions = useMemo(() => {
    const set = new Set(DEFAULT_KATEGORI_PENGELUARAN);
    for (const item of pengeluaranList) {
      const kat = (item.kategori || "").trim();
      if (kat) set.add(kat);
    }
    return Array.from(set);
  }, [pengeluaranList]);

  // Filter data pengeluaran berdasarkan pencarian, kategori, dan tanggal
  const filteredPengeluaran = useMemo(() => {
    const q = search.trim().toLowerCase();

    return pengeluaranList.filter((item) => {
      const matchSearch =
        !q ||
        `${item.nama_pengeluaran || ""} ${item.keterangan || ""} ${
          item.kategori || ""
        } ${item.nama_admin || ""}`
          .toLowerCase()
          .includes(q);

      const matchKategori =
        filterKategori === "ALL" ||
        String(item.kategori || "").toLowerCase() ===
          filterKategori.toLowerCase();

      const itemDate = String(
        item.tanggal || item.tanggal_pengeluaran || ""
      ).slice(0, 10);
      const matchTanggal = !filterTanggal || itemDate === filterTanggal;

      return matchSearch && matchKategori && matchTanggal;
    });
  }, [pengeluaranList, search, filterKategori, filterTanggal]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredPengeluaran.length / PAGE_SIZE)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedPengeluaran = filteredPengeluaran.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  // Proteksi tambahan di level komponen: hanya Admin yang boleh merender halaman ini
  if (!isAdmin) {
    return null;
  }

  function handleOpenCreate() {
    setEditId(null);
    setForm(createInitialForm());
    setFormErrors({});
    setModalError("");
    setModalOpen(true);
  }

  function handleOpenEdit(item) {
    const dateVal =
      String(item.tanggal || item.tanggal_pengeluaran || "").slice(0, 10) ||
      getTodayLocalDate();

    setEditId(item.id);
    setForm({
      tanggal: dateVal,
      kategori: item.kategori || "Operasional",
      nama_pengeluaran: item.nama_pengeluaran || "",
      nominal: item.nominal ?? item.jumlah ?? "",
      keterangan: item.keterangan || "",
    });
    setFormErrors({});
    setModalError("");
    setModalOpen(true);
  }

  function handleFormChange(e) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (modalError) {
      setModalError("");
    }
  }

  function validateForm() {
    const errs = {};
    const tanggalTrim = String(form.tanggal || "").trim();
    const kategoriTrim = String(form.kategori || "").trim();
    const namaTrim = String(form.nama_pengeluaran || "").trim();
    const ketTrim = String(form.keterangan || "").trim();

    if (!tanggalTrim) {
      errs.tanggal = "Tanggal pengeluaran wajib diisi.";
    } else if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggalTrim)) {
      errs.tanggal = "Format tanggal tidak valid.";
    }

    if (!kategoriTrim) {
      errs.kategori = "Kategori pengeluaran wajib dipilih.";
    }

    if (!namaTrim) {
      errs.nama_pengeluaran = "Nama pengeluaran wajib diisi.";
    } else if (namaTrim.length > 150) {
      errs.nama_pengeluaran = "Nama pengeluaran maksimal 150 karakter.";
    }

    if (
      form.nominal === "" ||
      form.nominal === null ||
      form.nominal === undefined ||
      String(form.nominal).trim() === ""
    ) {
      errs.nominal = "Nominal pengeluaran wajib diisi.";
    } else {
      const nom = Number(form.nominal);
      if (!Number.isFinite(nom) || nom <= 0) {
        errs.nominal = "Nominal pengeluaran harus lebih besar dari nol.";
      } else if (nom > 9_999_999_999.99) {
        errs.nominal = "Nominal pengeluaran melebihi batas maksimum.";
      }
    }

    if (ketTrim.length > 500) {
      errs.keterangan = "Keterangan tambahan maksimal 500 karakter.";
    }

    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSubmitForm(e) {
    e.preventDefault();
    setModalError("");

    if (!validateForm()) {
      onShowToast?.(
        "Mohon periksa kembali input data pengeluaran.",
        "error"
      );
      return;
    }

    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) {
      setModalError("Sesi login telah berakhir. Silakan login kembali.");
      return;
    }

    const payload = {
      tanggal: String(form.tanggal).trim(),
      kategori: String(form.kategori).trim(),
      nama_pengeluaran: String(form.nama_pengeluaran).trim(),
      nominal: Number(form.nominal),
      keterangan: String(form.keterangan || "").trim() || null,
    };

    setIsSaving(true);
    try {
      const res = editId
        ? await expenseService.updateExpense(editId, payload, activeToken)
        : await expenseService.createExpense(payload, activeToken);

      setModalOpen(false);
      setEditId(null);
      setForm(createInitialForm());
      setFormErrors({});

      onShowToast?.(
        res.message ||
          (editId
            ? "Data pengeluaran berhasil diperbarui."
            : "Pengeluaran baru berhasil disimpan."),
        "success"
      );

      await fetchPengeluaran();
      await onRefreshDashboard?.();
    } catch (err) {
      const msg = err.message || "Gagal menyimpan data pengeluaran.";
      setModalError(msg);
      onShowToast?.(msg, "error");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!itemToDelete) return;

    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setIsDeleting(true);
    try {
      const res = await expenseService.deleteExpense(
        itemToDelete.id,
        activeToken
      );
      onShowToast?.(
        res.message ||
          `Pengeluaran "${itemToDelete.nama_pengeluaran}" berhasil dihapus.`,
        "success"
      );
      setItemToDelete(null);
      await fetchPengeluaran();
      await onRefreshDashboard?.();
    } catch (err) {
      onShowToast?.(
        err.message || "Gagal menghapus data pengeluaran.",
        "error"
      );
    } finally {
      setIsDeleting(false);
    }
  }

  const hasActiveFilter =
    Boolean(search.trim()) ||
    filterKategori !== "ALL" ||
    Boolean(filterTanggal);

  const previewNominal =
    form.nominal !== "" && Number(form.nominal) > 0
      ? formatRupiah(Number(form.nominal))
      : null;

  return (
    <div>
      <PageHeader
        eyebrow="MANAJEMEN KEUANGAN OPERASIONAL"
        title="Pengeluaran Warung"
        subtitle="Catat, pantau, dan kelola seluruh biaya belanja stok serta pengeluaran operasional Warung Rukenza."
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={fetchPengeluaran}
            >
              Muat Ulang
            </SecondaryButton>
            <PrimaryButton icon={Plus} onClick={handleOpenCreate}>
              Tambah Pengeluaran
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

      {/* 3 Kartu Ringkasan Pengeluaran */}
      <div className="stats-grid cols-3">
        <StatisticCard
          title="Total Pengeluaran Hari Ini"
          value={formatRupiah(ringkasan.pengeluaran_hari_ini ?? 0)}
          note={`${
            ringkasan.transaksi_hari_ini ?? 0
          } transaksi pengeluaran hari ini`}
          icon={ArrowDownCircle}
          variant="red"
        />
        <StatisticCard
          title="Total Pengeluaran Bulan Ini"
          value={formatRupiah(ringkasan.pengeluaran_bulan_ini ?? 0)}
          note={`${
            ringkasan.transaksi_bulan_ini ?? 0
          } transaksi pada bulan berjalan`}
          icon={Calendar}
          variant="orange"
        />
        <StatisticCard
          title="Jumlah Transaksi Pengeluaran"
          value={ringkasan.total_transaksi_pengeluaran ?? 0}
          note={`Total keseluruhan: ${formatRupiah(
            ringkasan.total_keseluruhan_pengeluaran ?? 0
          )}`}
          icon={ReceiptText}
          variant="blue"
        />
      </div>

      {/* Tabel Data Pengeluaran */}
      <div className="table-card">
        <div className="table-toolbar">
          <div className="table-filters" style={{ flex: 1 }}>
            <SearchInput
              value={search}
              onChange={(val) => {
                setSearch(val);
                setCurrentPage(1);
              }}
              placeholder="Cari nama pengeluaran, keterangan, atau kategori..."
            />

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 185 }}
              value={filterKategori}
              onChange={(e) => {
                setFilterKategori(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Kategori Pengeluaran"
            >
              <option value="ALL">Semua Kategori</option>
              {allKategoriOptions.map((kat) => (
                <option key={kat} value={kat}>
                  {kat}
                </option>
              ))}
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
              aria-label="Filter Tanggal Pengeluaran"
            />

            {hasActiveFilter && (
              <SecondaryButton
                style={{ height: 40, padding: "0 12px", fontSize: "12.5px" }}
                onClick={() => {
                  setSearch("");
                  setFilterKategori("ALL");
                  setFilterTanggal("");
                  setCurrentPage(1);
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
                <th style={{ width: "64px" }}>Nomor</th>
                <th>Tanggal</th>
                <th>Kategori</th>
                <th>Nama Pengeluaran</th>
                <th>Keterangan</th>
                <th style={{ textAlign: "right" }}>Nominal</th>
                <th style={{ textAlign: "right" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    Memuat data pengeluaran dari database MySQL...
                  </td>
                </tr>
              ) : paginatedPengeluaran.length === 0 ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    {hasActiveFilter ? (
                      <>
                        <h3>Pengeluaran Tidak Ditemukan</h3>
                        <p>
                          Tidak ada catatan pengeluaran yang cocok dengan kata
                          kunci pencarian atau filter yang dipilih.
                        </p>
                      </>
                    ) : (
                      <>
                        <h3>Belum Ada Catatan Pengeluaran</h3>
                        <p>
                          Klik tombol &quot;Tambah Pengeluaran&quot; di kanan
                          atas untuk mulai mencatat pengeluaran operasional
                          warung.
                        </p>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedPengeluaran.map((item, idx) => {
                  const rowNumber = (safePage - 1) * PAGE_SIZE + idx + 1;

                  return (
                    <tr key={item.id}>
                      <td>
                        <span className="product-code-badge">{rowNumber}</span>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }}>
                        <div style={{ fontWeight: 600 }}>
                          {formatTanggalIndonesia(
                            item.tanggal || item.tanggal_pengeluaran
                          )}
                        </div>
                        {item.nama_admin && (
                          <span
                            style={{
                              fontSize: "11px",
                              color: "var(--text-muted)",
                            }}
                          >
                            Oleh: {item.nama_admin}
                          </span>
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
                          maxWidth: "280px",
                          color: item.keterangan
                            ? "var(--text-muted)"
                            : "var(--text-light)",
                          fontSize: "12.5px",
                        }}
                      >
                        {item.keterangan ? item.keterangan : "-"}
                      </td>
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
                      <td style={{ textAlign: "right" }}>
                        <div
                          className="table-actions"
                          style={{ justifyContent: "flex-end" }}
                        >
                          <button
                            type="button"
                            className="action-edit-btn"
                            onClick={() => handleOpenEdit(item)}
                            title={`Edit ${item.nama_pengeluaran}`}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="action-delete-btn"
                            onClick={() => setItemToDelete(item)}
                            title={`Hapus ${item.nama_pengeluaran}`}
                          >
                            <Trash2 size={13} />
                            <span>Hapus</span>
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
          totalItems={filteredPengeluaran.length}
          pageSize={PAGE_SIZE}
          onPageChange={setCurrentPage}
        />
      </div>

      {/* Modal Tambah & Edit Pengeluaran */}
      <Modal
        isOpen={modalOpen}
        title={editId ? "Edit Data Pengeluaran" : "Tambah Pengeluaran Baru"}
        subtitle="Catat rincian biaya operasional atau pembelian stok Warung Rukenza secara akurat."
        onClose={() => !isSaving && setModalOpen(false)}
        maxWidth="540px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setModalOpen(false)}
              disabled={isSaving}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-modal-pengeluaran"
              loading={isSaving}
            >
              {editId ? "Simpan Perubahan" : "Simpan Pengeluaran"}
            </PrimaryButton>
          </>
        }
      >
        <form id="form-modal-pengeluaran" onSubmit={handleSubmitForm} noValidate>
          {modalError && (
            <div className="notice-box error">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{modalError}</span>
            </div>
          )}

          <div className="form-row-two">
            <div className="form-group-item">
              <label htmlFor="pengeluaran-tanggal">
                Tanggal Pengeluaran{" "}
                <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="pengeluaran-tanggal"
                name="tanggal"
                type="date"
                className={`form-input-field ${
                  formErrors.tanggal ? "error" : ""
                }`}
                value={form.tanggal}
                onChange={handleFormChange}
                required
              />
              {formErrors.tanggal && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{formErrors.tanggal}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="pengeluaran-kategori">
                Kategori Pengeluaran{" "}
                <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <select
                id="pengeluaran-kategori"
                name="kategori"
                className={`form-select-field ${
                  formErrors.kategori ? "error" : ""
                }`}
                value={form.kategori}
                onChange={handleFormChange}
                required
              >
                {allKategoriOptions.map((kat) => (
                  <option key={kat} value={kat}>
                    {kat}
                  </option>
                ))}
              </select>
              {formErrors.kategori && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{formErrors.kategori}</span>
                </p>
              )}
            </div>
          </div>

          <div className="form-group-item">
            <label htmlFor="pengeluaran-nama">
              Nama Pengeluaran <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="pengeluaran-nama"
              name="nama_pengeluaran"
              type="text"
              maxLength={150}
              className={`form-input-field ${
                formErrors.nama_pengeluaran ? "error" : ""
              }`}
              placeholder="Contoh: Belanja Stok Beras & Minyak Goreng"
              value={form.nama_pengeluaran}
              onChange={handleFormChange}
              required
            />
            {formErrors.nama_pengeluaran && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{formErrors.nama_pengeluaran}</span>
              </p>
            )}
          </div>

          <div className="form-group-item">
            <label htmlFor="pengeluaran-nominal">
              Nominal Pengeluaran (Rp){" "}
              <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="pengeluaran-nominal"
              name="nominal"
              type="number"
              min="1"
              step="any"
              className={`form-input-field ${
                formErrors.nominal ? "error" : ""
              }`}
              placeholder="Masukkan angka lebih dari 0 (Contoh: 150000)"
              value={form.nominal}
              onChange={handleFormChange}
              required
            />
            {formErrors.nominal ? (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{formErrors.nominal}</span>
              </p>
            ) : (
              previewNominal && (
                <p
                  style={{
                    fontSize: "11.5px",
                    color: "var(--primary-dark)",
                    marginTop: "5px",
                    fontWeight: 600,
                  }}
                >
                  Nominal tercatat: {previewNominal}
                </p>
              )
            )}
          </div>

          <div className="form-group-item" style={{ marginBottom: 0 }}>
            <label htmlFor="pengeluaran-keterangan">
              Keterangan Tambahan{" "}
              <span style={{ fontWeight: 500, color: "var(--text-muted)" }}>
                (Opsional)
              </span>
            </label>
            <textarea
              id="pengeluaran-keterangan"
              name="keterangan"
              rows={3}
              maxLength={500}
              className={`form-textarea-field ${
                formErrors.keterangan ? "error" : ""
              }`}
              placeholder="Catatan tambahan seperti nama agen/toko, nomor nota, atau rincian biaya..."
              value={form.keterangan}
              onChange={handleFormChange}
            />
            {formErrors.keterangan && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{formErrors.keterangan}</span>
              </p>
            )}
          </div>
        </form>
      </Modal>

      {/* Dialog Konfirmasi Hapus Pengeluaran */}
      <ConfirmationDialog
        isOpen={Boolean(itemToDelete)}
        title="Hapus Data Pengeluaran?"
        message={
          itemToDelete
            ? `Apakah Anda yakin ingin menghapus pengeluaran "${
                itemToDelete.nama_pengeluaran
              }" sebesar ${formatRupiah(
                itemToDelete.nominal ?? itemToDelete.jumlah ?? 0
              )} secara permanen dari database MySQL?`
            : ""
        }
        confirmLabel="Ya, Hapus Pengeluaran"
        cancelLabel="Batal"
        variant="danger"
        loading={isDeleting}
        onCancel={() => !isDeleting && setItemToDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

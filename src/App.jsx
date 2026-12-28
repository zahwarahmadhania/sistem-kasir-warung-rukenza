import { useCallback, useEffect, useState } from "react";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import "./App.css";
import AppLayout from "./components/layout/AppLayout";
import ProtectedRoute from "./components/routing/ProtectedRoute";
import PosTransaksiView from "./components/pos/PosTransaksiView";
import RiwayatTransaksiView from "./components/pos/RiwayatTransaksiView";
import PengeluaranView from "./components/pengeluaran/PengeluaranView";
import LaporanView from "./components/laporan/LaporanView";
import PengaturanView from "./components/pengaturan/PengaturanView";
import BukuHutangView from "./components/hutang/BukuHutangView";
import {
  PageHeader,
  StatisticCard,
  PrimaryButton,
  SecondaryButton,
  SearchInput,
  StatusBadge,
  Modal,
  ConfirmationDialog,
  Pagination,
  ToastNotification,
} from "./components/ui";
import { formatRupiah } from "./utils/formatters";
import { authService } from "./services/authService";
import { productService } from "./services/productService";
import {
  Package,
  AlertTriangle,
  AlertCircle,
  Wallet,
  Layers,
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  ShoppingCart,
  ReceiptText,
  BarChart3,
  ArrowDownCircle,
  CheckCircle2,
  Store,
} from "lucide-react";

const formAwal = {
  kode_barang: "",
  nama_barang: "",
  kategori: "",
  harga_beli: "",
  harga_jual: "",
  stok: "",
};

export default function App() {
  const navigate = useNavigate();

  const [token, setToken] = useState(
    () => sessionStorage.getItem("token") || null
  );
  const [currentUser, setCurrentUser] = useState(null);
  const [isVerifyingSession, setIsVerifyingSession] = useState(true);
  const [backendOnline, setBackendOnline] = useState(false);

  // State Dashboard (Admin & Kasir dari MySQL)
  const [dashboardData, setDashboardData] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState("");

  // State Kelola Barang (CRUD API Terlindungi)
  const [barang, setBarang] = useState([]);
  const [pencarian, setPencarian] = useState("");
  const [form, setForm] = useState(formAwal);
  const [formErrors, setFormErrors] = useState({});
  const [editId, setEditId] = useState(null);
  const [modalTerbuka, setModalTerbuka] = useState(false);
  const [loadingBarang, setLoadingBarang] = useState(false);
  const [isSavingBarang, setIsSavingBarang] = useState(false);
  const [errorBarang, setErrorBarang] = useState("");
  const [modalError, setModalError] = useState("");
  const [itemToDelete, setItemToDelete] = useState(null);
  const [isDeletingBarang, setIsDeletingBarang] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = "success") => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleLogout = useCallback(() => {
    sessionStorage.removeItem("token");
    setToken(null);
    setCurrentUser(null);
    setDashboardData(null);
    setBarang([]);
    navigate("/login", { replace: true });
  }, [navigate]);

  const ambilDashboard = useCallback(
    async (authToken, userRole) => {
      const activeToken =
        authToken || token || sessionStorage.getItem("token");
      const activeRole = userRole || currentUser?.role;
      if (!activeToken || !activeRole) return;

      setDashboardLoading(true);
      setDashboardError("");

      try {
        const res =
          activeRole === "admin"
            ? await authService.getAdminDashboard(activeToken)
            : await authService.getKasirDashboard(activeToken);
        setDashboardData(res.data || null);
        setBackendOnline(true);
      } catch (err) {
        if (err.status === 401) {
          handleLogout();
          return;
        }
        setDashboardError(err.message || "Tidak dapat memuat data dashboard.");
      } finally {
        setDashboardLoading(false);
      }
    },
    [token, currentUser?.role, handleLogout]
  );

  const ambilBarang = useCallback(
    async (authToken) => {
      const activeToken =
        authToken || token || sessionStorage.getItem("token");
      if (!activeToken) return;

      setLoadingBarang(true);
      setErrorBarang("");

      try {
        const res = await productService.getAllProducts(activeToken);
        setBarang(res.data || []);
        setBackendOnline(true);
      } catch (err) {
        if (err.status === 401) {
          handleLogout();
          return;
        }
        setBackendOnline(false);
        setErrorBarang(
          err.message ||
            "Tidak dapat terhubung ke backend. Pastikan server berjalan di port 3000."
        );
      } finally {
        setLoadingBarang(false);
      }
    },
    [token, handleLogout]
  );

  // Verifikasi sesi saat awal aplikasi dimuat
  useEffect(() => {
    async function verifySession() {
      const savedToken = sessionStorage.getItem("token");
      if (!savedToken) {
        setIsVerifyingSession(false);
        return;
      }

      try {
        const data = await authService.getCurrentUser(savedToken);
        if (data?.user && ["admin", "kasir"].includes(data.user.role)) {
          const verifiedUser = {
            id: data.user.id,
            name: data.user.nama || data.user.name || data.user.username,
            username: data.user.username,
            role: data.user.role,
          };
          setCurrentUser(verifiedUser);
          setToken(savedToken);
          setBackendOnline(true);
          await ambilDashboard(savedToken, data.user.role);
          await ambilBarang(savedToken);
        } else {
          sessionStorage.removeItem("token");
          setToken(null);
          setCurrentUser(null);
        }
      } catch {
        setBackendOnline(false);
        sessionStorage.removeItem("token");
        setToken(null);
        setCurrentUser(null);
      } finally {
        setIsVerifyingSession(false);
      }
    }

    verifySession();
  }, [ambilDashboard, ambilBarang]);

  // CRUD Barang Handlers
  function bukaTambah() {
    setEditId(null);
    setForm(formAwal);
    setFormErrors({});
    setModalError("");
    setModalTerbuka(true);
  }

  function bukaEdit(item) {
    setEditId(item.id);
    setForm({
      kode_barang: item.kode_barang || "",
      nama_barang: item.nama_barang || "",
      kategori: item.kategori || "",
      harga_beli: item.harga_beli ?? "",
      harga_jual: item.harga_jual ?? "",
      stok: item.stok ?? "",
    });
    setFormErrors({});
    setModalError("");
    setModalTerbuka(true);
  }

  function ubahForm(event) {
    const { name, value } = event.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (formErrors[name]) {
      setFormErrors((prev) => ({ ...prev, [name]: null }));
    }
    if (modalError) {
      setModalError("");
    }
  }

  function validasiFormBarang() {
    const errs = {};
    const kodeTrimmed = String(form.kode_barang || "").trim();
    const namaTrimmed = String(form.nama_barang || "").trim();

    if (!kodeTrimmed) {
      errs.kode_barang = "Kode barang wajib diisi.";
    } else if (kodeTrimmed.length > 30) {
      errs.kode_barang = "Kode barang maksimal 30 karakter.";
    } else {
      const isDuplicate = barang.some(
        (b) =>
          b.kode_barang?.toLowerCase() === kodeTrimmed.toLowerCase() &&
          b.id !== editId
      );
      if (isDuplicate) {
        errs.kode_barang = `Kode barang "${kodeTrimmed}" sudah digunakan.`;
      }
    }

    if (!namaTrimmed) {
      errs.nama_barang = "Nama barang wajib diisi.";
    } else if (namaTrimmed.length > 150) {
      errs.nama_barang = "Nama barang maksimal 150 karakter.";
    }

    if (form.harga_beli === "" || form.harga_beli === null) {
      errs.harga_beli = "Harga beli wajib diisi.";
    } else if (
      !Number.isFinite(Number(form.harga_beli)) ||
      Number(form.harga_beli) < 0
    ) {
      errs.harga_beli = "Harga beli tidak boleh bernilai negatif.";
    }

    if (form.harga_jual === "" || form.harga_jual === null) {
      errs.harga_jual = "Harga jual wajib diisi.";
    } else if (
      !Number.isFinite(Number(form.harga_jual)) ||
      Number(form.harga_jual) < 0
    ) {
      errs.harga_jual = "Harga jual tidak boleh bernilai negatif.";
    }

    if (form.stok === "" || form.stok === null) {
      errs.stok = "Stok wajib diisi.";
    } else if (
      !Number.isInteger(Number(form.stok)) ||
      Number(form.stok) < 0
    ) {
      errs.stok = "Stok harus bilangan bulat dan tidak boleh negatif.";
    }

    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function simpanBarang(event) {
    event.preventDefault();
    setModalError("");

    if (!validasiFormBarang()) {
      showToast("Mohon periksa kembali input data barang.", "error");
      return;
    }

    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) {
      setModalError("Sesi Anda telah berakhir. Silakan login kembali.");
      return;
    }

    const payload = {
      kode_barang: String(form.kode_barang).trim(),
      nama_barang: String(form.nama_barang).trim(),
      kategori: String(form.kategori || "").trim() || null,
      harga_beli: Number(form.harga_beli),
      harga_jual: Number(form.harga_jual),
      stok: Number(form.stok),
    };

    setIsSavingBarang(true);
    try {
      const hasil = editId
        ? await productService.updateProduct(editId, payload, activeToken)
        : await productService.createProduct(payload, activeToken);

      setModalTerbuka(false);
      setForm(formAwal);
      setFormErrors({});
      setEditId(null);
      showToast(
        hasil.message ||
          (editId
            ? "Informasi barang berhasil diperbarui."
            : "Barang baru berhasil ditambahkan."),
        "success"
      );
      await ambilBarang(activeToken);
      await ambilDashboard(activeToken, currentUser?.role);
    } catch (err) {
      if (err.status === 401) {
        handleLogout();
        return;
      }
      const msg = err.message || "Gagal menyimpan data barang.";
      setModalError(msg);
      showToast(msg, "error");
    } finally {
      setIsSavingBarang(false);
    }
  }

  function mintaHapusBarang(item) {
    setItemToDelete(item);
  }

  async function konfirmasiHapusBarang() {
    if (!itemToDelete) return;

    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setIsDeletingBarang(true);
    try {
      const hasil = await productService.deleteProduct(
        itemToDelete.id,
        activeToken
      );
      showToast(
        hasil.message ||
          `Barang "${itemToDelete.nama_barang}" berhasil dihapus.`,
        "success"
      );
      setItemToDelete(null);
      await ambilBarang(activeToken);
      await ambilDashboard(activeToken, currentUser?.role);
    } catch (err) {
      if (err.status === 401) {
        handleLogout();
        return;
      }
      showToast(err.message || "Gagal menghapus barang.", "error");
    } finally {
      setIsDeletingBarang(false);
    }
  }

  const totalStok = barang.reduce(
    (total, item) => total + Number(item.stok || 0),
    0
  );

  const jumlahBarangTersedia = barang.filter(
    (item) => Number(item.stok) > 0
  ).length;

  const barangStokMenipisList = barang.filter(
    (item) => Number(item.stok) <= 5
  );

  const totalStokMenipis = barangStokMenipisList.length;

  if (isVerifyingSession) {
    return (
      <div className="login-page-wrapper">
        <div style={{ textAlign: "center" }}>
          <div
            className="brand-icon-sq"
            style={{ width: 52, height: 52, margin: "0 auto 14px" }}
          >
            <span className="spinner-ring" />
          </div>
          <h2 style={{ fontSize: "18px", fontWeight: 800 }}>Warung Rukenza</h2>
          <p
            style={{
              fontSize: "13px",
              color: "var(--text-muted)",
              marginTop: "4px",
            }}
          >
            Memverifikasi sesi pengguna...
          </p>
        </div>
      </div>
    );
  }

  const defaultRedirect = !currentUser
    ? "/login"
    : currentUser.role === "admin"
    ? "/admin/dashboard"
    : "/kasir/dashboard";

  return (
    <>
      <ToastNotification toast={toast} onClose={() => setToast(null)} />

      <Routes>
        {/* Halaman Login */}
        <Route
          path="/login"
          element={
            currentUser ? (
              <Navigate to={defaultRedirect} replace />
            ) : (
              <LoginPage
                onLoginSuccess={async (receivedToken, user) => {
                  const verifiedUser = {
                    id: user.id,
                    name: user.nama || user.name || user.username,
                    username: user.username,
                    role: user.role,
                  };
                  setToken(receivedToken);
                  setCurrentUser(verifiedUser);
                  setBackendOnline(true);
                  showToast(
                    `Selamat datang kembali, ${verifiedUser.name}!`,
                    "success"
                  );
                  await ambilDashboard(receivedToken, user.role);
                  await ambilBarang(receivedToken);
                  navigate(
                    user.role === "admin"
                      ? "/admin/dashboard"
                      : "/kasir/dashboard",
                    { replace: true }
                  );
                }}
              />
            )
          }
        />

        {/* Area Terproteksi Role ADMIN */}
        <Route
          element={
            <ProtectedRoute
              currentUser={currentUser}
              allowedRoles={["admin"]}
            />
          }
        >
          <Route
            element={
              <AppLayout
                currentUser={currentUser}
                backendOnline={backendOnline}
                onLogout={handleLogout}
              />
            }
          >
            <Route
              path="/admin/dashboard"
              element={
                <AdminDashboardView
                  currentUser={currentUser}
                  dashboardData={dashboardData}
                  loading={dashboardLoading}
                  error={dashboardError}
                  onRefresh={() => ambilDashboard(token, "admin")}
                  onNavigate={(path) => navigate(path)}
                />
              }
            />
            <Route
              path="/admin/barang"
              element={
                <KelolaBarangView
                  barang={barang}
                  totalSemuaBarang={barang.length}
                  jumlahBarangTersedia={jumlahBarangTersedia}
                  totalStok={totalStok}
                  stokMenipis={totalStokMenipis}
                  barangStokMenipisList={barangStokMenipisList}
                  pencarian={pencarian}
                  loading={loadingBarang}
                  error={errorBarang}
                  onPencarianChange={setPencarian}
                  onBukaTambah={bukaTambah}
                  onBukaEdit={bukaEdit}
                  onHapusBarang={mintaHapusBarang}
                  onRefresh={() => ambilBarang(token)}
                />
              }
            />
            <Route
              path="/admin/riwayat-transaksi"
              element={
                <RiwayatTransaksiView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                  onRefundCompleted={async () => {
                    await ambilBarang(token);
                    await ambilDashboard(token, "admin");
                  }}
                />
              }
            />
            <Route
              path="/admin/buku-hutang"
              element={
                <BukuHutangView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                />
              }
            />
            <Route
              path="/admin/pengeluaran"
              element={
                <PengeluaranView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                  onRefreshDashboard={() => ambilDashboard(token, "admin")}
                />
              }
            />
            <Route
              path="/admin/laporan"
              element={
                <LaporanView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                />
              }
            />
            <Route
              path="/admin/pengaturan"
              element={
                <PengaturanView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                  onLogout={handleLogout}
                  onUserUpdated={(updated) =>
                    setCurrentUser((prev) =>
                      prev
                        ? {
                            ...prev,
                            name: updated.nama || prev.name,
                            username: updated.username || prev.username,
                          }
                        : prev
                    )
                  }
                />
              }
            />
          </Route>
        </Route>

        {/* Area Terproteksi Role KASIR */}
        <Route
          element={
            <ProtectedRoute
              currentUser={currentUser}
              allowedRoles={["kasir"]}
            />
          }
        >
          <Route
            element={
              <AppLayout
                currentUser={currentUser}
                backendOnline={backendOnline}
                onLogout={handleLogout}
              />
            }
          >
            <Route
              path="/kasir/dashboard"
              element={
                <KasirDashboardView
                  currentUser={currentUser}
                  dashboardData={dashboardData}
                  loading={dashboardLoading}
                  error={dashboardError}
                  onRefresh={() => ambilDashboard(token, "kasir")}
                  onStartTransaction={() => navigate("/kasir/transaksi")}
                />
              }
            />
            <Route
              path="/kasir/transaksi"
              element={
                <PosTransaksiView
                  currentUser={currentUser}
                  barang={barang}
                  loadingBarang={loadingBarang}
                  token={token}
                  initialMode="pos"
                  onRefreshBarang={() => ambilBarang(token)}
                  onShowToast={showToast}
                  onTransactionSaved={async () => {
                    await ambilBarang(token);
                    await ambilDashboard(token, currentUser?.role);
                  }}
                  onNavigateRiwayat={() => navigate("/kasir/riwayat")}
                />
              }
            />
            <Route
              path="/kasir/pembayaran"
              element={
                <PosTransaksiView
                  currentUser={currentUser}
                  barang={barang}
                  loadingBarang={loadingBarang}
                  token={token}
                  initialMode="payment"
                  onRefreshBarang={() => ambilBarang(token)}
                  onShowToast={showToast}
                  onTransactionSaved={async () => {
                    await ambilBarang(token);
                    await ambilDashboard(token, currentUser?.role);
                  }}
                  onNavigateRiwayat={() => navigate("/kasir/riwayat")}
                />
              }
            />
            <Route
              path="/kasir/riwayat"
              element={
                <RiwayatTransaksiView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                  onRefundCompleted={async () => {
                    await ambilBarang(token);
                    await ambilDashboard(token, "kasir");
                  }}
                  onStartNewTransaction={() => navigate("/kasir/transaksi")}
                />
              }
            />
            <Route
              path="/kasir/buku-hutang"
              element={
                <BukuHutangView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                />
              }
            />
            <Route
              path="/kasir/pengaturan"
              element={
                <PengaturanView
                  currentUser={currentUser}
                  token={token}
                  onShowToast={showToast}
                  onLogout={handleLogout}
                  onUserUpdated={(updated) =>
                    setCurrentUser((prev) =>
                      prev
                        ? {
                            ...prev,
                            name: updated.nama || prev.name,
                            username: updated.username || prev.username,
                          }
                        : prev
                    )
                  }
                />
              }
            />
          </Route>
        </Route>

        {/* Fallback Redirect */}
        <Route path="*" element={<Navigate to={defaultRedirect} replace />} />
      </Routes>

      {/* Modal Tambah / Edit Barang */}
      <Modal
        isOpen={modalTerbuka}
        title={editId ? "Edit Informasi Barang" : "Tambah Barang Baru"}
        subtitle="Lengkapi spesifikasi produk, harga beli, harga jual, dan jumlah stok di bawah."
        onClose={() => !isSavingBarang && setModalTerbuka(false)}
        footer={
          <>
            <SecondaryButton
              onClick={() => setModalTerbuka(false)}
              disabled={isSavingBarang}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-modal-barang"
              loading={isSavingBarang}
            >
              {editId ? "Simpan Perubahan" : "Simpan Barang Baru"}
            </PrimaryButton>
          </>
        }
      >
        <form id="form-modal-barang" onSubmit={simpanBarang} noValidate>
          {modalError && (
            <div className="notice-box error">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{modalError}</span>
            </div>
          )}

          <div className="form-row-two">
            <div className="form-group-item">
              <label htmlFor="modal-kode">
                Kode Barang <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="modal-kode"
                name="kode_barang"
                className={`form-input-field ${
                  formErrors.kode_barang ? "error" : ""
                }`}
                value={form.kode_barang}
                onChange={ubahForm}
                placeholder="Contoh: BRG002"
                required
              />
              {formErrors.kode_barang && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{formErrors.kode_barang}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="modal-kategori">Kategori</label>
              <input
                id="modal-kategori"
                name="kategori"
                className="form-input-field"
                value={form.kategori}
                onChange={ubahForm}
                placeholder="Contoh: Sembako / Minuman"
              />
            </div>
          </div>

          <div className="form-group-item">
            <label htmlFor="modal-nama">
              Nama Barang <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="modal-nama"
              name="nama_barang"
              className={`form-input-field ${
                formErrors.nama_barang ? "error" : ""
              }`}
              value={form.nama_barang}
              onChange={ubahForm}
              placeholder="Contoh: Minyak Goreng Bimoli 2L"
              required
            />
            {formErrors.nama_barang && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{formErrors.nama_barang}</span>
              </p>
            )}
          </div>

          <div className="form-row-two">
            <div className="form-group-item">
              <label htmlFor="modal-beli">
                Harga Beli (Rp) <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="modal-beli"
                name="harga_beli"
                type="number"
                min="0"
                className={`form-input-field ${
                  formErrors.harga_beli ? "error" : ""
                }`}
                value={form.harga_beli}
                onChange={ubahForm}
                placeholder="0"
                required
              />
              {formErrors.harga_beli && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{formErrors.harga_beli}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="modal-jual">
                Harga Jual (Rp) <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="modal-jual"
                name="harga_jual"
                type="number"
                min="0"
                className={`form-input-field ${
                  formErrors.harga_jual ? "error" : ""
                }`}
                value={form.harga_jual}
                onChange={ubahForm}
                placeholder="0"
                required
              />
              {formErrors.harga_jual && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{formErrors.harga_jual}</span>
                </p>
              )}
            </div>
          </div>

          {form.harga_beli !== "" &&
            form.harga_jual !== "" &&
            Number(form.harga_jual) < Number(form.harga_beli) && (
              <div className="notice-box warning" style={{ marginBottom: 14 }}>
                <AlertTriangle
                  size={16}
                  style={{ flexShrink: 0, marginTop: 2 }}
                />
                <span>
                  Perhatian: Harga jual ({formatRupiah(form.harga_jual)}) lebih
                  rendah dari harga beli/modal ({formatRupiah(form.harga_beli)}).
                </span>
              </div>
            )}

          <div className="form-group-item" style={{ marginBottom: 0 }}>
            <label htmlFor="modal-stok">
              Jumlah Stok (Unit){" "}
              <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="modal-stok"
              name="stok"
              type="number"
              min="0"
              step="1"
              className={`form-input-field ${formErrors.stok ? "error" : ""}`}
              value={form.stok}
              onChange={ubahForm}
              placeholder="Contoh: 20"
              required
            />
            {formErrors.stok && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{formErrors.stok}</span>
              </p>
            )}
          </div>
        </form>
      </Modal>

      {/* Dialog Konfirmasi Hapus Barang */}
      <ConfirmationDialog
        isOpen={Boolean(itemToDelete)}
        title="Hapus Barang dari Inventaris?"
        message={
          itemToDelete
            ? `Apakah Anda yakin ingin menghapus barang "${itemToDelete.nama_barang}" (Kode: ${itemToDelete.kode_barang}) secara permanen dari database MySQL?`
            : ""
        }
        confirmLabel="Ya, Hapus Barang"
        cancelLabel="Batal"
        variant="danger"
        loading={isDeletingBarang}
        onCancel={() => !isDeletingBarang && setItemToDelete(null)}
        onConfirm={konfirmasiHapusBarang}
      />
    </>
  );
}

// ==========================================================================
// KOMPONEN: HALAMAN LOGIN
// ==========================================================================
function LoginPage({ onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [authNotice, setAuthNotice] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setAuthNotice(null);

    const newErrors = {};
    if (!username.trim()) {
      newErrors.username = "Username tidak boleh kosong.";
    }
    if (!password) {
      newErrors.password = "Kata sandi tidak boleh kosong.";
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setErrors({});
    setIsLoading(true);

    try {
      const data = await authService.login(username.trim(), password);
      if (data.token && data.user) {
        sessionStorage.setItem("token", data.token);
        onLoginSuccess?.(data.token, data.user);
      } else {
        setAuthNotice({
          type: "error",
          text: "Respons autentikasi dari server tidak lengkap.",
        });
      }
    } catch (err) {
      setAuthNotice({
        type: "error",
        text:
          err.message ||
          "Tidak dapat terhubung ke server backend (port 3000). Pastikan backend sedang aktif.",
      });
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="login-split-screen">
      {/* Bagian Kiri: Branding & Ringkasan Penjualan */}
      <div className="login-left-panel">
        <div>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "12px",
              marginBottom: "40px",
            }}
          >
            <div
              className="brand-icon-sq"
              style={{
                background: "rgba(255, 255, 255, 0.14)",
                border: "1px solid rgba(255, 255, 255, 0.22)",
              }}
            >
              <Store size={22} />
            </div>
            <div>
              <strong style={{ fontSize: "18px", display: "block" }}>
                Warung Rukenza
              </strong>
              <span
                style={{
                  fontSize: "11px",
                  opacity: 0.8,
                  letterSpacing: "0.06em",
                }}
              >
                SISTEM KASIR &amp; MANAJEMEN WARUNG
              </span>
            </div>
          </div>

          <h1
            style={{
              fontSize: "34px",
              fontWeight: 800,
              lineHeight: 1.2,
              letterSpacing: "-0.02em",
              marginBottom: "14px",
            }}
          >
            Kelola warung, kembangkan usaha.
          </h1>
          <p
            style={{
              fontSize: "14.5px",
              opacity: 0.86,
              maxWidth: "460px",
              lineHeight: 1.65,
            }}
          >
            Platform kasir modern untuk mencatat transaksi penjualan, memantau
            persediaan barang secara real-time, serta menyajikan laporan
            keuangan warung yang rapi dan akurat.
          </p>
        </div>

        {/* Card Ilustrasi Ringkasan Penjualan */}
        <div
          style={{
            background: "rgba(255, 255, 255, 0.1)",
            border: "1px solid rgba(255, 255, 255, 0.18)",
            borderRadius: "14px",
            padding: "20px 22px",
            backdropFilter: "blur(8px)",
            maxWidth: "440px",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "12px",
            }}
          >
            <span
              style={{
                fontSize: "11.5px",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                opacity: 0.85,
              }}
            >
              Ringkasan Operasional Warung
            </span>
            <span
              style={{
                fontSize: "11px",
                background: "rgba(22, 163, 106, 0.35)",
                border: "1px solid rgba(255,255,255,0.25)",
                padding: "3px 9px",
                borderRadius: "999px",
                fontWeight: 700,
              }}
            >
              MySQL Aktif
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "12px",
            }}
          >
            <div
              style={{
                background: "rgba(255, 255, 255, 0.08)",
                padding: "12px",
                borderRadius: "10px",
              }}
            >
              <span style={{ fontSize: "11px", opacity: 0.78 }}>
                Mode Transaksi
              </span>
              <strong
                style={{ display: "block", fontSize: "15px", marginTop: "2px" }}
              >
                POS &amp; Pembayaran
              </strong>
            </div>
            <div
              style={{
                background: "rgba(255, 255, 255, 0.08)",
                padding: "12px",
                borderRadius: "10px",
              }}
            >
              <span style={{ fontSize: "11px", opacity: 0.78 }}>
                Keamanan Akses
              </span>
              <strong
                style={{ display: "block", fontSize: "15px", marginTop: "2px" }}
              >
                Admin &amp; Kasir RBAC
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Bagian Kanan: Form Login */}
      <div className="login-right-panel">
        <div className="login-form-container">
          <div style={{ marginBottom: "24px" }}>
            <p
              style={{
                fontSize: "11.5px",
                fontWeight: 700,
                color: "var(--primary)",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: "6px",
              }}
            >
              AUTENTIKASI PENGGUNA
            </p>
            <h2
              style={{
                fontSize: "24px",
                fontWeight: 800,
                color: "var(--text-main)",
              }}
            >
              Selamat datang kembali
            </h2>
            <p
              style={{
                fontSize: "13.5px",
                color: "var(--text-muted)",
                marginTop: "4px",
              }}
            >
              Masukkan username dan kata sandi akun Admin atau Kasir Anda.
            </p>
          </div>

          {authNotice && (
            <div className={`notice-box ${authNotice.type}`}>
              <span>{authNotice.text}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group-item">
              <label htmlFor="login-username">Username</label>
              <input
                id="login-username"
                type="text"
                className={`form-input-field ${errors.username ? "error" : ""}`}
                placeholder="Masukkan username Anda"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (errors.username) {
                    setErrors((prev) => ({ ...prev, username: null }));
                  }
                }}
              />
              {errors.username && (
                <p className="input-error-text">{errors.username}</p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="login-password">Password</label>
              <div style={{ position: "relative" }}>
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  className={`form-input-field ${
                    errors.password ? "error" : ""
                  }`}
                  style={{ paddingRight: "85px" }}
                  placeholder="Masukkan password Anda"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) {
                      setErrors((prev) => ({ ...prev, password: null }));
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  style={{
                    position: "absolute",
                    right: "10px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    background: "transparent",
                    border: "none",
                    fontSize: "12px",
                    fontWeight: 700,
                    color: "var(--primary)",
                    cursor: "pointer",
                  }}
                >
                  {showPassword ? "Sembunyikan" : "Tampilkan"}
                </button>
              </div>
              {errors.password && (
                <p className="input-error-text">{errors.password}</p>
              )}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                fontSize: "12.5px",
                marginBottom: "20px",
              }}
            >
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  cursor: "pointer",
                  color: "var(--text-muted)",
                  fontWeight: 500,
                }}
              >
                <input type="checkbox" style={{ accentColor: "var(--primary)" }} />
                <span>Remember me</span>
              </label>
            </div>

            <PrimaryButton
              type="submit"
              loading={isLoading}
              style={{ width: "100%", height: "44px" }}
            >
              {isLoading ? "Memverifikasi..." : "Masuk ke Akun"}
            </PrimaryButton>
          </form>
        </div>
      </div>
    </div>
  );
}

// ==========================================================================
// HELPER STATUS PEMBAYARAN TRANSAKSI
// ==========================================================================
function getPaymentStatusVariant(status) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "berhasil") return "success";
  if (normalized === "gagal") return "danger";
  return "warning";
}

// ==========================================================================
// KOMPONEN: DASHBOARD ADMIN
// ==========================================================================
function AdminDashboardView({
  currentUser,
  dashboardData,
  loading,
  error,
  onRefresh,
  onNavigate,
}) {
  const ringkasan = dashboardData?.ringkasan || {};
  const modulStatus = dashboardData?.modul_status || {};
  const stokMenipisList = dashboardData?.barang_stok_menipis || [];
  const transaksiTerbaru = dashboardData?.transaksi_terbaru || [];

  const totalPenjualan =
    ringkasan.total_penjualan ?? ringkasan.total_pendapatan ?? 0;
  const totalTransaksiBerhasil =
    ringkasan.total_transaksi_berhasil ?? ringkasan.total_transaksi ?? 0;

  return (
    <div>
      <PageHeader
        eyebrow="DASHBOARD ADMINISTRATOR"
        title={`Selamat datang, ${
          dashboardData?.admin?.nama || currentUser?.name || "Admin"
        }!`}
        subtitle="Pantau ringkasan penjualan, inventaris barang, dan transaksi terbaru warung Anda langsung dari MySQL."
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={onRefresh}
            >
              Segarkan Data
            </SecondaryButton>
            <PrimaryButton
              icon={Plus}
              onClick={() => onNavigate("/admin/barang")}
            >
              Kelola Barang
            </PrimaryButton>
          </>
        }
      />

      {error && (
        <div className="notice-box error">
          <span>{error}</span>
        </div>
      )}

      {/* Quick Actions & Status Ketersediaan Modul */}
      <div className="quick-nav-bar">
        <button
          type="button"
          className="quick-nav-chip"
          onClick={() => onNavigate("/admin/barang")}
        >
          <Package size={15} color="var(--primary)" />
          <span>Kelola Barang</span>
        </button>
        <button
          type="button"
          className="quick-nav-chip"
          onClick={() => onNavigate("/admin/pengeluaran")}
        >
          <ArrowDownCircle size={15} color="var(--primary)" />
          <span>Catat Pengeluaran</span>
          <StatusBadge
            variant={modulStatus.pengeluaran ? "success" : "neutral"}
            showDot={false}
          >
            {modulStatus.pengeluaran ? "Aktif" : "Siap"}
          </StatusBadge>
        </button>
        <button
          type="button"
          className="quick-nav-chip"
          onClick={() => onNavigate("/admin/laporan")}
        >
          <BarChart3 size={15} color="var(--primary)" />
          <span>Lihat Laporan</span>
          <StatusBadge
            variant={modulStatus.laporan ? "success" : "neutral"}
            showDot={false}
          >
            {modulStatus.laporan ? "Aktif" : "Siap"}
          </StatusBadge>
        </button>
      </div>

      {/* 4 Kartu Statistik Utama */}
      <div className="stats-grid">
        <StatisticCard
          title="Total Penjualan"
          value={formatRupiah(totalPenjualan)}
          note="Akumulasi transaksi berstatus berhasil"
          icon={Wallet}
          variant="green"
        />
        <StatisticCard
          title="Total Transaksi Berhasil"
          value={totalTransaksiBerhasil}
          note="Transaksi berhasil di database MySQL"
          icon={ReceiptText}
          variant="blue"
        />
        <StatisticCard
          title="Total Barang"
          value={`${ringkasan.total_jenis_barang ?? 0} jenis`}
          note={`${ringkasan.total_stok_barang ?? 0} unit total stok fisik`}
          icon={Layers}
          variant="green"
        />
        <StatisticCard
          title="Stok Menipis"
          value={ringkasan.stok_menipis_count ?? 0}
          note="Barang dengan stok ≤ 5 unit"
          icon={AlertTriangle}
          variant="orange"
        />
      </div>

      {/* Ringkasan Stok Menipis */}
      <div className="table-card">
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Ringkasan Stok &amp; Barang yang Perlu Diperhatikan</h2>
            <p>Daftar barang dengan sisa stok ≤ 5 unit di database MySQL.</p>
          </div>
          <SecondaryButton onClick={() => onNavigate("/admin/barang")}>
            Buka Inventaris
          </SecondaryButton>
        </div>

        {stokMenipisList.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama Barang</th>
                  <th>Kategori</th>
                  <th>Harga Beli</th>
                  <th>Harga Jual</th>
                  <th>Sisa Stok</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {stokMenipisList.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <span className="product-code-badge">
                        {item.kode_barang}
                      </span>
                    </td>
                    <td className="product-name-cell">{item.nama_barang}</td>
                    <td>
                      <span className="category-pill">
                        {item.kategori || "Umum"}
                      </span>
                    </td>
                    <td>{formatRupiah(item.harga_beli)}</td>
                    <td className="price-selling">
                      {formatRupiah(item.harga_jual)}
                    </td>
                    <td>
                      <span
                        className={`stock-badge ${
                          Number(item.stok) === 0 ? "empty" : "low"
                        }`}
                      >
                        {item.stok} unit
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="action-edit-btn"
                        onClick={() => onNavigate("/admin/barang")}
                      >
                        Restock
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-empty-state">
            <CheckCircle2
              size={28}
              color="var(--success)"
              style={{ margin: "0 auto 8px" }}
            />
            <h3>Persediaan Barang Aman</h3>
            <p>Seluruh produk memiliki stok di atas 5 unit.</p>
          </div>
        )}
      </div>

      {/* Tabel Transaksi Terbaru */}
      <div className="table-card">
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Transaksi Terbaru</h2>
            <p>Aktivitas penjualan terakhir yang tercatat di tabel transaksi MySQL.</p>
          </div>
        </div>

        {transaksiTerbaru.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kode Transaksi</th>
                  <th>Kasir</th>
                  <th>Total</th>
                  <th>Metode Pembayaran</th>
                  <th>Status Pembayaran</th>
                  <th>Tanggal Transaksi</th>
                </tr>
              </thead>
              <tbody>
                {transaksiTerbaru.map((trx) => {
                  const kode = trx.kode_transaksi || trx.no_transaksi || "-";
                  const totalNominal = trx.total ?? trx.total_harga ?? 0;
                  const tanggal = trx.tanggal_transaksi || trx.created_at;
                  const status = trx.status_pembayaran || "berhasil";

                  return (
                    <tr key={trx.id}>
                      <td>
                        <span className="product-code-badge">{kode}</span>
                      </td>
                      <td>{trx.nama_kasir || "Kasir"}</td>
                      <td className="price-selling">
                        {formatRupiah(totalNominal)}
                      </td>
                      <td>
                        <span
                          className="category-pill"
                          style={{ textTransform: "uppercase" }}
                        >
                          {trx.metode_pembayaran || "tunai"}
                        </span>
                      </td>
                      <td>
                        <StatusBadge variant={getPaymentStatusVariant(status)}>
                          {status}
                        </StatusBadge>
                      </td>
                      <td
                        style={{
                          fontSize: "12px",
                          color: "var(--text-muted)",
                        }}
                      >
                        {tanggal
                          ? new Date(tanggal).toLocaleString("id-ID")
                          : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-empty-state">
            <h3>Belum Ada Transaksi</h3>
            <p>Transaksi yang diproses kasir akan tampil secara otomatis di sini.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ==========================================================================
// KOMPONEN: DASHBOARD KASIR
// ==========================================================================
function KasirDashboardView({
  currentUser,
  dashboardData,
  loading,
  error,
  onRefresh,
  onStartTransaction,
}) {
  const [kataKunci, setKataKunci] = useState("");
  const kasirInfo = dashboardData?.kasir || currentUser || {};
  const ringkasan = dashboardData?.ringkasan_hari_ini || {};
  const barangTersedia = dashboardData?.barang_tersedia || [];
  const riwayatKasir = dashboardData?.riwayat_transaksi || [];

  const totalTrx = Number(
    ringkasan.total_transaksi_berhasil ?? ringkasan.total_transaksi ?? 0
  );
  const totalPenjualan = Number(
    ringkasan.total_penjualan_hari_ini ?? ringkasan.total_kas_diterima ?? 0
  );
  const rataRata =
    ringkasan.rata_rata_transaksi !== undefined
      ? Number(ringkasan.rata_rata_transaksi)
      : totalTrx > 0
      ? Math.round(totalPenjualan / totalTrx)
      : 0;

  const barangTersaring = barangTersedia.filter((item) =>
    `${item.kode_barang} ${item.nama_barang} ${item.kategori || ""}`
      .toLowerCase()
      .includes(kataKunci.toLowerCase())
  );

  return (
    <div>
      <PageHeader
        eyebrow="TERMINAL KASIR WARUNG RUKENZA"
        title={`Halo, ${kasirInfo.nama || currentUser?.name || "Kasir"}!`}
        subtitle={`Akun Kasir (@${
          kasirInfo.username || currentUser?.username || "kasir"
        }) — Siap melayani pelanggan hari ini.`}
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={onRefresh}
            >
              Segarkan
            </SecondaryButton>
            <PrimaryButton icon={ShoppingCart} onClick={onStartTransaction}>
              Buat Transaksi Baru
            </PrimaryButton>
          </>
        }
      />

      {error && (
        <div className="notice-box error">
          <span>{error}</span>
        </div>
      )}

      {/* 3 Kartu Statistik Utama Kasir */}
      <div className="stats-grid cols-3">
        <StatisticCard
          title="Total Penjualan Hari Ini"
          value={formatRupiah(totalPenjualan)}
          note="Transaksi berhasil hari ini"
          icon={Wallet}
          variant="green"
        />
        <StatisticCard
          title="Jumlah Transaksi Hari Ini"
          value={totalTrx}
          note="Struk belanja berhasil diproses"
          icon={ReceiptText}
          variant="blue"
        />
        <StatisticCard
          title="Rata-rata Transaksi"
          value={formatRupiah(rataRata)}
          note="Nilai rata-rata per transaksi"
          icon={BarChart3}
          variant="green"
        />
      </div>

      {/* Daftar Barang Tersedia (Tanpa Harga Beli) */}
      <div className="table-card">
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Daftar Barang Tersedia ({barangTersedia.length} Produk)</h2>
            <p>
              Katalog produk dengan stok &gt; 0 untuk pemeriksaan harga jual di
              kasir.
            </p>
          </div>
        </div>

        <div className="table-toolbar">
          <SearchInput
            value={kataKunci}
            onChange={setKataKunci}
            placeholder="Cari kode, nama barang, atau kategori..."
          />
          <span className="table-count-text">
            Menampilkan {barangTersaring.length} dari {barangTersedia.length}{" "}
            produk
          </span>
        </div>

        {barangTersaring.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kode Barang</th>
                  <th>Nama Barang</th>
                  <th>Kategori</th>
                  <th>Harga Jual</th>
                  <th>Stok Tersedia</th>
                </tr>
              </thead>
              <tbody>
                {barangTersaring.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <span className="product-code-badge">
                        {item.kode_barang}
                      </span>
                    </td>
                    <td className="product-name-cell">{item.nama_barang}</td>
                    <td>
                      <span className="category-pill">
                        {item.kategori || "Umum"}
                      </span>
                    </td>
                    <td className="price-selling">
                      {formatRupiah(item.harga_jual)}
                    </td>
                    <td>
                      <span
                        className={`stock-badge ${
                          Number(item.stok) <= 5 ? "low" : ""
                        }`}
                      >
                        {item.stok} unit
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-empty-state">
            <h3>Barang Tidak Ditemukan</h3>
            <p>Tidak ada barang tersedia yang cocok dengan pencarian Anda.</p>
          </div>
        )}
      </div>

      {/* Riwayat Transaksi Kasir */}
      <div className="table-card">
        <div className="table-header-bar">
          <div className="table-title-area">
            <h2>Riwayat Transaksi Terbaru Milik Anda</h2>
            <p>Daftar transaksi terakhir yang diproses oleh akun kasir ini.</p>
          </div>
          <PrimaryButton icon={Plus} onClick={onStartTransaction}>
            Buat Transaksi Baru
          </PrimaryButton>
        </div>

        {riwayatKasir.length > 0 ? (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kode Transaksi</th>
                  <th>Total</th>
                  <th>Metode Pembayaran</th>
                  <th>Status Pembayaran</th>
                  <th>Tanggal Transaksi</th>
                </tr>
              </thead>
              <tbody>
                {riwayatKasir.map((trx) => {
                  const kode = trx.kode_transaksi || trx.no_transaksi || "-";
                  const totalNominal = trx.total ?? trx.total_harga ?? 0;
                  const tanggal = trx.tanggal_transaksi || trx.created_at;
                  const status = trx.status_pembayaran || "berhasil";

                  return (
                    <tr key={trx.id}>
                      <td>
                        <span className="product-code-badge">{kode}</span>
                      </td>
                      <td className="price-selling">
                        {formatRupiah(totalNominal)}
                      </td>
                      <td>
                        <span
                          className="category-pill"
                          style={{ textTransform: "uppercase" }}
                        >
                          {trx.metode_pembayaran || "tunai"}
                        </span>
                      </td>
                      <td>
                        <StatusBadge variant={getPaymentStatusVariant(status)}>
                          {status}
                        </StatusBadge>
                      </td>
                      <td
                        style={{
                          fontSize: "12px",
                          color: "var(--text-muted)",
                        }}
                      >
                        {tanggal
                          ? new Date(tanggal).toLocaleString("id-ID")
                          : "-"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-empty-state">
            <h3>Belum Ada Transaksi</h3>
            <p>
              Klik tombol &quot;Buat Transaksi Baru&quot; untuk mulai melayani
              pelanggan.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ==========================================================================
// KOMPONEN: KELOLA BARANG (MANAJEMEN INVENTARIS ADMINISTRATOR)
// ==========================================================================
function KelolaBarangView({
  barang,
  totalSemuaBarang,
  jumlahBarangTersedia,
  totalStok,
  stokMenipis,
  barangStokMenipisList = [],
  pencarian,
  loading,
  error,
  onPencarianChange,
  onBukaTambah,
  onBukaEdit,
  onHapusBarang,
  onRefresh,
}) {
  const [filterKategori, setFilterKategori] = useState("ALL");
  const [filterStok, setFilterStok] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 8;

  // Daftar kategori unik dari data barang di MySQL
  const kategoriOptions = Array.from(
    new Set(
      barang
        .map((item) => (item.kategori || "").trim())
        .filter((kat) => Boolean(kat))
    )
  ).sort((a, b) => a.localeCompare(b, "id-ID"));

  // Filter barang berdasarkan pencarian (nama/kode/kategori), dropdown kategori, dan status stok
  const filteredBarang = barang.filter((item) => {
    const query = (pencarian || "").trim().toLowerCase();
    const matchQuery =
      !query ||
      `${item.kode_barang} ${item.nama_barang} ${item.kategori || ""}`
        .toLowerCase()
        .includes(query);

    const itemKat = (item.kategori || "").trim() || "Umum";
    const matchKategori =
      filterKategori === "ALL" ||
      itemKat.toLowerCase() === filterKategori.toLowerCase();

    const stokNum = Number(item.stok || 0);
    let matchStok = true;
    if (filterStok === "TERSEDIA") {
      matchStok = stokNum > 5;
    } else if (filterStok === "MENIPIS") {
      matchStok = stokNum > 0 && stokNum <= 5;
    } else if (filterStok === "HABIS") {
      matchStok = stokNum === 0;
    } else if (filterStok === "PERLU_RESTOCK") {
      matchStok = stokNum <= 5;
    }

    return matchQuery && matchKategori && matchStok;
  });

  const totalPages = Math.max(1, Math.ceil(filteredBarang.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedBarang = filteredBarang.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  return (
    <div>
      <PageHeader
        eyebrow="MANAJEMEN INVENTARIS"
        title="Kelola Barang"
        subtitle="Kelola produk, kode barang, kategori, harga beli, harga jual, dan persediaan stok Warung Rukenza."
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loading}
              onClick={onRefresh}
            >
              Muat Ulang
            </SecondaryButton>
            <PrimaryButton icon={Plus} onClick={onBukaTambah}>
              Tambah Barang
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

      {/* Peringatan Otomatis Jika Ada Barang dengan Stok Menipis / Habis */}
      {barangStokMenipisList.length > 0 && (
        <div
          className="notice-box warning"
          style={{
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <AlertTriangle size={19} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong style={{ display: "block", fontSize: "13.5px" }}>
                Peringatan Stok Barang Menipis ({barangStokMenipisList.length}{" "}
                Produk Perlu Restock)
              </strong>
              <span style={{ fontSize: "12.5px" }}>
                Produk berikut memiliki stok ≤ 5 unit:{" "}
                {barangStokMenipisList
                  .slice(0, 5)
                  .map(
                    (b) =>
                      `${b.nama_barang} (${b.kode_barang}: ${b.stok} unit)`
                  )
                  .join(", ")}
                {barangStokMenipisList.length > 5
                  ? `, dan ${barangStokMenipisList.length - 5} lainnya.`
                  : "."}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="action-edit-btn"
            style={{ background: "#FFFFFF" }}
            onClick={() => {
              setFilterStok(
                filterStok === "PERLU_RESTOCK" ? "ALL" : "PERLU_RESTOCK"
              );
              setCurrentPage(1);
            }}
          >
            {filterStok === "PERLU_RESTOCK"
              ? "Tampilkan Semua Barang"
              : "Filter Barang Stok Menipis"}
          </button>
        </div>
      )}

      {/* 3 Kartu Statistik Inventaris */}
      <div className="stats-grid cols-3">
        <StatisticCard
          title="Total Barang"
          value={`${totalSemuaBarang} jenis`}
          note="Produk terdaftar di database MySQL"
          icon={Package}
          variant="green"
        />
        <StatisticCard
          title="Barang Tersedia"
          value={`${jumlahBarangTersedia} produk`}
          note={`Total akumulasi ${totalStok.toLocaleString("id-ID")} unit stok`}
          icon={Layers}
          variant="blue"
        />
        <StatisticCard
          title="Barang Stok Menipis"
          value={`${stokMenipis} produk`}
          note="Stok tersisa ≤ 5 unit (perlu restock)"
          icon={AlertTriangle}
          variant="orange"
        />
      </div>

      {/* Tabel Data Barang */}
      <div className="table-card">
        <div className="table-toolbar">
          <div className="table-filters" style={{ flex: 1 }}>
            <SearchInput
              value={pencarian}
              onChange={(val) => {
                onPencarianChange(val);
                setCurrentPage(1);
              }}
              placeholder="Cari nama barang atau kode barang..."
            />

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 165 }}
              value={filterKategori}
              onChange={(e) => {
                setFilterKategori(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Kategori Barang"
            >
              <option value="ALL">Semua Kategori</option>
              {kategoriOptions.map((kat) => (
                <option key={kat} value={kat}>
                  {kat}
                </option>
              ))}
            </select>

            <select
              className="form-select-field"
              style={{ width: "auto", height: 40, minWidth: 185 }}
              value={filterStok}
              onChange={(e) => {
                setFilterStok(e.target.value);
                setCurrentPage(1);
              }}
              aria-label="Filter Status Stok"
            >
              <option value="ALL">Semua Status Stok</option>
              <option value="TERSEDIA">Tersedia (&gt; 5 unit)</option>
              <option value="MENIPIS">Stok Menipis (1–5 unit)</option>
              <option value="HABIS">Stok Habis (0 unit)</option>
              <option value="PERLU_RESTOCK">Perlu Restock (≤ 5 unit)</option>
            </select>

            {(pencarian ||
              filterKategori !== "ALL" ||
              filterStok !== "ALL") && (
              <SecondaryButton
                style={{ height: 40, padding: "0 12px", fontSize: "12.5px" }}
                onClick={() => {
                  onPencarianChange("");
                  setFilterKategori("ALL");
                  setFilterStok("ALL");
                  setCurrentPage(1);
                }}
              >
                Reset
              </SecondaryButton>
            )}
          </div>

          <span className="table-count-text">
            Menampilkan {filteredBarang.length} dari {totalSemuaBarang} barang
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nama Barang</th>
                <th>Kode Barang</th>
                <th>Kategori</th>
                <th>Harga Beli</th>
                <th>Harga Jual</th>
                <th>Stok</th>
                <th style={{ textAlign: "right" }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    Memuat data barang dari server MySQL...
                  </td>
                </tr>
              ) : paginatedBarang.length === 0 ? (
                <tr>
                  <td colSpan="7" className="table-empty-state">
                    {pencarian ||
                    filterKategori !== "ALL" ||
                    filterStok !== "ALL"
                      ? "Tidak ada barang yang cocok dengan kriteria pencarian/filter."
                      : "Belum ada data barang di database."}
                  </td>
                </tr>
              ) : (
                paginatedBarang.map((item) => {
                  const stokNum = Number(item.stok || 0);
                  const isOut = stokNum === 0;
                  const isLow = stokNum > 0 && stokNum <= 5;

                  return (
                    <tr key={item.id}>
                      <td className="product-name-cell">{item.nama_barang}</td>
                      <td>
                        <span className="product-code-badge">
                          {item.kode_barang}
                        </span>
                      </td>
                      <td>
                        <span className="category-pill">
                          {item.kategori || "Umum"}
                        </span>
                      </td>
                      <td style={{ color: "var(--text-muted)" }}>
                        {formatRupiah(item.harga_beli)}
                      </td>
                      <td className="price-selling">
                        {formatRupiah(item.harga_jual)}
                      </td>
                      <td>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <span
                            className={`stock-badge ${
                              isOut ? "empty" : isLow ? "low" : ""
                            }`}
                          >
                            {stokNum} unit
                          </span>
                          {isOut && (
                            <StatusBadge variant="danger">Habis</StatusBadge>
                          )}
                          {isLow && (
                            <StatusBadge variant="warning">Menipis</StatusBadge>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div
                          className="table-actions"
                          style={{ justifyContent: "flex-end" }}
                        >
                          <button
                            type="button"
                            className="action-edit-btn"
                            onClick={() => onBukaEdit(item)}
                            title={`Edit ${item.nama_barang}`}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="action-delete-btn"
                            onClick={() => onHapusBarang(item)}
                            title={`Hapus ${item.nama_barang}`}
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
          totalItems={filteredBarang.length}
          pageSize={PAGE_SIZE}
          onPageChange={(page) => setCurrentPage(page)}
        />
      </div>
    </div>
  );
}

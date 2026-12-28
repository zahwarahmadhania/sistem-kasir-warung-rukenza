import { useCallback, useEffect, useState } from "react";
import {
  UserCheck,
  Users,
  Server,
  CreditCard,
  Save,
  KeyRound,
  Plus,
  Pencil,
  Power,
  LogOut,
  RefreshCw,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Info,
} from "lucide-react";
import {
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
  Modal,
  ConfirmationDialog,
  LoadingState,
} from "../ui";
import { settingsService } from "../../services/settingsService";

const ADMIN_TABS = [
  { id: "akun", label: "Akun Admin", icon: ShieldCheck },
  { id: "pengguna", label: "Manajemen Kasir", icon: Users },
  { id: "sistem", label: "Informasi Sistem", icon: Server },
  { id: "pembayaran", label: "Informasi Pembayaran", icon: CreditCard },
];

export default function PengaturanView({
  currentUser,
  token,
  onShowToast,
  onLogout,
  onUserUpdated,
}) {
  const userRole = currentUser?.role || "kasir";
  const isAdmin = userRole === "admin";

  const [activeTab, setActiveTab] = useState("akun");
  const [initialLoading, setInitialLoading] = useState(true);
  const [pageError, setPageError] = useState("");

  // 1. State Akun Pribadi (Admin & Kasir)
  const [akunForm, setAkunForm] = useState({
    nama: currentUser?.name || "",
    username: currentUser?.username || "",
    role: currentUser?.role || "kasir",
  });
  const [akunErrors, setAkunErrors] = useState({});
  const [savingAkun, setSavingAkun] = useState(false);

  // State Ubah Password Sendiri
  const [pwdForm, setPwdForm] = useState({
    password_lama: "",
    password_baru: "",
    konfirmasi_password: "",
  });
  const [pwdErrors, setPwdErrors] = useState({});
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);

  // 3. State Manajemen Pengguna Kasir (Admin)
  const [kasirList, setKasirList] = useState([]);
  const [loadingKasir, setLoadingKasir] = useState(false);

  // Modal Tambah / Edit Kasir
  const [kasirModalOpen, setKasirModalOpen] = useState(false);
  const [editingKasir, setEditingKasir] = useState(null);
  const [kasirForm, setKasirForm] = useState({
    nama: "",
    username: "",
    password: "",
  });
  const [kasirFormErrors, setKasirFormErrors] = useState({});
  const [kasirModalError, setKasirModalError] = useState("");
  const [savingKasir, setSavingKasir] = useState(false);

  // Modal Reset Password Kasir
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPasswordValue, setResetPasswordValue] = useState("");
  const [resetPasswordError, setResetPasswordError] = useState("");
  const [savingResetPwd, setSavingResetPwd] = useState(false);

  // Konfirmasi Aktif / Nonaktif Kasir & Konfirmasi Logout
  const [statusTarget, setStatusTarget] = useState(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  // 4 & 5. State Informasi Sistem & Pembayaran (Admin)
  const [systemInfo, setSystemInfo] = useState(null);
  const [paymentInfo, setPaymentInfo] = useState(null);

  const loadAllSettings = useCallback(async () => {
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) {
      setInitialLoading(false);
      return;
    }

    setInitialLoading(true);
    setPageError("");

    try {
      const ownRes = await settingsService.getOwnAccount(activeToken);
      if (ownRes?.data) {
        setAkunForm({
          nama: ownRes.data.nama || "",
          username: ownRes.data.username || "",
          role: ownRes.data.role || userRole,
        });
      }

      if (isAdmin) {
        const [kasirRes, sysRes, payRes] = await Promise.all([
          settingsService.getKasirUsers(activeToken),
          settingsService.getSystemInfo(activeToken),
          settingsService.getPaymentInfo(activeToken),
        ]);

        setKasirList(Array.isArray(kasirRes?.data) ? kasirRes.data : []);
        setSystemInfo(sysRes?.data || null);
        setPaymentInfo(payRes?.data || null);
      }
    } catch (err) {
      setPageError(
        err.message || "Gagal memuat data pengaturan dari server MySQL."
      );
    } finally {
      setInitialLoading(false);
    }
  }, [token, isAdmin, userRole]);

  useEffect(() => {
    let active = true;
    async function init() {
      const activeToken = token || sessionStorage.getItem("token");
      if (!activeToken) {
        if (active) setInitialLoading(false);
        return;
      }

      try {
        const ownRes = await settingsService.getOwnAccount(activeToken);
        if (!active) return;

        if (ownRes?.data) {
          setAkunForm({
            nama: ownRes.data.nama || "",
            username: ownRes.data.username || "",
            role: ownRes.data.role || userRole,
          });
        }

        if (isAdmin) {
          const [kasirRes, sysRes, payRes] = await Promise.all([
            settingsService.getKasirUsers(activeToken),
            settingsService.getSystemInfo(activeToken),
            settingsService.getPaymentInfo(activeToken),
          ]);
          if (!active) return;

          setKasirList(Array.isArray(kasirRes?.data) ? kasirRes.data : []);
          setSystemInfo(sysRes?.data || null);
          setPaymentInfo(payRes?.data || null);
        }
        setPageError("");
      } catch (err) {
        if (!active) return;
        setPageError(
          err.message || "Gagal memuat data pengaturan dari server MySQL."
        );
      } finally {
        if (active) setInitialLoading(false);
      }
    }

    init();
    return () => {
      active = false;
    };
  }, [token, isAdmin, userRole]);

  async function refreshKasirList() {
    if (!isAdmin) return;
    const activeToken = token || sessionStorage.getItem("token");
    if (!activeToken) return;

    setLoadingKasir(true);
    try {
      const res = await settingsService.getKasirUsers(activeToken);
      setKasirList(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      onShowToast?.(err.message || "Gagal memuat daftar Kasir.", "error");
    } finally {
      setLoadingKasir(false);
    }
  }

  // ===========================================================================
  // HANDLER 1: AKUN PRIBADI & GANTI PASSWORD (ADMIN & KASIR)
  // ===========================================================================
  async function handleSubmitAkunPribadi(e) {
    e.preventDefault();
    const errs = {};
    const namaTrim = akunForm.nama.trim();
    const usernameTrim = akunForm.username.trim();

    if (!namaTrim || namaTrim.length < 2) {
      errs.nama = "Nama pengguna wajib diisi (minimal 2 karakter).";
    }

    if (isAdmin) {
      if (!usernameTrim) {
        errs.username = "Username wajib diisi.";
      } else if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(usernameTrim)) {
        errs.username =
          "Username 3–50 karakter (huruf, angka, titik, garis bawah, atau tanda hubung tanpa spasi).";
      }
    }

    setAkunErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const activeToken = token || sessionStorage.getItem("token");
    setSavingAkun(true);
    try {
      const payload = isAdmin
        ? { nama: namaTrim, username: usernameTrim }
        : { nama: namaTrim };

      const res = await settingsService.updateOwnAccount(payload, activeToken);
      if (res?.data) {
        setAkunForm({
          nama: res.data.nama,
          username: res.data.username,
          role: res.data.role,
        });
        onUserUpdated?.(res.data);
      }
      onShowToast?.(
        res.message || "Informasi akun berhasil disimpan.",
        "success"
      );
    } catch (err) {
      onShowToast?.(err.message || "Gagal memperbarui informasi akun.", "error");
    } finally {
      setSavingAkun(false);
    }
  }

  async function handleSubmitGantiPassword(e) {
    e.preventDefault();
    const errs = {};

    if (!pwdForm.password_lama) {
      errs.password_lama = "Password saat ini wajib diisi.";
    }
    if (!pwdForm.password_baru) {
      errs.password_baru = "Password baru wajib diisi.";
    } else if (pwdForm.password_baru.length < 6) {
      errs.password_baru = "Password baru minimal 6 karakter.";
    } else if (pwdForm.password_baru === pwdForm.password_lama) {
      errs.password_baru =
        "Password baru tidak boleh sama dengan password saat ini.";
    }

    if (pwdForm.konfirmasi_password !== pwdForm.password_baru) {
      errs.konfirmasi_password = "Konfirmasi password baru tidak cocok.";
    }

    setPwdErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const activeToken = token || sessionStorage.getItem("token");
    setSavingPwd(true);
    try {
      const res = await settingsService.changeOwnPassword(pwdForm, activeToken);
      setPwdForm({
        password_lama: "",
        password_baru: "",
        konfirmasi_password: "",
      });
      setPwdErrors({});
      onShowToast?.(
        res.message || "Password Anda berhasil diperbarui.",
        "success"
      );
    } catch (err) {
      onShowToast?.(err.message || "Gagal memperbarui password.", "error");
    } finally {
      setSavingPwd(false);
    }
  }

  // ===========================================================================
  // HANDLER 3: MANAJEMEN PENGGUNA KASIR (ADMIN ONLY)
  // ===========================================================================
  function openCreateKasirModal() {
    setEditingKasir(null);
    setKasirForm({ nama: "", username: "", password: "" });
    setKasirFormErrors({});
    setKasirModalError("");
    setKasirModalOpen(true);
  }

  function openEditKasirModal(kasir) {
    setEditingKasir(kasir);
    setKasirForm({
      nama: kasir.nama || "",
      username: kasir.username || "",
      password: "",
    });
    setKasirFormErrors({});
    setKasirModalError("");
    setKasirModalOpen(true);
  }

  async function handleSubmitKasirModal(e) {
    e.preventDefault();
    setKasirModalError("");

    const errs = {};
    const namaTrim = kasirForm.nama.trim();
    const usernameTrim = kasirForm.username.trim();

    if (!namaTrim || namaTrim.length < 2) {
      errs.nama = "Nama Kasir wajib diisi (minimal 2 karakter).";
    }
    if (!usernameTrim) {
      errs.username = "Username Kasir wajib diisi.";
    } else if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(usernameTrim)) {
      errs.username =
        "Username harus 3–50 karakter tanpa spasi (huruf, angka, ., _, -).";
    }

    if (!editingKasir) {
      if (!kasirForm.password) {
        errs.password = "Password awal Kasir wajib diisi.";
      } else if (kasirForm.password.length < 6) {
        errs.password = "Password minimal 6 karakter.";
      }
    }

    setKasirFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const activeToken = token || sessionStorage.getItem("token");
    setSavingKasir(true);
    try {
      const res = editingKasir
        ? await settingsService.updateKasirUser(
            editingKasir.id,
            { nama: namaTrim, username: usernameTrim },
            activeToken
          )
        : await settingsService.createKasirUser(
            {
              nama: namaTrim,
              username: usernameTrim,
              password: kasirForm.password,
            },
            activeToken
          );

      setKasirModalOpen(false);
      onShowToast?.(
        res.message ||
          (editingKasir
            ? "Data Kasir berhasil diperbarui."
            : "Akun Kasir baru berhasil ditambahkan."),
        "success"
      );
      await refreshKasirList();
    } catch (err) {
      const msg = err.message || "Gagal menyimpan data Kasir.";
      setKasirModalError(msg);
      onShowToast?.(msg, "error");
    } finally {
      setSavingKasir(false);
    }
  }

  async function handleConfirmToggleStatus() {
    if (!statusTarget) return;
    const activeToken = token || sessionStorage.getItem("token");
    setTogglingStatus(true);
    try {
      const nextStatus = !statusTarget.is_active;
      const res = await settingsService.toggleKasirStatus(
        statusTarget.id,
        nextStatus,
        activeToken
      );
      onShowToast?.(
        res.message || "Status akun Kasir berhasil diperbarui.",
        "success"
      );
      setStatusTarget(null);
      await refreshKasirList();
    } catch (err) {
      onShowToast?.(
        err.message || "Gagal mengubah status akun Kasir.",
        "error"
      );
    } finally {
      setTogglingStatus(false);
    }
  }

  async function handleSubmitResetPassword(e) {
    e.preventDefault();
    if (!resetTarget) return;

    if (!resetPasswordValue || resetPasswordValue.length < 6) {
      setResetPasswordError("Password baru Kasir minimal 6 karakter.");
      return;
    }

    const activeToken = token || sessionStorage.getItem("token");
    setSavingResetPwd(true);
    try {
      const res = await settingsService.resetKasirPassword(
        resetTarget.id,
        resetPasswordValue,
        activeToken
      );
      onShowToast?.(
        res.message || `Password Kasir "${resetTarget.nama}" berhasil direset.`,
        "success"
      );
      setResetTarget(null);
      setResetPasswordValue("");
      setResetPasswordError("");
    } catch (err) {
      setResetPasswordError(err.message || "Gagal mengatur ulang password.");
    } finally {
      setSavingResetPwd(false);
    }
  }

  // Sub-section form Akun Pribadi & Password (dipakai Admin di Tab Akun maupun Kasir di halaman utama)
  function renderPersonalAccountSection() {
    return (
      <div className="settings-two-col-grid">
        {/* Kartu Profil Akun Sendiri */}
        <div className="table-card" style={{ padding: "22px 24px", marginBottom: 0 }}>
          <div style={{ marginBottom: "18px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
              <h2 style={{ fontSize: "16px", fontWeight: 800 }}>
                Informasi Akun {isAdmin ? "Administrator" : "Kasir"}
              </h2>
              <StatusBadge variant="success">
                {isAdmin ? "Role: Admin" : "Role: Kasir"}
              </StatusBadge>
            </div>
            <p style={{ fontSize: "12.5px", color: "var(--text-muted)", marginTop: "4px" }}>
              {isAdmin
                ? "Perbarui nama tampilan dan username akun Administrator Anda."
                : "Anda dapat memperbarui nama tampilan akun Kasir milik Anda sendiri."}
            </p>
          </div>

          <form onSubmit={handleSubmitAkunPribadi} noValidate>
            <div className="form-group-item">
              <label htmlFor="akun-nama">
                Nama Pengguna <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="akun-nama"
                type="text"
                maxLength={100}
                className={`form-input-field ${akunErrors.nama ? "error" : ""}`}
                value={akunForm.nama}
                onChange={(e) => {
                  setAkunForm((prev) => ({ ...prev, nama: e.target.value }));
                  if (akunErrors.nama) {
                    setAkunErrors((prev) => ({ ...prev, nama: null }));
                  }
                }}
                placeholder="Masukkan nama lengkap Anda"
                required
              />
              {akunErrors.nama && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{akunErrors.nama}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="akun-username">Username</label>
              <input
                id="akun-username"
                type="text"
                maxLength={50}
                disabled={!isAdmin}
                className={`form-input-field ${
                  akunErrors.username ? "error" : ""
                }`}
                style={
                  !isAdmin
                    ? { background: "var(--bg-main)", color: "var(--text-muted)" }
                    : undefined
                }
                value={akunForm.username}
                onChange={(e) => {
                  if (!isAdmin) return;
                  setAkunForm((prev) => ({
                    ...prev,
                    username: e.target.value,
                  }));
                  if (akunErrors.username) {
                    setAkunErrors((prev) => ({ ...prev, username: null }));
                  }
                }}
              />
              {!isAdmin && (
                <span style={{ fontSize: "11.5px", color: "var(--text-muted)", display: "block", marginTop: "4px" }}>
                  Username Kasir dikelola oleh Administrator.
                </span>
              )}
              {akunErrors.username && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{akunErrors.username}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="akun-role">Peran / Role Akses</label>
              <input
                id="akun-role"
                type="text"
                className="form-input-field"
                style={{ background: "var(--bg-main)", color: "var(--text-muted)" }}
                value={isAdmin ? "Administrator (Akses Penuh)" : "Kasir (Akses POS & Riwayat Pribadi)"}
                disabled
              />
            </div>

            <PrimaryButton type="submit" icon={Save} loading={savingAkun}>
              Simpan Perubahan
            </PrimaryButton>
          </form>
        </div>

        {/* Kartu Ubah Password Sendiri */}
        <div className="table-card" style={{ padding: "22px 24px", marginBottom: 0 }}>
          <div style={{ marginBottom: "18px" }}>
            <h2 style={{ fontSize: "16px", fontWeight: 800 }}>
              Ubah Password Akun
            </h2>
            <p style={{ fontSize: "12.5px", color: "var(--text-muted)", marginTop: "4px" }}>
              Masukkan password saat ini terlebih dahulu untuk keamanan sebelum menetapkan password baru.
            </p>
          </div>

          <form onSubmit={handleSubmitGantiPassword} noValidate>
            <div className="form-group-item">
              <label htmlFor="pwd-current">
                Password Saat Ini <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="pwd-current"
                type={showPasswords ? "text" : "password"}
                className={`form-input-field ${
                  pwdErrors.password_lama ? "error" : ""
                }`}
                placeholder="Masukkan password saat ini"
                value={pwdForm.password_lama}
                onChange={(e) => {
                  setPwdForm((prev) => ({
                    ...prev,
                    password_lama: e.target.value,
                  }));
                  if (pwdErrors.password_lama) {
                    setPwdErrors((prev) => ({ ...prev, password_lama: null }));
                  }
                }}
              />
              {pwdErrors.password_lama && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{pwdErrors.password_lama}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="pwd-new">
                Password Baru <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="pwd-new"
                type={showPasswords ? "text" : "password"}
                className={`form-input-field ${
                  pwdErrors.password_baru ? "error" : ""
                }`}
                placeholder="Minimal 6 karakter"
                value={pwdForm.password_baru}
                onChange={(e) => {
                  setPwdForm((prev) => ({
                    ...prev,
                    password_baru: e.target.value,
                  }));
                  if (pwdErrors.password_baru) {
                    setPwdErrors((prev) => ({ ...prev, password_baru: null }));
                  }
                }}
              />
              {pwdErrors.password_baru && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{pwdErrors.password_baru}</span>
                </p>
              )}
            </div>

            <div className="form-group-item">
              <label htmlFor="pwd-confirm">
                Konfirmasi Password Baru{" "}
                <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="pwd-confirm"
                type={showPasswords ? "text" : "password"}
                className={`form-input-field ${
                  pwdErrors.konfirmasi_password ? "error" : ""
                }`}
                placeholder="Ketik ulang password baru"
                value={pwdForm.konfirmasi_password}
                onChange={(e) => {
                  setPwdForm((prev) => ({
                    ...prev,
                    konfirmasi_password: e.target.value,
                  }));
                  if (pwdErrors.konfirmasi_password) {
                    setPwdErrors((prev) => ({
                      ...prev,
                      konfirmasi_password: null,
                    }));
                  }
                }}
              />
              {pwdErrors.konfirmasi_password && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{pwdErrors.konfirmasi_password}</span>
                </p>
              )}
            </div>

            <div style={{ marginBottom: "16px" }}>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "12.5px",
                  color: "var(--text-muted)",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={showPasswords}
                  onChange={(e) => setShowPasswords(e.target.checked)}
                  style={{ accentColor: "var(--primary)" }}
                />
                <span>Tampilkan karakter password</span>
              </label>
            </div>

            <PrimaryButton type="submit" icon={KeyRound} loading={savingPwd}>
              Simpan Password Baru
            </PrimaryButton>
          </form>
        </div>
      </div>
    );
  }

  if (initialLoading) {
    return <LoadingState message="Memuat pengaturan dari database MySQL..." />;
  }

  // ===========================================================================
  // TAMPILAN KHUSUS KASIR (Hanya Akun Sendiri + Ubah Password + Logout)
  // ===========================================================================
  if (!isAdmin) {
    return (
      <div>
        <PageHeader
          eyebrow="PENGATURAN AKUN KASIR"
          title="Pengaturan Akun Saya"
          subtitle="Kelola profil nama tampilan, keamanan kata sandi, dan sesi login akun Kasir Anda."
          actions={
            <SecondaryButton
              icon={LogOut}
              style={{ color: "var(--danger)", borderColor: "rgba(220,82,82,0.3)" }}
              onClick={() => setConfirmLogoutOpen(true)}
            >
              Logout dari Aplikasi
            </SecondaryButton>
          }
        />

        {pageError && (
          <div className="notice-box error">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{pageError}</span>
          </div>
        )}

        {renderPersonalAccountSection()}

        <div
          className="table-card"
          style={{
            marginTop: "20px",
            padding: "18px 24px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div className="stat-icon green">
              <UserCheck size={18} />
            </div>
            <div>
              <strong style={{ fontSize: "14px", display: "block" }}>
                Sesi Terminal Kasir Aktif (@{akunForm.username})
              </strong>
              <span style={{ fontSize: "12.5px", color: "var(--text-muted)" }}>
                Akhiri sesi setelah jam tugas selesai untuk menjaga keamanan transaksi warung.
              </span>
            </div>
          </div>

          <button
            type="button"
            className="danger-btn"
            onClick={() => setConfirmLogoutOpen(true)}
          >
            <LogOut size={15} />
            <span>Logout Sekarang</span>
          </button>
        </div>

        <ConfirmationDialog
          isOpen={confirmLogoutOpen}
          title="Keluar dari Akun Kasir?"
          message="Sesi login Anda akan diakhiri dan Anda akan diarahkan kembali ke halaman Login."
          confirmLabel="Ya, Logout"
          cancelLabel="Batal"
          variant="danger"
          onCancel={() => setConfirmLogoutOpen(false)}
          onConfirm={() => {
            setConfirmLogoutOpen(false);
            onLogout?.();
          }}
        />
      </div>
    );
  }

  // ===========================================================================
  // TAMPILAN ADMINISTRATOR (4 Tab Pengaturan)
  // ===========================================================================
  return (
    <div>
      <PageHeader
        eyebrow="KONFIGURASI & MANAJEMEN SISTEM"
        title="Pengaturan Warung Rukenza"
        subtitle="Kelola keamanan akun Admin, manajemen akses Kasir, serta pantau status sistem dan pembayaran."
        actions={
          <SecondaryButton icon={RefreshCw} onClick={loadAllSettings}>
            Segarkan Data
          </SecondaryButton>
        }
      />

      {pageError && (
        <div className="notice-box error">
          <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{pageError}</span>
        </div>
      )}

      {/* Navigasi Tab Pengaturan Admin */}
      <div className="settings-tabs-bar" role="tablist">
        {ADMIN_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`settings-tab-btn ${active ? "active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: AKUN ADMIN */}
      {activeTab === "akun" && renderPersonalAccountSection()}

      {/* TAB 3: MANAJEMEN PENGGUNA KASIR */}
      {activeTab === "pengguna" && (
        <div className="table-card">
          <div className="table-header-bar">
            <div className="table-title-area">
              <h2>Manajemen Pengguna Kasir</h2>
              <p>
                Kelola akun Kasir warung. Penonaktifan akun menjaga riwayat
                transaksi lama tetap aman tanpa merusak relasi database.
              </p>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <SecondaryButton
                icon={RefreshCw}
                loading={loadingKasir}
                onClick={refreshKasirList}
              >
                Muat Ulang
              </SecondaryButton>
              <PrimaryButton icon={Plus} onClick={openCreateKasirModal}>
                Tambah Akun Kasir
              </PrimaryButton>
            </div>
          </div>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nama Kasir</th>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Riwayat Transaksi</th>
                  <th>Status Akun</th>
                  <th style={{ textAlign: "right" }}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {kasirList.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="table-empty-state">
                      <h3>Belum Ada Akun Kasir</h3>
                      <p>
                        Klik tombol &quot;Tambah Akun Kasir&quot; untuk membuat
                        akun petugas kasir baru.
                      </p>
                    </td>
                  </tr>
                ) : (
                  kasirList.map((kasir) => (
                    <tr key={kasir.id}>
                      <td className="product-name-cell">{kasir.nama}</td>
                      <td>
                        <span className="product-code-badge">
                          @{kasir.username}
                        </span>
                      </td>
                      <td>
                        <span className="category-pill">Kasir</span>
                      </td>
                      <td>{kasir.total_transaksi ?? 0} transaksi</td>
                      <td>
                        <StatusBadge
                          variant={kasir.is_active ? "success" : "danger"}
                        >
                          {kasir.is_active ? "Aktif" : "Nonaktif"}
                        </StatusBadge>
                      </td>
                      <td style={{ textAlign: "right" }}>
                        <div
                          className="table-actions"
                          style={{ justifyContent: "flex-end" }}
                        >
                          <button
                            type="button"
                            className="action-edit-btn"
                            onClick={() => openEditKasirModal(kasir)}
                          >
                            <Pencil size={13} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="action-edit-btn"
                            onClick={() => {
                              setResetTarget(kasir);
                              setResetPasswordValue("");
                              setResetPasswordError("");
                            }}
                          >
                            <KeyRound size={13} />
                            <span>Reset Password</span>
                          </button>
                          <button
                            type="button"
                            className={
                              kasir.is_active
                                ? "action-delete-btn"
                                : "action-edit-btn"
                            }
                            onClick={() => setStatusTarget(kasir)}
                          >
                            <Power size={13} />
                            <span>
                              {kasir.is_active ? "Nonaktifkan" : "Aktifkan"}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: INFORMASI SISTEM */}
      {activeTab === "sistem" && (
        <div className="settings-two-col-grid">
          <div className="table-card" style={{ padding: "22px 24px", marginBottom: 0 }}>
            <h2 style={{ fontSize: "16px", fontWeight: 800, marginBottom: "14px" }}>
              Identitas &amp; Status Sistem
            </h2>
            <div className="breakdown-row">
              <span>Nama Aplikasi</span>
              <strong>{systemInfo?.nama_aplikasi || "Warung Rukenza"}</strong>
            </div>
            <div className="breakdown-row">
              <span>Versi Aplikasi</span>
              <span className="product-code-badge">
                v{systemInfo?.versi_aplikasi || "1.0.0"}
              </span>
            </div>
            <div className="breakdown-row">
              <span>Status Server Backend</span>
              <StatusBadge variant="success">
                {systemInfo?.status_koneksi?.backend || "Terhubung"}
              </StatusBadge>
            </div>
            <div className="breakdown-row">
              <span>Status Koneksi Database MySQL</span>
              <StatusBadge
                variant={
                  systemInfo?.status_koneksi?.sehat ? "success" : "danger"
                }
              >
                {systemInfo?.status_koneksi?.database || "Terhubung"}
              </StatusBadge>
            </div>
          </div>

          <div className="table-card" style={{ padding: "22px 24px", marginBottom: 0 }}>
            <h2 style={{ fontSize: "16px", fontWeight: 800, marginBottom: "14px" }}>
              Arsitektur Teknologi
            </h2>
            <div className="breakdown-row">
              <span>Frontend</span>
              <strong>
                {systemInfo?.teknologi?.frontend || "React 19 + Vite"}
              </strong>
            </div>
            <div className="breakdown-row">
              <span>Backend</span>
              <strong>
                {systemInfo?.teknologi?.backend ||
                  "Node.js Built-in HTTP (CommonJS)"}
              </strong>
            </div>
            <div className="breakdown-row">
              <span>Database</span>
              <strong>{systemInfo?.teknologi?.database || "MySQL"}</strong>
            </div>
            <div className="breakdown-row">
              <span>Keamanan Sesi</span>
              <strong>
                {systemInfo?.teknologi?.keamanan || "JWT & Bcrypt"}
              </strong>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: INFORMASI PEMBAYARAN */}
      {activeTab === "pembayaran" && (
        <div className="settings-two-col-grid">
          <div className="table-card" style={{ padding: "22px 24px", marginBottom: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
              <h2 style={{ fontSize: "16px", fontWeight: 800 }}>
                Pembayaran Tunai &amp; Buku Hutang
              </h2>
              <StatusBadge variant="success">
                <CheckCircle2 size={12} /> Aktif
              </StatusBadge>
            </div>
            <p style={{ fontSize: "13px", color: "var(--text-muted)", lineHeight: 1.6, marginBottom: "12px" }}>
              {paymentInfo?.pembayaran_tunai?.deskripsi ||
                "Pembayaran tunai langsung di meja kasir dengan perhitungan kembalian otomatis dan pemotongan stok langsung di database MySQL."}
            </p>
            <div className="breakdown-row">
              <span>Buku Hutang Pelanggan</span>
              <StatusBadge variant="success">
                {paymentInfo?.buku_hutang?.status || "Terintegrasi"}
              </StatusBadge>
            </div>
            <p style={{ fontSize: "12.5px", color: "var(--text-muted)", lineHeight: 1.55, marginTop: "8px" }}>
              {paymentInfo?.buku_hutang?.deskripsi ||
                "Transaksi hutang tercatat langsung pada Riwayat Transaksi (Pending → Dibayar Sebagian → Berhasil) dan mengurangi stok satu kali saat transaksi dibuat."}
            </p>
          </div>

          <div className="table-card" style={{ padding: "22px 24px", marginBottom: 0 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
              <h2 style={{ fontSize: "16px", fontWeight: 800 }}>
                QRIS Mitra Warung Rukenza
              </h2>
              <StatusBadge variant="success">
                <CheckCircle2 size={12} /> Aktif
              </StatusBadge>
            </div>

            <div className="breakdown-row">
              <span>Penyedia Pembayaran</span>
              <strong>
                {paymentInfo?.qris_mitra?.penyedia || "QRIS Mitra Warung Rukenza"}
              </strong>
            </div>
            <div className="breakdown-row">
              <span>Status Konfigurasi</span>
              <StatusBadge variant="success">
                {paymentInfo?.qris_mitra?.status_konfigurasi ||
                  "Aktif (Konfirmasi Langsung oleh Kasir)"}
              </StatusBadge>
            </div>
            <div className="breakdown-row">
              <span>Kanal Non-Tunai</span>
              <strong>
                {(
                  paymentInfo?.qris_mitra?.metode_non_tunai || [
                    "QRIS Mitra Warung Rukenza",
                    "Transfer Bank Manual",
                  ]
                ).join(", ")}
              </strong>
            </div>

            <div
              className="notice-box info"
              style={{ marginTop: "14px", marginBottom: 0, fontSize: "12px" }}
            >
              <Info size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                {paymentInfo?.qris_mitra?.catatan_operasional ||
                  "Pembayaran QRIS menggunakan QRIS langsung milik mitra Warung Rukenza tanpa payment gateway pihak ketiga. Kasir memverifikasi bukti pembayaran sebelum menekan konfirmasi."}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Akun Kasir */}
      <Modal
        isOpen={kasirModalOpen}
        title={editingKasir ? "Edit Informasi Kasir" : "Tambah Akun Kasir Baru"}
        subtitle={
          editingKasir
            ? "Perbarui nama lengkap dan username akun Kasir."
            : "Buat akun petugas Kasir baru. Role akun dikunci secara otomatis sebagai Kasir."
        }
        onClose={() => !savingKasir && setKasirModalOpen(false)}
        maxWidth="480px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setKasirModalOpen(false)}
              disabled={savingKasir}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-modal-kasir"
              loading={savingKasir}
            >
              {editingKasir ? "Simpan Perubahan" : "Buat Akun Kasir"}
            </PrimaryButton>
          </>
        }
      >
        <form id="form-modal-kasir" onSubmit={handleSubmitKasirModal} noValidate>
          {kasirModalError && (
            <div className="notice-box error">
              <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{kasirModalError}</span>
            </div>
          )}

          <div className="form-group-item">
            <label htmlFor="kasir-nama">
              Nama Lengkap Kasir{" "}
              <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="kasir-nama"
              type="text"
              maxLength={100}
              className={`form-input-field ${
                kasirFormErrors.nama ? "error" : ""
              }`}
              placeholder="Contoh: Budi Santoso"
              value={kasirForm.nama}
              onChange={(e) => {
                setKasirForm((prev) => ({ ...prev, nama: e.target.value }));
                if (kasirFormErrors.nama) {
                  setKasirFormErrors((prev) => ({ ...prev, nama: null }));
                }
              }}
              required
            />
            {kasirFormErrors.nama && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{kasirFormErrors.nama}</span>
              </p>
            )}
          </div>

          <div className="form-group-item">
            <label htmlFor="kasir-username">
              Username Login <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="kasir-username"
              type="text"
              maxLength={50}
              className={`form-input-field ${
                kasirFormErrors.username ? "error" : ""
              }`}
              placeholder="Contoh: kasir_budi"
              value={kasirForm.username}
              onChange={(e) => {
                setKasirForm((prev) => ({
                  ...prev,
                  username: e.target.value,
                }));
                if (kasirFormErrors.username) {
                  setKasirFormErrors((prev) => ({ ...prev, username: null }));
                }
              }}
              required
            />
            {kasirFormErrors.username && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{kasirFormErrors.username}</span>
              </p>
            )}
          </div>

          {!editingKasir && (
            <div className="form-group-item">
              <label htmlFor="kasir-password">
                Password Awal <span style={{ color: "var(--danger)" }}>*</span>
              </label>
              <input
                id="kasir-password"
                type="password"
                className={`form-input-field ${
                  kasirFormErrors.password ? "error" : ""
                }`}
                placeholder="Minimal 6 karakter (dienkripsi dengan bcrypt)"
                value={kasirForm.password}
                onChange={(e) => {
                  setKasirForm((prev) => ({
                    ...prev,
                    password: e.target.value,
                  }));
                  if (kasirFormErrors.password) {
                    setKasirFormErrors((prev) => ({ ...prev, password: null }));
                  }
                }}
                required
              />
              {kasirFormErrors.password && (
                <p className="input-error-text">
                  <AlertCircle size={13} />
                  <span>{kasirFormErrors.password}</span>
                </p>
              )}
            </div>
          )}

          <div className="form-group-item" style={{ marginBottom: 0 }}>
            <label>Role Akun (Terkunci)</label>
            <input
              type="text"
              className="form-input-field"
              style={{ background: "var(--bg-main)", color: "var(--text-muted)" }}
              value="Kasir (Akses Terminal POS & Riwayat Sendiri)"
              disabled
            />
          </div>
        </form>
      </Modal>

      {/* Modal Reset Password Kasir */}
      <Modal
        isOpen={Boolean(resetTarget)}
        title={`Reset Password Kasir: ${resetTarget?.nama || ""}`}
        subtitle={`Tetapkan password baru untuk akun @${
          resetTarget?.username || ""
        }. Password akan langsung di-hash dengan bcrypt.`}
        onClose={() => !savingResetPwd && setResetTarget(null)}
        maxWidth="440px"
        footer={
          <>
            <SecondaryButton
              onClick={() => setResetTarget(null)}
              disabled={savingResetPwd}
            >
              Batal
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="form-reset-kasir-pwd"
              loading={savingResetPwd}
            >
              Simpan Password Baru
            </PrimaryButton>
          </>
        }
      >
        <form
          id="form-reset-kasir-pwd"
          onSubmit={handleSubmitResetPassword}
          noValidate
        >
          <div className="form-group-item" style={{ marginBottom: 0 }}>
            <label htmlFor="reset-kasir-pwd">
              Password Baru Kasir{" "}
              <span style={{ color: "var(--danger)" }}>*</span>
            </label>
            <input
              id="reset-kasir-pwd"
              type="password"
              className={`form-input-field ${
                resetPasswordError ? "error" : ""
              }`}
              placeholder="Masukkan password baru (minimal 6 karakter)"
              value={resetPasswordValue}
              onChange={(e) => {
                setResetPasswordValue(e.target.value);
                if (resetPasswordError) setResetPasswordError("");
              }}
              required
            />
            {resetPasswordError && (
              <p className="input-error-text">
                <AlertCircle size={13} />
                <span>{resetPasswordError}</span>
              </p>
            )}
          </div>
        </form>
      </Modal>

      {/* Konfirmasi Aktifkan / Nonaktifkan Akun Kasir */}
      <ConfirmationDialog
        isOpen={Boolean(statusTarget)}
        title={
          statusTarget?.is_active
            ? "Nonaktifkan Akun Kasir?"
            : "Aktifkan Kembali Akun Kasir?"
        }
        message={
          statusTarget
            ? statusTarget.is_active
              ? `Akun Kasir "${statusTarget.nama}" (@${statusTarget.username}) tidak akan bisa login atau mengakses POS selama dinonaktifkan, namun seluruh ${statusTarget.total_transaksi ?? 0} riwayat transaksinya tetap tersimpan aman di database.`
              : `Akun Kasir "${statusTarget.nama}" (@${statusTarget.username}) akan diizinkan login kembali ke terminal POS Warung Rukenza.`
            : ""
        }
        confirmLabel={
          statusTarget?.is_active ? "Ya, Nonaktifkan" : "Ya, Aktifkan"
        }
        cancelLabel="Batal"
        variant={statusTarget?.is_active ? "danger" : "primary"}
        loading={togglingStatus}
        onCancel={() => !togglingStatus && setStatusTarget(null)}
        onConfirm={handleConfirmToggleStatus}
      />
    </div>
  );
}

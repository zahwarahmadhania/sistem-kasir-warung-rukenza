import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Package,
  ReceiptText,
  ArrowDownCircle,
  BarChart3,
  Settings,
  LogOut,
  ShoppingCart,
  History,
  Store,
  BookOpen,
} from "lucide-react";
import { ConfirmationDialog } from "../ui";

const ADMIN_MENUS = [
  {
    id: "dashboard",
    label: "Dashboard",
    path: "/admin/dashboard",
    icon: LayoutDashboard,
  },
  {
    id: "barang",
    label: "Kelola Barang",
    path: "/admin/barang",
    icon: Package,
  },
  {
    id: "riwayat-transaksi",
    label: "Riwayat Transaksi",
    path: "/admin/riwayat-transaksi",
    icon: ReceiptText,
  },
  {
    id: "buku-hutang",
    label: "Buku Hutang",
    path: "/admin/buku-hutang",
    icon: BookOpen,
  },
  {
    id: "pengeluaran",
    label: "Pengeluaran",
    path: "/admin/pengeluaran",
    icon: ArrowDownCircle,
  },
  {
    id: "laporan",
    label: "Laporan",
    path: "/admin/laporan",
    icon: BarChart3,
  },
  {
    id: "pengaturan",
    label: "Pengaturan",
    path: "/admin/pengaturan",
    icon: Settings,
  },
];

const KASIR_MENUS = [
  {
    id: "dashboard-kasir",
    label: "Dashboard Kasir",
    path: "/kasir/dashboard",
    icon: LayoutDashboard,
  },
  {
    id: "buat-transaksi",
    label: "Buat Transaksi",
    path: "/kasir/transaksi",
    icon: ShoppingCart,
  },
  {
    id: "riwayat-saya",
    label: "Riwayat Saya",
    path: "/kasir/riwayat",
    icon: History,
  },
  {
    id: "buku-hutang",
    label: "Buku Hutang",
    path: "/kasir/buku-hutang",
    icon: BookOpen,
  },
  {
    id: "pengaturan",
    label: "Pengaturan",
    path: "/kasir/pengaturan",
    icon: Settings,
  },
];

export default function Sidebar({
  currentUser,
  mobileMenuOpen,
  onCloseMobileMenu,
  onLogout,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false);

  const isAdmin = currentUser?.role === "admin";
  const menus = isAdmin ? ADMIN_MENUS : KASIR_MENUS;

  function handleNavigate(path) {
    navigate(path);
    onCloseMobileMenu?.();
  }

  return (
    <>
      <aside className={`sidebar ${mobileMenuOpen ? "mobile-open" : ""}`}>
        {/* Brand Identity */}
        <div className="sidebar-brand">
          <div className="brand-icon-sq" title="Warung Rukenza">
            <Store size={21} />
          </div>
          <div className="brand-text">
            <strong>Warung Rukenza</strong>
            <span>{isAdmin ? "MANAJEMEN & POS" : "TERMINAL KASIR"}</span>
          </div>
        </div>

        <p className="sidebar-section-title">
          {isAdmin ? "MENU ADMINISTRATOR" : "MENU KASIR"}
        </p>

        {/* Navigation Links */}
        <nav className="sidebar-nav" aria-label="Menu Utama">
          {menus.map((item) => {
            const Icon = item.icon;
            const isActive =
              location.pathname === item.path ||
              (item.path === "/kasir/transaksi" &&
                location.pathname.startsWith("/kasir/pembayaran"));

            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item-btn ${isActive ? "active" : ""}`}
                onClick={() => handleNavigate(item.path)}
              >
                <Icon size={18} />
                <span style={{ flex: 1 }}>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Profile & Logout */}
        <div className="sidebar-footer">
          <div className="sidebar-user-card">
            <div className="sidebar-user-avatar">
              {(currentUser?.name || "U").charAt(0).toUpperCase()}
            </div>
            <div className="sidebar-user-info">
              <strong>{currentUser?.name || "Pengguna"}</strong>
              <span>{isAdmin ? "Administrator" : "Kasir Warung"}</span>
            </div>
          </div>

          <button
            type="button"
            className="sidebar-logout-btn"
            onClick={() => setConfirmLogoutOpen(true)}
          >
            <LogOut size={15} />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      <ConfirmationDialog
        isOpen={confirmLogoutOpen}
        title="Keluar dari Akun?"
        message="Sesi aktif Anda akan diakhiri dan Anda akan diarahkan kembali ke halaman Login."
        confirmLabel="Ya, Keluar"
        cancelLabel="Batal"
        variant="danger"
        onCancel={() => setConfirmLogoutOpen(false)}
        onConfirm={() => {
          setConfirmLogoutOpen(false);
          onLogout?.();
        }}
      />
    </>
  );
}

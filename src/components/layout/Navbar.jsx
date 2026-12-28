import { useLocation } from "react-router-dom";
import { Menu, Calendar, ShieldCheck, UserCheck } from "lucide-react";
import { StatusBadge } from "../ui";

const ROUTE_TITLES = {
  "/admin/dashboard": "Dashboard Admin",
  "/admin/barang": "Kelola Barang",
  "/admin/riwayat-transaksi": "Riwayat Transaksi",
  "/admin/buku-hutang": "Buku Hutang",
  "/admin/pengeluaran": "Pengeluaran",
  "/admin/laporan": "Laporan Usaha",
  "/admin/pengaturan": "Pengaturan",
  "/kasir/dashboard": "Dashboard Kasir",
  "/kasir/transaksi": "Buat Transaksi (POS)",
  "/kasir/pembayaran": "Halaman Pembayaran",
  "/kasir/riwayat": "Riwayat Saya",
  "/kasir/buku-hutang": "Buku Hutang",
  "/kasir/pengaturan": "Pengaturan",
};

export default function Navbar({
  currentUser,
  backendOnline = true,
  onToggleMobileMenu,
}) {
  const location = useLocation();
  const pageTitle =
    ROUTE_TITLES[location.pathname] ||
    (location.pathname.startsWith("/kasir/pembayaran")
      ? "Halaman Pembayaran"
      : "Dashboard");

  const todayFormatted = new Intl.DateTimeFormat("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());

  const isAdmin = currentUser?.role === "admin";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu-toggle"
          onClick={onToggleMobileMenu}
          aria-label="Buka Menu Navigasi"
        >
          <Menu size={20} />
        </button>

        <div className="topbar-breadcrumbs">
          <span>Warung Rukenza</span>
          <span>/</span>
          <strong>{pageTitle}</strong>
        </div>
      </div>

      <div className="topbar-right">
        <span className="topbar-date-chip">
          <Calendar size={13} />
          <span>{todayFormatted}</span>
        </span>

        <StatusBadge variant={backendOnline ? "success" : "danger"}>
          {backendOnline ? "API Terhubung" : "API Offline"}
        </StatusBadge>

        <span className="topbar-role-badge">
          {isAdmin ? <ShieldCheck size={14} /> : <UserCheck size={14} />}
          <span>{isAdmin ? "Admin" : "Kasir"}</span>
        </span>
      </div>
    </header>
  );
}

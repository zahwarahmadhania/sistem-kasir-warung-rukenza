import {
  Search,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Inbox,
  X,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  Trash2,
} from "lucide-react";
import { formatRupiah } from "../../utils/formatters";

// 1. Page Header
export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div className="page-title-area">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}

// 2. Statistic Card
export function StatisticCard({
  title,
  value,
  note,
  icon: Icon,
  variant = "green",
}) {
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span className="stat-title">{title}</span>
        {Icon && (
          <span className={`stat-icon ${variant}`}>
            {typeof Icon === "string" ? Icon : <Icon size={18} />}
          </span>
        )}
      </div>
      <div className="stat-value">{value}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

// 3. Primary Button
export function PrimaryButton({
  children,
  icon: Icon,
  loading = false,
  type = "button",
  className = "",
  ...props
}) {
  return (
    <button
      type={type}
      className={`primary-btn ${className}`.trim()}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? (
        <span className="spinner-ring" />
      ) : (
        Icon && <Icon size={16} />
      )}
      <span>{children}</span>
    </button>
  );
}

// 4. Secondary Button
export function SecondaryButton({
  children,
  icon: Icon,
  loading = false,
  type = "button",
  className = "",
  ...props
}) {
  return (
    <button
      type={type}
      className={`secondary-btn ${className}`.trim()}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading ? (
        <span className="spinner-ring" />
      ) : (
        Icon && <Icon size={16} />
      )}
      <span>{children}</span>
    </button>
  );
}

// 5. Input
export function Input({
  label,
  id,
  error,
  required,
  className = "",
  ...props
}) {
  return (
    <div className="form-group-item">
      {label && (
        <label htmlFor={id}>
          {label} {required && <span style={{ color: "var(--danger)" }}>*</span>}
        </label>
      )}
      <input
        id={id}
        className={`form-input-field ${error ? "error" : ""} ${className}`.trim()}
        required={required}
        {...props}
      />
      {error && (
        <p className="input-error-text">
          <AlertCircle size={13} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

// 6. Search Input
export function SearchInput({
  value,
  onChange,
  placeholder = "Cari data...",
  className = "",
}) {
  return (
    <div className={`search-input-wrapper ${className}`.trim()}>
      <Search size={16} />
      <input
        type="search"
        className="search-input"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

// 7. Select
export function Select({
  label,
  id,
  options = [],
  error,
  required,
  className = "",
  ...props
}) {
  return (
    <div className="form-group-item">
      {label && (
        <label htmlFor={id}>
          {label} {required && <span style={{ color: "var(--danger)" }}>*</span>}
        </label>
      )}
      <select
        id={id}
        className={`form-select-field ${error ? "error" : ""} ${className}`.trim()}
        required={required}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && (
        <p className="input-error-text">
          <AlertCircle size={13} />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}

// 8. Status Badge
export function StatusBadge({ children, variant = "success", showDot = true }) {
  return (
    <span className={`status-badge ${variant}`}>
      {showDot && <span className="status-dot" />}
      <span>{children}</span>
    </span>
  );
}

// 9. Empty State
export function EmptyState({
  icon: Icon = Inbox,
  title = "Belum Ada Data",
  description = "Data akan muncul di sini setelah ditambahkan.",
  action,
}) {
  return (
    <div className="state-box">
      <div className="state-icon-circle">
        <Icon size={24} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div style={{ marginTop: "16px" }}>{action}</div>}
    </div>
  );
}

// 10. Loading State
export function LoadingState({ message = "Memuat data dari server..." }) {
  return (
    <div className="state-box">
      <div className="state-icon-circle">
        <span
          className="spinner-ring"
          style={{
            width: 22,
            height: 22,
            borderColor: "rgba(8, 127, 91, 0.25)",
            borderTopColor: "var(--primary)",
          }}
        />
      </div>
      <h3>Mohon Tunggu</h3>
      <p>{message}</p>
    </div>
  );
}

// 11. Error State
export function ErrorState({
  title = "Gagal Memuat Data",
  message = "Terjadi kesalahan saat menghubungi server.",
  onRetry,
}) {
  return (
    <div className="state-box">
      <div className="state-icon-circle error">
        <AlertCircle size={24} />
      </div>
      <h3>{title}</h3>
      <p>{message}</p>
      {onRetry && (
        <div style={{ marginTop: "16px" }}>
          <SecondaryButton onClick={onRetry}>Coba Lagi</SecondaryButton>
        </div>
      )}
    </div>
  );
}

// 12. Data Table
export function DataTable({
  columns = [],
  data = [],
  loading = false,
  emptyTitle = "Tidak ada data",
  emptyDescription = "Belum ada catatan yang tersedia.",
  keyExtractor = (row, index) => row.id ?? index,
}) {
  if (loading) {
    return <LoadingState />;
  }

  if (!data || data.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((col) => (
              <th key={col.key} style={col.headerStyle}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, index) => (
            <tr key={keyExtractor(row, index)}>
              {columns.map((col) => (
                <td key={col.key} style={col.cellStyle}>
                  {col.render ? col.render(row, index) : row[col.key]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// 13. Pagination
export function Pagination({
  currentPage = 1,
  totalPages = 1,
  totalItems = 0,
  pageSize = 10,
  onPageChange,
}) {
  if (totalPages <= 1) return null;

  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  const pages = [];
  for (let i = 1; i <= totalPages; i++) {
    pages.push(i);
  }

  return (
    <div className="pagination-bar">
      <span className="pagination-info">
        Menampilkan {startItem}–{endItem} dari {totalItems} data
      </span>
      <div className="pagination-controls">
        <button
          type="button"
          className="page-btn"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft size={15} />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            className={`page-btn ${p === currentPage ? "active" : ""}`}
            onClick={() => onPageChange(p)}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          className="page-btn"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          aria-label="Halaman berikutnya"
        >
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}

// 14. Modal
export function Modal({
  isOpen,
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = "520px",
}) {
  if (!isOpen) return null;

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div className="modal-box" style={{ maxWidth }}>
        <div className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Tutup modal"
          >
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

// 15. Confirmation Dialog
export function ConfirmationDialog({
  isOpen,
  title = "Konfirmasi Tindakan",
  message = "Apakah Anda yakin ingin melanjutkan tindakan ini?",
  confirmLabel = "Ya, Lanjutkan",
  cancelLabel = "Batal",
  variant = "danger",
  loading = false,
  onConfirm,
  onCancel,
}) {
  if (!isOpen) return null;

  return (
    <Modal
      isOpen={isOpen}
      title={title}
      onClose={onCancel}
      maxWidth="420px"
      footer={
        <>
          <SecondaryButton onClick={onCancel} disabled={loading}>
            {cancelLabel}
          </SecondaryButton>
          {variant === "danger" ? (
            <button
              type="button"
              className="danger-btn"
              onClick={onConfirm}
              disabled={loading}
            >
              {loading && <span className="spinner-ring" />}
              <span>{confirmLabel}</span>
            </button>
          ) : (
            <PrimaryButton onClick={onConfirm} loading={loading}>
              {confirmLabel}
            </PrimaryButton>
          )}
        </>
      }
    >
      <p style={{ fontSize: "13.5px", color: "var(--text-muted)", lineHeight: 1.6 }}>
        {message}
      </p>
    </Modal>
  );
}

// 16. Toast Notification
export function ToastNotification({ toast, onClose }) {
  if (!toast) return null;

  const Icon =
    toast.type === "error"
      ? AlertCircle
      : toast.type === "warning"
      ? AlertTriangle
      : CheckCircle2;

  const iconColor =
    toast.type === "error"
      ? "var(--danger)"
      : toast.type === "warning"
      ? "var(--warning)"
      : "var(--success)";

  return (
    <div className="toast-container" role="status" aria-live="polite">
      <div className={`toast-item ${toast.type || "success"}`}>
        <Icon size={18} style={{ color: iconColor, flexShrink: 0 }} />
        <span style={{ flex: 1 }}>{toast.message}</span>
        {onClose && (
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Tutup notifikasi"
          >
            <X size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

// 17. Product Card (POS Grid Item)
export function ProductCard({ item, onAddToCart, disabled = false }) {
  const outOfStock = Number(item.stok) <= 0;
  const lowStock = Number(item.stok) > 0 && Number(item.stok) <= 5;

  return (
    <div className="product-card">
      <div>
        <div className="product-card-header">
          <span className="product-code-badge">{item.kode_barang}</span>
          <span
            className={`stock-badge ${
              outOfStock ? "empty" : lowStock ? "low" : ""
            }`}
          >
            Stok: {item.stok}
          </span>
        </div>
        <h3 className="product-card-title">{item.nama_barang}</h3>
        <span className="category-pill">{item.kategori || "Umum"}</span>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          paddingTop: "8px",
          borderTop: "1px solid var(--border-color)",
        }}
      >
        <span className="product-card-price">
          {formatRupiah(item.harga_jual)}
        </span>
        <PrimaryButton
          icon={Plus}
          disabled={disabled || outOfStock}
          onClick={() => onAddToCart?.(item)}
          style={{ padding: "7px 12px", fontSize: "12.5px" }}
        >
          Tambah
        </PrimaryButton>
      </div>
    </div>
  );
}

// 18. Cart Item (POS Cart Row)
export function CartItem({ item, onUpdateQuantity, onRemove }) {
  const subtotal = Number(item.harga_jual) * Number(item.quantity);

  return (
    <div className="cart-item-row">
      <div className="cart-item-info">
        <div className="cart-item-title">{item.nama_barang}</div>
        <div className="cart-item-sub">
          {formatRupiah(item.harga_jual)} × {item.quantity} ={" "}
          <strong style={{ color: "var(--primary-dark)" }}>
            {formatRupiah(subtotal)}
          </strong>
        </div>
      </div>
      <div className="cart-qty-controls">
        <button
          type="button"
          className="qty-btn"
          onClick={() => onUpdateQuantity(item.id, item.quantity - 1)}
          disabled={item.quantity <= 1}
          aria-label="Kurangi jumlah"
        >
          <Minus size={13} />
        </button>
        <span
          style={{
            minWidth: "24px",
            textAlign: "center",
            fontSize: "13px",
            fontWeight: 700,
          }}
        >
          {item.quantity}
        </span>
        <button
          type="button"
          className="qty-btn"
          onClick={() => onUpdateQuantity(item.id, item.quantity + 1)}
          disabled={item.quantity >= Number(item.stok)}
          aria-label="Tambah jumlah"
        >
          <Plus size={13} />
        </button>
        <button
          type="button"
          className="qty-btn"
          style={{ color: "var(--danger)", marginLeft: "4px" }}
          onClick={() => onRemove(item.id)}
          aria-label="Hapus dari keranjang"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

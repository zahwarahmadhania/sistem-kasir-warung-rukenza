import { useMemo, useState } from "react";
import {
  ShoppingCart,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Banknote,
  QrCode,
  Building2,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ReceiptText,
  Printer,
  Clock,
} from "lucide-react";
import {
  PageHeader,
  PrimaryButton,
  SecondaryButton,
  SearchInput,
  ProductCard,
  CartItem,
  StatusBadge,
  Modal,
  EmptyState,
} from "../ui";
import { formatRupiah } from "../../utils/formatters";
import { transactionService } from "../../services/transactionService";

function createIdempotencyKey() {
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function PosTransaksiView({
  currentUser,
  barang = [],
  loadingBarang = false,
  token,
  initialMode = "pos",
  onRefreshBarang,
  onShowToast,
  onTransactionSaved,
  onNavigateRiwayat,
}) {
  const [step, setStep] = useState(initialMode);
  const [pencarian, setPencarian] = useState("");
  const [filterKategori, setFilterKategori] = useState("ALL");
  const [cart, setCart] = useState([]);

  // State Pembayaran
  const [metodePembayaran, setMetodePembayaran] = useState("tunai");
  const [uangDiterima, setUangDiterima] = useState("");
  const [catatanPembayaran, setCatatanPembayaran] = useState("");
  const [namaPelanggan, setNamaPelanggan] = useState("");
  const [teleponPelanggan, setTeleponPelanggan] = useState("");
  const [jatuhTempo, setJatuhTempo] = useState("");
  const [keteranganHutang, setKeteranganHutang] = useState("");
  const [paymentError, setPaymentError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmingPending, setIsConfirmingPending] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    createIdempotencyKey()
  );

  // State Struk Transaksi Selesai
  const [completedTrx, setCompletedTrx] = useState(null);

  const kategoriList = useMemo(() => {
    return Array.from(
      new Set(
        barang
          .map((b) => (b.kategori || "").trim())
          .filter((k) => Boolean(k))
      )
    ).sort((a, b) => a.localeCompare(b, "id-ID"));
  }, [barang]);

  const filteredBarang = useMemo(() => {
    const q = pencarian.trim().toLowerCase();
    return barang.filter((item) => {
      const matchSearch =
        !q ||
        `${item.kode_barang} ${item.nama_barang} ${item.kategori || ""}`
          .toLowerCase()
          .includes(q);
      const itemKat = (item.kategori || "").trim();
      const matchKat =
        filterKategori === "ALL" ||
        itemKat.toLowerCase() === filterKategori.toLowerCase();
      return matchSearch && matchKat;
    });
  }, [barang, pencarian, filterKategori]);

  const totalItemQty = useMemo(
    () => cart.reduce((acc, item) => acc + Number(item.quantity || 0), 0),
    [cart]
  );

  const totalPembayaran = useMemo(
    () =>
      cart.reduce(
        (acc, item) =>
          acc + Number(item.harga_jual || 0) * Number(item.quantity || 0),
        0
      ),
    [cart]
  );

  function handleAddToCart(product) {
    const stokTersedia = Number(product.stok || 0);
    if (stokTersedia <= 0) {
      onShowToast?.(
        `Stok "${product.nama_barang}" sedang habis.`,
        "warning"
      );
      return;
    }

    setCart((prevCart) => {
      const existingIndex = prevCart.findIndex((i) => i.id === product.id);
      if (existingIndex > -1) {
        const currentQty = Number(prevCart[existingIndex].quantity);
        if (currentQty + 1 > stokTersedia) {
          onShowToast?.(
            `Jumlah pembelian "${product.nama_barang}" tidak boleh melebihi stok tersedia (${stokTersedia} unit).`,
            "warning"
          );
          return prevCart;
        }
        const updated = [...prevCart];
        updated[existingIndex] = {
          ...updated[existingIndex],
          harga_jual: Number(product.harga_jual),
          stok: stokTersedia,
          quantity: currentQty + 1,
        };
        return updated;
      }

      return [
        ...prevCart,
        {
          id: product.id,
          kode_barang: product.kode_barang,
          nama_barang: product.nama_barang,
          kategori: product.kategori,
          harga_jual: Number(product.harga_jual),
          stok: stokTersedia,
          quantity: 1,
        },
      ];
    });
    setPaymentError("");
  }

  function handleUpdateQuantity(productId, newQuantity) {
    if (newQuantity < 1) return;

    setCart((prevCart) =>
      prevCart.map((item) => {
        if (item.id !== productId) return item;
        const maxStok = Number(item.stok || 0);
        if (newQuantity > maxStok) {
          onShowToast?.(
            `Stok maksimal "${item.nama_barang}" adalah ${maxStok} unit.`,
            "warning"
          );
          return item;
        }
        return { ...item, quantity: newQuantity };
      })
    );
    setPaymentError("");
  }

  function handleRemoveFromCart(productId) {
    setCart((prevCart) => prevCart.filter((item) => item.id !== productId));
    setPaymentError("");
  }

  function handleClearCart() {
    setCart([]);
    setUangDiterima("");
    setPaymentError("");
    setStep("pos");
    setIdempotencyKey(createIdempotencyKey());
  }

  function handleProceedToPayment() {
    if (cart.length === 0) {
      onShowToast?.(
        "Pilih minimal satu barang terlebih dahulu.",
        "warning"
      );
      return;
    }
    setPaymentError("");
    if (!uangDiterima) {
      setUangDiterima(String(totalPembayaran));
    }
    setIdempotencyKey(createIdempotencyKey());
    setStep("payment");
  }

  const nominalUangTunai = Number(uangDiterima || 0);
  const selisihTunai = nominalUangTunai - totalPembayaran;
  const isUangKurang =
    metodePembayaran === "tunai" &&
    (uangDiterima === "" || nominalUangTunai < totalPembayaran);

  /**
   * Mengonfirmasi pembayaran manual QRIS Mitra / Transfer dari modal struk
   */
  async function handleConfirmPendingFromReceipt(transaksiId) {
    setIsConfirmingPending(true);
    try {
      const res = await transactionService.confirmManualPayment(
        transaksiId,
        {},
        token
      );
      if (res?.data) {
        setCompletedTrx(res.data);
      }
      onShowToast?.(
        res.message || "Pembayaran berhasil dikonfirmasi dan stok diperbarui!",
        "success"
      );
      await onTransactionSaved?.();
    } catch (err) {
      onShowToast?.(
        err.message || "Gagal mengonfirmasi pembayaran.",
        "error"
      );
    } finally {
      setIsConfirmingPending(false);
    }
  }

  async function submitTransaksiWithOptions({ konfirmasiLangsung = false } = {}) {
    setPaymentError("");

    if (cart.length === 0) {
      setPaymentError("Keranjang belanja masih kosong.");
      return;
    }

    if (metodePembayaran === "tunai") {
      if (uangDiterima === "" || !Number.isFinite(nominalUangTunai)) {
        setPaymentError("Masukkan jumlah uang tunai yang diterima.");
        return;
      }
      if (nominalUangTunai < totalPembayaran) {
        const msg = `Pembayaran ditolak: Uang yang diterima (${formatRupiah(
          nominalUangTunai
        )}) kurang dari total belanja (${formatRupiah(totalPembayaran)}).`;
        setPaymentError(msg);
        onShowToast?.(msg, "error");
        return;
      }
    }

    if (metodePembayaran === "hutang") {
      if (!namaPelanggan.trim() || namaPelanggan.trim().length < 2) {
        setPaymentError(
          "Nama pelanggan wajib diisi (minimal 2 karakter) untuk transaksi hutang."
        );
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const payload = {
        items: cart.map((item) => ({
          barang_id: item.id,
          jumlah: item.quantity,
        })),
        metode_pembayaran: metodePembayaran,
        uang_diterima:
          metodePembayaran === "tunai" ? nominalUangTunai : undefined,
        konfirmasi_langsung:
          metodePembayaran === "qris" || metodePembayaran === "transfer"
            ? konfirmasiLangsung
            : undefined,
        catatan_pembayaran:
          metodePembayaran === "qris" || metodePembayaran === "transfer"
            ? catatanPembayaran.trim() || undefined
            : undefined,
        nama_pelanggan:
          metodePembayaran === "hutang" ? namaPelanggan.trim() : undefined,
        telepon_pelanggan:
          metodePembayaran === "hutang"
            ? teleponPelanggan.trim() || undefined
            : undefined,
        jatuh_tempo:
          metodePembayaran === "hutang" ? jatuhTempo || undefined : undefined,
        keterangan:
          metodePembayaran === "hutang"
            ? keteranganHutang.trim() || undefined
            : undefined,
        idempotency_key: idempotencyKey,
      };

      const res = await transactionService.createTransaction(payload, token);
      const savedTrx = res.data;

      setCompletedTrx(savedTrx);
      setCart([]);
      setUangDiterima("");
      setCatatanPembayaran("");
      setNamaPelanggan("");
      setTeleponPelanggan("");
      setJatuhTempo("");
      setKeteranganHutang("");
      setStep("pos");
      setIdempotencyKey(createIdempotencyKey());
      await onTransactionSaved?.();

      onShowToast?.(
        res.message || "Transaksi berhasil disimpan ke database MySQL!",
        "success"
      );
    } catch (err) {
      const msg = err.message || "Gagal menyimpan transaksi.";
      setPaymentError(msg);
      onShowToast?.(msg, "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmitTransaksi(e) {
    e.preventDefault();
    await submitTransaksiWithOptions({
      konfirmasiLangsung:
        metodePembayaran === "qris" || metodePembayaran === "transfer",
    });
  }

  // =========================================================================
  // TAMPILAN 2: HALAMAN PEMBAYARAN
  // =========================================================================
  if (step === "payment") {
    return (
      <div>
        <PageHeader
          eyebrow="PROSES PEMBAYARAN POS"
          title="Halaman Pembayaran"
          subtitle="Periksa kembali rincian barang belanjaan pelanggan dan pilih metode pembayaran."
          actions={
            <SecondaryButton
              icon={ArrowLeft}
              onClick={() => setStep("pos")}
              disabled={isSubmitting}
            >
              Kembali ke Keranjang POS
            </SecondaryButton>
          }
        />

        {paymentError && (
          <div className="notice-box error">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{paymentError}</span>
          </div>
        )}

        <div className="pos-grid-layout">
          {/* Kolom Kiri: Ringkasan Transaksi & Daftar Barang */}
          <div className="table-card" style={{ marginBottom: 0 }}>
            <div className="table-header-bar">
              <div className="table-title-area">
                <h2>Ringkasan Transaksi</h2>
                <p>
                  Kasir Bertugas:{" "}
                  <strong>{currentUser?.name || "Kasir"}</strong> •{" "}
                  {totalItemQty} unit barang
                </p>
              </div>
              <StatusBadge variant="neutral" showDot={false}>
                Draft Transaksi Baru
              </StatusBadge>
            </div>

            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Nama Barang</th>
                    <th>Harga Satuan</th>
                    <th>Jumlah</th>
                    <th style={{ textAlign: "right" }}>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {cart.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className="product-code-badge">
                          {item.kode_barang}
                        </span>
                      </td>
                      <td className="product-name-cell">{item.nama_barang}</td>
                      <td>{formatRupiah(item.harga_jual)}</td>
                      <td>
                        <strong>{item.quantity}</strong> unit
                      </td>
                      <td
                        className="price-selling"
                        style={{ textAlign: "right" }}
                      >
                        {formatRupiah(item.harga_jual * item.quantity)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              style={{
                padding: "18px 22px",
                background: "var(--surface-subtle)",
                borderTop: "1px solid var(--border-color)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: "14px", fontWeight: 700 }}>
                Total Pembayaran
              </span>
              <span
                style={{
                  fontSize: "22px",
                  fontWeight: 800,
                  color: "var(--primary-dark)",
                }}
              >
                {formatRupiah(totalPembayaran)}
              </span>
            </div>
          </div>

          {/* Kolom Kanan: Panel Metode Pembayaran */}
          <div className="pos-cart-panel">
            <div className="pos-cart-header">
              <div>
                <h2 style={{ fontSize: "16px", fontWeight: 800 }}>
                  Metode Pembayaran
                </h2>
                <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                  Pilih Tunai, QRIS Mitra, Transfer Bank, atau Buku Hutang
                </p>
              </div>
            </div>

            <form
              onSubmit={handleSubmitTransaksi}
              style={{ padding: "18px 20px" }}
            >
              <div className="payment-methods-grid">
                <button
                  type="button"
                  className={`payment-method-card ${
                    metodePembayaran === "tunai" ? "active" : ""
                  }`}
                  onClick={() => {
                    setMetodePembayaran("tunai");
                    setPaymentError("");
                  }}
                >
                  <Banknote
                    size={20}
                    color={
                      metodePembayaran === "tunai"
                        ? "var(--primary-dark)"
                        : "var(--text-muted)"
                    }
                  />
                  <strong style={{ fontSize: "13px" }}>Tunai</strong>
                  <span
                    style={{ fontSize: "11px", color: "var(--text-muted)" }}
                  >
                    Kasir &amp; Kembalian
                  </span>
                </button>

                <button
                  type="button"
                  className={`payment-method-card ${
                    metodePembayaran === "qris" ? "active" : ""
                  }`}
                  onClick={() => {
                    setMetodePembayaran("qris");
                    setPaymentError("");
                  }}
                >
                  <QrCode
                    size={20}
                    color={
                      metodePembayaran === "qris"
                        ? "var(--primary-dark)"
                        : "var(--text-muted)"
                    }
                  />
                  <strong style={{ fontSize: "13px" }}>QRIS Mitra</strong>
                  <span
                    style={{ fontSize: "11px", color: "var(--text-muted)" }}
                  >
                    Scan &amp; Konfirmasi Kasir
                  </span>
                </button>

                <button
                  type="button"
                  className={`payment-method-card ${
                    metodePembayaran === "transfer" ? "active" : ""
                  }`}
                  onClick={() => {
                    setMetodePembayaran("transfer");
                    setPaymentError("");
                  }}
                >
                  <Building2
                    size={20}
                    color={
                      metodePembayaran === "transfer"
                        ? "var(--primary-dark)"
                        : "var(--text-muted)"
                    }
                  />
                  <strong style={{ fontSize: "13px" }}>Transfer Bank</strong>
                  <span
                    style={{ fontSize: "11px", color: "var(--text-muted)" }}
                  >
                    Konfirmasi Manual
                  </span>
                </button>

                <button
                  type="button"
                  className={`payment-method-card ${
                    metodePembayaran === "hutang" ? "active" : ""
                  }`}
                  onClick={() => {
                    setMetodePembayaran("hutang");
                    setPaymentError("");
                  }}
                >
                  <BookOpen
                    size={20}
                    color={
                      metodePembayaran === "hutang"
                        ? "var(--primary-dark)"
                        : "var(--text-muted)"
                    }
                  />
                  <strong style={{ fontSize: "13px" }}>Hutang</strong>
                  <span
                    style={{ fontSize: "11px", color: "var(--text-muted)" }}
                  >
                    Masuk Buku Hutang
                  </span>
                </button>
              </div>

              {metodePembayaran === "tunai" ? (
                <>
                  <div className="form-group-item">
                    <label htmlFor="input-uang-diterima">
                      Jumlah Uang Tunai Diterima (Rp) *
                    </label>
                    <input
                      id="input-uang-diterima"
                      type="number"
                      min="0"
                      className={`form-input-field ${
                        isUangKurang && uangDiterima !== "" ? "error" : ""
                      }`}
                      style={{
                        fontSize: "16px",
                        fontWeight: 700,
                        height: "46px",
                      }}
                      placeholder="Masukkan nominal uang diterima"
                      value={uangDiterima}
                      onChange={(e) => {
                        setUangDiterima(e.target.value);
                        setPaymentError("");
                      }}
                      required
                    />

                    <div className="quick-cash-chips">
                      <button
                        type="button"
                        className="quick-cash-chip"
                        onClick={() => setUangDiterima(String(totalPembayaran))}
                      >
                        Uang Pas ({formatRupiah(totalPembayaran)})
                      </button>
                      {[10000, 20000, 50000, 100000]
                        .filter((nom) => nom >= totalPembayaran)
                        .map((nom) => (
                          <button
                            key={nom}
                            type="button"
                            className="quick-cash-chip"
                            onClick={() => setUangDiterima(String(nom))}
                          >
                            {formatRupiah(nom)}
                          </button>
                        ))}
                    </div>
                  </div>

                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: "12px",
                      background: isUangKurang
                        ? "var(--danger-light)"
                        : "var(--primary-light)",
                      border: `1px solid ${
                        isUangKurang
                          ? "rgba(220, 82, 82, 0.3)"
                          : "var(--primary-border)"
                      }`,
                      marginBottom: "18px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "12.5px",
                        marginBottom: "6px",
                      }}
                    >
                      <span>Total Belanja:</span>
                      <strong>{formatRupiah(totalPembayaran)}</strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: "12.5px",
                        marginBottom: "8px",
                      }}
                    >
                      <span>Uang Diterima:</span>
                      <strong>{formatRupiah(nominalUangTunai)}</strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        paddingTop: "8px",
                        borderTop: "1px dashed rgba(0,0,0,0.12)",
                      }}
                    >
                      <span style={{ fontSize: "13px", fontWeight: 700 }}>
                        {isUangKurang ? "Kekurangan Uang:" : "Uang Kembalian:"}
                      </span>
                      <strong
                        style={{
                          fontSize: "18px",
                          color: isUangKurang
                            ? "var(--danger)"
                            : "var(--primary-dark)",
                        }}
                      >
                        {formatRupiah(Math.abs(selisihTunai))}
                      </strong>
                    </div>
                  </div>

                  <PrimaryButton
                    type="submit"
                    loading={isSubmitting}
                    disabled={isSubmitting || isUangKurang}
                    style={{ width: "100%", height: "46px" }}
                  >
                    {isSubmitting
                      ? "Menyimpan Transaksi..."
                      : "Selesaikan Pembayaran Tunai"}
                  </PrimaryButton>
                </>
              ) : metodePembayaran === "hutang" ? (
                <>
                  <div
                    className="notice-box warning"
                    style={{ marginBottom: "14px", fontSize: "12.5px" }}
                  >
                    <BookOpen
                      size={18}
                      style={{ flexShrink: 0, marginTop: 2 }}
                    />
                    <div>
                      <strong style={{ display: "block", marginBottom: 3 }}>
                        Transaksi Hutang Terintegrasi
                      </strong>
                      <span>
                        Transaksi akan tercatat di{" "}
                        <strong>Riwayat Transaksi</strong> dengan status{" "}
                        <strong>Pending</strong> sekaligus di{" "}
                        <strong>Buku Hutang</strong>. Stok barang langsung
                        berkurang sekarang dan tidak dikurangi lagi saat
                        pelunasan.
                      </span>
                    </div>
                  </div>

                  <div className="form-group-item">
                    <label htmlFor="hutang-nama-pelanggan">
                      Nama Pelanggan *
                    </label>
                    <input
                      id="hutang-nama-pelanggan"
                      type="text"
                      maxLength={120}
                      className="form-input-field"
                      placeholder="Contoh: Ibu Siti"
                      value={namaPelanggan}
                      onChange={(e) => {
                        setNamaPelanggan(e.target.value);
                        setPaymentError("");
                      }}
                      required
                    />
                  </div>

                  <div className="detail-info-grid">
                    <div className="form-group-item">
                      <label htmlFor="hutang-telepon">
                        No. HP (Opsional)
                      </label>
                      <input
                        id="hutang-telepon"
                        type="text"
                        maxLength={30}
                        className="form-input-field"
                        placeholder="08xxxxxxxxxx"
                        value={teleponPelanggan}
                        onChange={(e) => setTeleponPelanggan(e.target.value)}
                      />
                    </div>
                    <div className="form-group-item">
                      <label htmlFor="hutang-jatuh-tempo">
                        Jatuh Tempo (Opsional)
                      </label>
                      <input
                        id="hutang-jatuh-tempo"
                        type="date"
                        className="form-input-field"
                        value={jatuhTempo}
                        onChange={(e) => setJatuhTempo(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="form-group-item">
                    <label htmlFor="hutang-keterangan">
                      Keterangan (Opsional)
                    </label>
                    <input
                      id="hutang-keterangan"
                      type="text"
                      maxLength={500}
                      className="form-input-field"
                      placeholder="Contoh: Dibayar akhir pekan"
                      value={keteranganHutang}
                      onChange={(e) => setKeteranganHutang(e.target.value)}
                    />
                  </div>

                  <PrimaryButton
                    type="submit"
                    icon={BookOpen}
                    loading={isSubmitting}
                    disabled={isSubmitting || namaPelanggan.trim().length < 2}
                    style={{ width: "100%", height: "46px" }}
                  >
                    {isSubmitting
                      ? "Menyimpan Transaksi Hutang..."
                      : `Catat Hutang (${formatRupiah(totalPembayaran)})`}
                  </PrimaryButton>
                </>
              ) : (
                <>
                  {/* Panel Pembayaran QRIS Mitra Warung Rukenza / Transfer Bank Manual */}
                  {metodePembayaran === "qris" ? (
                    <div
                      style={{
                        textAlign: "center",
                        padding: "14px",
                        borderRadius: "12px",
                        background: "var(--bg-main)",
                        border: "1px solid var(--border-color)",
                        marginBottom: "14px",
                      }}
                    >
                      <img
                        src="/qris-mitra.svg"
                        alt="QRIS Mitra Warung Rukenza"
                        style={{
                          width: "100%",
                          maxWidth: "230px",
                          height: "auto",
                          borderRadius: "10px",
                          margin: "0 auto 10px",
                          display: "block",
                        }}
                      />
                      <div
                        style={{
                          fontSize: "12.5px",
                          color: "var(--text-muted)",
                        }}
                      >
                        Minta pelanggan scan QRIS Mitra Warung Rukenza sebesar{" "}
                        <strong style={{ color: "var(--primary-dark)" }}>
                          {formatRupiah(totalPembayaran)}
                        </strong>
                        , lalu periksa bukti bayar sebelum konfirmasi.
                      </div>
                    </div>
                  ) : (
                    <div
                      className="notice-box info"
                      style={{ marginBottom: "14px", fontSize: "12.5px" }}
                    >
                      <Building2
                        size={18}
                        style={{ flexShrink: 0, marginTop: 2 }}
                      />
                      <div>
                        <strong style={{ display: "block", marginBottom: 4 }}>
                          Transfer Bank Manual
                        </strong>
                        <span>
                          Pastikan pelanggan telah melakukan transfer sebesar{" "}
                          <strong>{formatRupiah(totalPembayaran)}</strong> ke
                          rekening Warung Rukenza dan menunjukkan bukti transfer
                          sebelum menekan konfirmasi.
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="form-group-item">
                    <label htmlFor="input-catatan-pembayaran">
                      Catatan / Nomor Referensi (Opsional)
                    </label>
                    <input
                      id="input-catatan-pembayaran"
                      type="text"
                      maxLength={255}
                      className="form-input-field"
                      placeholder={
                        metodePembayaran === "qris"
                          ? "Contoh: DANA / GoPay a.n. Pelanggan"
                          : "Contoh: Transfer BRI a.n. Pelanggan"
                      }
                      value={catatanPembayaran}
                      onChange={(e) => setCatatanPembayaran(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "10px",
                    }}
                  >
                    <PrimaryButton
                      type="submit"
                      icon={CheckCircle2}
                      loading={isSubmitting}
                      disabled={isSubmitting}
                      style={{ width: "100%", height: "46px" }}
                    >
                      {isSubmitting
                        ? "Memproses..."
                        : `Konfirmasi Pembayaran ${
                            metodePembayaran === "qris"
                              ? "QRIS Mitra"
                              : "Transfer"
                          } Diterima`}
                    </PrimaryButton>

                    <SecondaryButton
                      type="button"
                      icon={Clock}
                      disabled={isSubmitting}
                      onClick={() =>
                        submitTransaksiWithOptions({
                          konfirmasiLangsung: false,
                        })
                      }
                      style={{ width: "100%", height: "42px" }}
                    >
                      Simpan Pending (Konfirmasi di Riwayat)
                    </SecondaryButton>
                  </div>
                </>
              )}
            </form>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // TAMPILAN 1: HALAMAN UTAMA POS (KATALOG KIRI + KERANJANG KANAN)
  // =========================================================================
  return (
    <div>
      <PageHeader
        eyebrow="POINT OF SALE (POS) WARUNG RUKENZA"
        title="Buat Transaksi Kasir"
        subtitle="Pilih barang dari katalog di kiri, atur kuantitas di keranjang, lalu lanjutkan ke pembayaran."
        actions={
          <>
            <SecondaryButton
              icon={RefreshCw}
              loading={loadingBarang}
              onClick={onRefreshBarang}
            >
              Segarkan Stok
            </SecondaryButton>
            {onNavigateRiwayat && (
              <SecondaryButton icon={ReceiptText} onClick={onNavigateRiwayat}>
                Riwayat Transaksi
              </SecondaryButton>
            )}
          </>
        }
      />

      <div className="pos-grid-layout">
        {/* Bagian Kiri: Pencarian, Filter Kategori, dan Grid Produk */}
        <div className="table-card" style={{ marginBottom: 0 }}>
          <div className="table-toolbar">
            <div className="table-filters" style={{ flex: 1 }}>
              <SearchInput
                value={pencarian}
                onChange={setPencarian}
                placeholder="Cari nama barang atau kode barang..."
              />
              <select
                className="form-select-field"
                style={{ width: "auto", height: 40, minWidth: 165 }}
                value={filterKategori}
                onChange={(e) => setFilterKategori(e.target.value)}
                aria-label="Filter Kategori Produk"
              >
                <option value="ALL">Semua Kategori</option>
                {kategoriList.map((kat) => (
                  <option key={kat} value={kat}>
                    {kat}
                  </option>
                ))}
              </select>
            </div>
            <span className="table-count-text">
              {filteredBarang.length} produk ditampilkan
            </span>
          </div>

          {loadingBarang ? (
            <div className="table-empty-state">
              Memuat katalog barang dari MySQL...
            </div>
          ) : filteredBarang.length === 0 ? (
            <EmptyState
              title="Produk Tidak Ditemukan"
              description="Tidak ada barang yang sesuai dengan kata kunci pencarian atau filter kategori."
            />
          ) : (
            <div className="pos-products-grid">
              {filteredBarang.map((item) => {
                const inCart = cart.find((c) => c.id === item.id);
                const qtyInCart = inCart ? Number(inCart.quantity) : 0;
                const reachedMaxStock = qtyInCart >= Number(item.stok || 0);

                return (
                  <ProductCard
                    key={item.id}
                    item={item}
                    disabled={reachedMaxStock}
                    onAddToCart={handleAddToCart}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Bagian Kanan: Panel Keranjang Belanja */}
        <div className="pos-cart-panel">
          <div className="pos-cart-header">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div
                className="stat-icon green"
                style={{ width: 34, height: 34 }}
              >
                <ShoppingCart size={17} />
              </div>
              <div>
                <h2 style={{ fontSize: "15.5px", fontWeight: 800 }}>
                  Keranjang Belanja
                </h2>
                <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                  Kasir: <strong>{currentUser?.name || "Kasir"}</strong>
                </span>
              </div>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                className="action-delete-btn"
                onClick={handleClearCart}
                title="Kosongkan keranjang"
              >
                <Trash2 size={13} />
                <span>Kosongkan</span>
              </button>
            )}
          </div>

          <div className="pos-cart-body">
            {cart.length === 0 ? (
              <div
                className="table-empty-state"
                style={{ padding: "40px 12px" }}
              >
                <ShoppingCart
                  size={28}
                  style={{ margin: "0 auto 8px", opacity: 0.45 }}
                />
                <h3>Keranjang Masih Kosong</h3>
                <p style={{ fontSize: "12.5px" }}>
                  Klik tombol &quot;Tambah&quot; pada kartu produk di sebelah
                  kiri untuk memasukkan barang.
                </p>
              </div>
            ) : (
              cart.map((item) => (
                <CartItem
                  key={item.id}
                  item={item}
                  onUpdateQuantity={handleUpdateQuantity}
                  onRemove={handleRemoveFromCart}
                />
              ))
            )}
          </div>

          <div className="pos-cart-footer">
            <div className="pos-summary-row">
              <span>Jumlah Jenis Barang</span>
              <strong>{cart.length} jenis</strong>
            </div>
            <div className="pos-summary-row">
              <span>Total Kuantitas</span>
              <strong>{totalItemQty} unit</strong>
            </div>
            <div className="pos-summary-row">
              <span>Subtotal</span>
              <strong>{formatRupiah(totalPembayaran)}</strong>
            </div>
            <div className="pos-summary-total">
              <span>Total Pembayaran</span>
              <span style={{ color: "var(--primary-dark)" }}>
                {formatRupiah(totalPembayaran)}
              </span>
            </div>

            <PrimaryButton
              icon={ArrowRight}
              disabled={cart.length === 0}
              onClick={handleProceedToPayment}
              style={{ width: "100%", height: "44px" }}
            >
              Lanjut ke Pembayaran
            </PrimaryButton>
          </div>
        </div>
      </div>

      {/* Modal Struk / Bukti Transaksi */}
      <Modal
        isOpen={Boolean(completedTrx)}
        title="Ringkasan Transaksi Tersimpan"
        subtitle="Data transaksi telah tercatat secara permanen di database MySQL Warung Rukenza."
        onClose={() => setCompletedTrx(null)}
        maxWidth="560px"
        footer={
          <>
            <SecondaryButton icon={Printer} onClick={() => window.print()}>
              Cetak Struk
            </SecondaryButton>
            {completedTrx?.bisa_dikonfirmasi_manual && (
              <PrimaryButton
                icon={CheckCircle2}
                loading={isConfirmingPending}
                onClick={() => handleConfirmPendingFromReceipt(completedTrx.id)}
              >
                Konfirmasi Pembayaran Diterima
              </PrimaryButton>
            )}
            <PrimaryButton onClick={() => setCompletedTrx(null)}>
              Selesai
            </PrimaryButton>
          </>
        }
      >
        {completedTrx && (
          <div>
            <div
              className={`notice-box ${
                completedTrx.status_pembayaran === "berhasil"
                  ? "success"
                  : completedTrx.status_pembayaran === "gagal"
                  ? "error"
                  : "warning"
              }`}
            >
              <CheckCircle2
                size={18}
                style={{ flexShrink: 0, marginTop: 2 }}
              />
              <div>
                <strong>Kode Transaksi: {completedTrx.kode_transaksi}</strong>
                <div style={{ fontSize: "12px", marginTop: 2 }}>
                  Waktu:{" "}
                  {completedTrx.tanggal_transaksi
                    ? new Date(completedTrx.tanggal_transaksi).toLocaleString(
                        "id-ID"
                      )
                    : "-"}{" "}
                  • Kasir: {completedTrx.nama_kasir || currentUser?.name}
                </div>
              </div>
            </div>

            <div className="table-scroll" style={{ marginBottom: 14 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Barang</th>
                    <th>Qty</th>
                    <th>Harga</th>
                    <th style={{ textAlign: "right" }}>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {(completedTrx.detail_barang || []).map((d) => (
                    <tr key={d.id}>
                      <td>
                        <div className="product-name-cell">
                          {d.nama_barang}
                        </div>
                        <span
                          style={{
                            fontSize: "11px",
                            color: "var(--text-muted)",
                          }}
                        >
                          {d.kode_barang}
                        </span>
                      </td>
                      <td>{d.jumlah}</td>
                      <td>{formatRupiah(d.harga_satuan)}</td>
                      <td
                        className="price-selling"
                        style={{ textAlign: "right" }}
                      >
                        {formatRupiah(d.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              style={{
                padding: "14px 16px",
                background: "var(--bg-main)",
                borderRadius: "10px",
                fontSize: "13px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginBottom: 6,
                }}
              >
                <span>Metode Pembayaran:</span>
                <strong style={{ textTransform: "uppercase" }}>
                  {completedTrx.metode_pembayaran}
                </strong>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginBottom: 6,
                }}
              >
                <span>Status Pembayaran:</span>
                <StatusBadge
                  variant={
                    completedTrx.status_pembayaran === "berhasil"
                      ? "success"
                      : completedTrx.status_pembayaran === "gagal"
                      ? "danger"
                      : "warning"
                  }
                >
                  {completedTrx.status_pembayaran}
                </StatusBadge>
              </div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginBottom: 6,
                  fontSize: "14px",
                }}
              >
                <strong>Total Transaksi:</strong>
                <strong style={{ color: "var(--primary-dark)" }}>
                  {formatRupiah(completedTrx.total)}
                </strong>
              </div>
              {completedTrx.uang_diterima !== null && (
                <>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      marginBottom: 4,
                    }}
                  >
                    <span>Uang Tunai Diterima:</span>
                    <span>{formatRupiah(completedTrx.uang_diterima)}</span>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontWeight: 700,
                    }}
                  >
                    <span>Uang Kembalian:</span>
                    <span style={{ color: "var(--primary-dark)" }}>
                      {formatRupiah(completedTrx.kembalian)}
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

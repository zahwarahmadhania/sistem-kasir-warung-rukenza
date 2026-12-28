import { apiRequest } from "./apiClient";

/**
 * Service Transaksi POS, Pembayaran QRIS Mitra / Transfer Manual, dan Refund
 */
export const transactionService = {
  async getTransactions(params = {}, token) {
    const query = new URLSearchParams(params).toString();
    const suffix = query ? `?${query}` : "";
    return apiRequest(`/api/transaksi${suffix}`, {
      method: "GET",
      token,
    });
  },

  async getTransactionById(id, token) {
    return apiRequest(`/api/transaksi/${id}`, {
      method: "GET",
      token,
    });
  },

  async createTransaction(payload, token) {
    return apiRequest("/api/transaksi", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  /**
   * GET /api/pembayaran/qris-info — Informasi QRIS Mitra Warung Rukenza
   */
  async getQrisMitraInfo(token) {
    return apiRequest("/api/pembayaran/qris-info", {
      method: "GET",
      token,
    });
  },

  /**
   * POST /api/transaksi/:id/konfirmasi-pembayaran — Konfirmasi pembayaran QRIS Mitra / Transfer oleh Kasir
   */
  async confirmManualPayment(transaksiId, payload = {}, token) {
    return apiRequest(`/api/transaksi/${transaksiId}/konfirmasi-pembayaran`, {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  /**
   * DELETE /api/transaksi/:id — Soft delete / batalkan transaksi & kembalikan stok otomatis
   */
  async deleteTransaction(transaksiId, token) {
    return apiRequest(`/api/transaksi/${transaksiId}`, {
      method: "DELETE",
      token,
    });
  },

  /**
   * GET /api/pengembalian/transaksi/:id — Info kelayakan & riwayat pengembalian barang satu transaksi
   */
  async getRefundInfo(transaksiId, token) {
    return apiRequest(`/api/pengembalian/transaksi/${transaksiId}`, {
      method: "GET",
      token,
    });
  },

  /**
   * POST /api/pengembalian/transaksi/:id — Proses pengembalian barang (sebagian/penuh)
   */
  async createRefund(transaksiId, payload, token) {
    return apiRequest(`/api/pengembalian/transaksi/${transaksiId}`, {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  /**
   * GET /api/pengembalian — Daftar seluruh riwayat pengembalian barang
   */
  async getAllRefunds(params = {}, token) {
    const query = new URLSearchParams(params).toString();
    const suffix = query ? `?${query}` : "";
    return apiRequest(`/api/pengembalian${suffix}`, {
      method: "GET",
      token,
    });
  },
};

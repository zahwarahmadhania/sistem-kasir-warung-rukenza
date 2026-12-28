import { apiRequest } from "./apiClient";

/**
 * Service Buku Hutang & Pembayaran Cicilan Warung Rukenza
 * - Admin & Kasir:
 *   GET  /api/hutang/ringkasan
 *   GET  /api/hutang
 *   GET  /api/hutang/:id
 *   POST /api/hutang
 *   POST /api/hutang/:id/pembayaran
 * - Khusus Admin:
 *   PUT   /api/hutang/:id
 *   PATCH /api/hutang/:id/batal
 */
export const debtService = {
  async getDebts(params = {}, token) {
    const clean = {};
    if (params && typeof params === "object") {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          clean[k] = String(v).trim();
        }
      }
    }
    const qs = new URLSearchParams(clean).toString();
    return apiRequest(`/api/hutang${qs ? `?${qs}` : ""}`, {
      method: "GET",
      token,
    });
  },

  async getSummary(token) {
    return apiRequest("/api/hutang/ringkasan", {
      method: "GET",
      token,
    });
  },

  async getDebtById(id, token) {
    return apiRequest(`/api/hutang/${id}`, {
      method: "GET",
      token,
    });
  },

  async createDebt(payload, token) {
    return apiRequest("/api/hutang", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  async recordPayment(hutangId, payload, token) {
    return apiRequest(`/api/hutang/${hutangId}/pembayaran`, {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  async updateDebt(id, payload, token) {
    return apiRequest(`/api/hutang/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
      token,
    });
  },

  async cancelDebt(id, alasanBatal, token) {
    return apiRequest(`/api/hutang/${id}/batal`, {
      method: "PATCH",
      body: JSON.stringify({ alasan_batal: alasanBatal }),
      token,
    });
  },
};

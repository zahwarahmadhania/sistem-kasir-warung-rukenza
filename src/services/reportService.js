import { apiRequest } from "./apiClient";

function buildQuerySuffix(params = {}) {
  const clean = {};
  if (params && typeof params === "object") {
    for (const [key, val] of Object.entries(params)) {
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        clean[key] = String(val).trim();
      }
    }
  }
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : "";
}

/**
 * Service Laporan Usaha Warung Rukenza (Khusus Role Admin)
 * Terhubung ke endpoint backend Node.js built-in HTTP & MySQL:
 * - GET /api/laporan/ringkasan
 * - GET /api/laporan/penjualan
 * - GET /api/laporan/pengeluaran
 * - GET /api/laporan/grafik
 */
export const reportService = {
  async getRingkasan(params = {}, token) {
    return apiRequest(`/api/laporan/ringkasan${buildQuerySuffix(params)}`, {
      method: "GET",
      token,
    });
  },

  async getPenjualan(params = {}, token) {
    return apiRequest(`/api/laporan/penjualan${buildQuerySuffix(params)}`, {
      method: "GET",
      token,
    });
  },

  async getPengeluaran(params = {}, token) {
    return apiRequest(`/api/laporan/pengeluaran${buildQuerySuffix(params)}`, {
      method: "GET",
      token,
    });
  },

  async getPengembalian(params = {}, token) {
    return apiRequest(`/api/laporan/pengembalian${buildQuerySuffix(params)}`, {
      method: "GET",
      token,
    });
  },

  async getGrafik(params = {}, token) {
    return apiRequest(`/api/laporan/grafik${buildQuerySuffix(params)}`, {
      method: "GET",
      token,
    });
  },
};

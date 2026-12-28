import { apiRequest } from "./apiClient";

/**
 * Service Pengaturan Warung Rukenza
 * - Akun Pribadi (Admin & Kasir, identitas dari JWT):
 *   GET  /api/pengaturan/akun
 *   PUT  /api/pengaturan/akun
 *   POST /api/pengaturan/ganti-password
 * - Khusus Admin:
 *   GET   /api/pengaturan/pengguna
 *   POST  /api/pengaturan/pengguna
 *   PUT   /api/pengaturan/pengguna/:id
 *   PATCH /api/pengaturan/pengguna/:id/status
 *   POST  /api/pengaturan/pengguna/:id/reset-password
 *   GET   /api/pengaturan/sistem
 *   GET   /api/pengaturan/pembayaran
 */
export const settingsService = {
  // Akun pribadi (Admin & Kasir)
  async getOwnAccount(token) {
    return apiRequest("/api/pengaturan/akun", {
      method: "GET",
      token,
    });
  },

  async updateOwnAccount(payload, token) {
    return apiRequest("/api/pengaturan/akun", {
      method: "PUT",
      body: JSON.stringify(payload),
      token,
    });
  },

  async changeOwnPassword(payload, token) {
    return apiRequest("/api/pengaturan/ganti-password", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  // Manajemen Pengguna Kasir (Admin)
  async getKasirUsers(token) {
    return apiRequest("/api/pengaturan/pengguna", {
      method: "GET",
      token,
    });
  },

  async createKasirUser(payload, token) {
    return apiRequest("/api/pengaturan/pengguna", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  async updateKasirUser(id, payload, token) {
    return apiRequest(`/api/pengaturan/pengguna/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
      token,
    });
  },

  async toggleKasirStatus(id, isActive, token) {
    return apiRequest(`/api/pengaturan/pengguna/${id}/status`, {
      method: "PATCH",
      body: JSON.stringify({ is_active: Boolean(isActive) }),
      token,
    });
  },

  async resetKasirPassword(id, passwordBaru, token) {
    return apiRequest(`/api/pengaturan/pengguna/${id}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password_baru: passwordBaru }),
      token,
    });
  },

  // Informasi Sistem & Pembayaran (Admin)
  async getSystemInfo(token) {
    return apiRequest("/api/pengaturan/sistem", {
      method: "GET",
      token,
    });
  },

  async getPaymentInfo(token) {
    return apiRequest("/api/pengaturan/pembayaran", {
      method: "GET",
      token,
    });
  },
};

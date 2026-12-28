import { apiRequest } from "./apiClient";

export const authService = {
  /**
   * POST /api/login — Tersedia di backend
   */
  async login(username, password) {
    return apiRequest("/api/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
  },

  /**
   * GET /api/auth/me — Tersedia di backend
   */
  async getCurrentUser(token) {
    return apiRequest("/api/auth/me", {
      method: "GET",
      token,
    });
  },

  /**
   * GET /api/dashboard/admin — Tersedia di backend (Role: admin)
   */
  async getAdminDashboard(token) {
    return apiRequest("/api/dashboard/admin", {
      method: "GET",
      token,
    });
  },

  /**
   * GET /api/dashboard/kasir — Tersedia di backend (Role: kasir/admin)
   */
  async getKasirDashboard(token) {
    return apiRequest("/api/dashboard/kasir", {
      method: "GET",
      token,
    });
  },
};

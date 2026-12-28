import { apiRequest } from "./apiClient";

export const productService = {
  /**
   * GET /api/barang — Tersedia di backend (Admin & Kasir)
   */
  async getAllProducts(token) {
    return apiRequest("/api/barang", {
      method: "GET",
      token,
    });
  },

  /**
   * GET /api/barang/:id — Tersedia di backend (Admin & Kasir)
   */
  async getProductById(id, token) {
    return apiRequest(`/api/barang/${id}`, {
      method: "GET",
      token,
    });
  },

  /**
   * POST /api/barang — Tersedia di backend (Admin only)
   */
  async createProduct(payload, token) {
    return apiRequest("/api/barang", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  /**
   * PUT /api/barang/:id — Tersedia di backend (Admin only)
   */
  async updateProduct(id, payload, token) {
    return apiRequest(`/api/barang/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
      token,
    });
  },

  /**
   * DELETE /api/barang/:id — Tersedia di backend (Admin only)
   */
  async deleteProduct(id, token) {
    return apiRequest(`/api/barang/${id}`, {
      method: "DELETE",
      token,
    });
  },
};

import { apiRequest } from "./apiClient";

/**
 * Service Pengeluaran Operasional Warung Rukenza (Khusus Role Admin)
 * Terhubung langsung ke endpoint backend Node.js built-in HTTP & MySQL:
 * - GET    /api/pengeluaran
 * - GET    /api/pengeluaran/:id
 * - GET    /api/pengeluaran/ringkasan
 * - POST   /api/pengeluaran
 * - PUT    /api/pengeluaran/:id
 * - DELETE /api/pengeluaran/:id
 */
export const expenseService = {
  async getExpenses(params = {}, token) {
    const cleanParams = {};
    if (params && typeof params === "object") {
      for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null && String(val).trim() !== "") {
          cleanParams[key] = String(val).trim();
        }
      }
    }
    const query = new URLSearchParams(cleanParams).toString();
    const suffix = query ? `?${query}` : "";
    return apiRequest(`/api/pengeluaran${suffix}`, {
      method: "GET",
      token,
    });
  },

  async getExpenseById(id, token) {
    return apiRequest(`/api/pengeluaran/${id}`, {
      method: "GET",
      token,
    });
  },

  async getExpenseSummary(token) {
    return apiRequest("/api/pengeluaran/ringkasan", {
      method: "GET",
      token,
    });
  },

  async createExpense(payload, token) {
    return apiRequest("/api/pengeluaran", {
      method: "POST",
      body: JSON.stringify(payload),
      token,
    });
  },

  async updateExpense(id, payload, token) {
    return apiRequest(`/api/pengeluaran/${id}`, {
      method: "PUT",
      body: JSON.stringify(payload),
      token,
    });
  },

  async deleteExpense(id, token) {
    return apiRequest(`/api/pengeluaran/${id}`, {
      method: "DELETE",
      token,
    });
  },
};

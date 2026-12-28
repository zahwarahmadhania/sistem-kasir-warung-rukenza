export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:3000";

export function getAuthToken() {
  return (
    sessionStorage.getItem("token") || localStorage.getItem("token") || null
  );
}

export async function apiRequest(endpoint, options = {}) {
  const token = options.token || getAuthToken();
  const headers = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
  });

  let data;
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const error = new Error(
      data.message || `Permintaan gagal (Status HTTP: ${response.status})`
    );
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

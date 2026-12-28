const {
  getAdminDashboard,
  getKasirDashboard,
} = require("../controllers/dashboardController");

async function handleDashboard(req, res, pathname) {
  // 1. Dashboard Admin: GET /api/dashboard/admin
  if (pathname === "/api/dashboard/admin") {
    if (req.method !== "GET") {
      res.writeHead(405, {
        "Content-Type": "application/json; charset=utf-8",
        Allow: "GET, OPTIONS",
      });
      res.end(JSON.stringify({ message: "Gunakan metode GET." }));
      return true;
    }
    await getAdminDashboard(req, res);
    return true;
  }

  // 2. Dashboard Kasir: GET /api/dashboard/kasir
  if (pathname === "/api/dashboard/kasir") {
    if (req.method !== "GET") {
      res.writeHead(405, {
        "Content-Type": "application/json; charset=utf-8",
        Allow: "GET, OPTIONS",
      });
      res.end(JSON.stringify({ message: "Gunakan metode GET." }));
      return true;
    }
    await getKasirDashboard(req, res);
    return true;
  }

  return false;
}

module.exports = handleDashboard;

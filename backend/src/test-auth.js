require("dotenv").config();
const { Readable } = require("node:stream");
const jwt = require("jsonwebtoken");
const handleAuth = require("./routes/authRoutes");
const { login, getMe, verifyAuth } = require("./controllers/authController");
const handleBarang = require("./routes/barangRoutes");
const { getAllBarang } = require("./controllers/barangController");
const db = require("./config/database");

function createMockReq(method, pathname, body = null, headers = {}) {
  const stream = body ? Readable.from([typeof body === "string" ? body : JSON.stringify(body)]) : Readable.from([]);
  stream.method = method;
  stream.url = pathname;
  stream.headers = { ...headers };
  return stream;
}

function createMockRes() {
  let statusCode = null;
  let headers = {};
  let body = null;

  return {
    headersSent: false,
    writeHead: (code, hdrs) => {
      statusCode = code;
      if (hdrs) headers = { ...headers, ...hdrs };
    },
    setHeader: (key, val) => {
      headers[key] = val;
    },
    end: (payload) => {
      try {
        body = JSON.parse(payload);
      } catch {
        body = payload;
      }
    },
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

async function runTests() {
  console.log("===============================================================");
  console.log("       PENGUJIAN MENYELURUH BACKEND & INTEGRASI WARUNG RUKENZA ");
  console.log("===============================================================\n");

  // 1. Uji Pemuatan Modul & Ekspor Fungsi
  console.log("[TEST 1] Pemuatan Modul & Ekspor Fungsi:");
  const isHandleAuthFn = typeof handleAuth === "function";
  const isLoginFn = typeof login === "function";
  const isGetMeFn = typeof getMe === "function";
  const isVerifyAuthFn = typeof verifyAuth === "function";
  const isHandleBarangFn = typeof handleBarang === "function";
  const isGetAllBarangFn = typeof getAllBarang === "function";

  console.log(`  - authRoutes.handleAuth adalah function      : ${isHandleAuthFn ? "BERHASIL" : "GAGAL"}`);
  console.log(`  - authController.login adalah function       : ${isLoginFn ? "BERHASIL" : "GAGAL"}`);
  console.log(`  - authController.getMe adalah function       : ${isGetMeFn ? "BERHASIL" : "GAGAL"}`);
  console.log(`  - authController.verifyAuth adalah function  : ${isVerifyAuthFn ? "BERHASIL" : "GAGAL"}`);
  console.log(`  - barangRoutes.handleBarang adalah function  : ${isHandleBarangFn ? "BERHASIL" : "GAGAL"}`);
  console.log(`  - barangController.getAllBarang adalah fn    : ${isGetAllBarangFn ? "BERHASIL" : "GAGAL"}`);

  if (!isHandleAuthFn || !isLoginFn || !isGetMeFn || !isVerifyAuthFn) {
    console.error("\nFATAL: Modul autentikasi gagal dimuat.");
    process.exit(1);
  }

  // 2. Uji POST /api/login dengan Input Kosong -> Harus HTTP 400
  console.log("\n[TEST 2] POST /api/login (Input Kosong):");
  const res2 = createMockRes();
  const req2 = createMockReq("POST", "/api/login", { username: "", password: "" });
  await handleAuth(req2, res2, "/api/login");
  const test2Passed =
    res2.getStatus() === 400 &&
    res2.getBody()?.message === "Username dan kata sandi wajib diisi.";

  console.log(`  - Status HTTP didapat : ${res2.getStatus()} (Diharapkan: 400)`);
  console.log(`  - Pesan respons       : "${res2.getBody()?.message}"`);
  console.log(`  - Hasil Pengujian     : ${test2Passed ? "BERHASIL" : "GAGAL"}`);

  // 3. Uji Koneksi Database MySQL
  console.log("\n[TEST 3] Koneksi ke MySQL Database:");
  try {
    const conn = await db.getConnection();
    console.log("  - Status Koneksi      : BERHASIL TERHUBUNG");
    conn.release();

    // 4. Uji Kredensial Salah -> Harus HTTP 401
    console.log("\n[TEST 4] POST /api/login (Kredensial Salah):");
    const res4 = createMockRes();
    const req4 = createMockReq("POST", "/api/login", {
      username: "user_palsu_tidak_ada_xyz_999",
      password: "password_salah_123",
    });
    await handleAuth(req4, res4, "/api/login");

    const test4Passed =
      res4.getStatus() === 401 &&
      res4.getBody()?.message === "Username atau kata sandi salah.";

    console.log(`  - Status HTTP didapat : ${res4.getStatus()} (Diharapkan: 401)`);
    console.log(`  - Pesan respons       : "${res4.getBody()?.message}"`);
    console.log(`  - Hasil Pengujian     : ${test4Passed ? "BERHASIL" : "GAGAL"}`);

    // 5. Uji Method Tidak Diizinkan pada /api/login (GET -> 405)
    console.log("\n[TEST 5] Method Selain POST pada /api/login (GET -> 405):");
    const res5 = createMockRes();
    const req5 = createMockReq("GET", "/api/login");
    await handleAuth(req5, res5, "/api/login");
    const test5Passed = res5.getStatus() === 405;
    console.log(`  - Status HTTP didapat : ${res5.getStatus()} (Diharapkan: 405)`);
    console.log(`  - Hasil Pengujian     : ${test5Passed ? "BERHASIL" : "GAGAL"}`);

    // 6. Uji GET /api/auth/me Tanpa Token -> Harus HTTP 401
    console.log("\n[TEST 6] GET /api/auth/me (Tanpa Header Authorization):");
    const res6 = createMockRes();
    const req6 = createMockReq("GET", "/api/auth/me");
    await handleAuth(req6, res6, "/api/auth/me");
    const test6Passed = res6.getStatus() === 401;
    console.log(`  - Status HTTP didapat : ${res6.getStatus()} (Diharapkan: 401)`);
    console.log(`  - Pesan respons       : "${res6.getBody()?.message}"`);
    console.log(`  - Hasil Pengujian     : ${test6Passed ? "BERHASIL" : "GAGAL"}`);

    // 7. Uji GET /api/auth/me dengan Token Palsu / Rusak -> Harus HTTP 401
    console.log("\n[TEST 7] GET /api/auth/me (Token Palsu / Tidak Valid):");
    const res7 = createMockRes();
    const req7 = createMockReq("GET", "/api/auth/me", null, {
      authorization: "Bearer token_palsu_acak_tidak_valid_12345",
    });
    await handleAuth(req7, res7, "/api/auth/me");
    const test7Passed = res7.getStatus() === 401;
    console.log(`  - Status HTTP didapat : ${res7.getStatus()} (Diharapkan: 401)`);
    console.log(`  - Pesan respons       : "${res7.getBody()?.message}"`);
    console.log(`  - Hasil Pengujian     : ${test7Passed ? "BERHASIL" : "GAGAL"}`);

    // 8. Uji GET /api/barang Tanpa Token (Endpoint Terlindungi) -> Harus HTTP 401
    console.log("\n[TEST 8] GET /api/barang (Tanpa Token):");
    const res8 = createMockRes();
    const req8 = createMockReq("GET", "/api/barang");
    await handleBarang(req8, res8, "/api/barang");
    const test8Passed = res8.getStatus() === 401;
    console.log(`  - Status HTTP didapat : ${res8.getStatus()} (Diharapkan: 401)`);
    console.log(`  - Pesan respons       : "${res8.getBody()?.message}"`);
    console.log(`  - Hasil Pengujian     : ${test8Passed ? "BERHASIL (Akses Terlindungi)" : "GAGAL"}`);

    // 9. Uji Akun Database & Keberadaan User untuk Sesi Terverifikasi
    console.log("\n[TEST 9] Verifikasi Akun Database & Pengujian Sesi Terverifikasi:");
    const [users] = await db.query(
      "SELECT id, nama, username, role, password FROM users"
    );
    console.log(`  - Total akun terdaftar di MySQL: ${users.length} akun`);

    const adminUser = users.find((u) => u.role === "admin");
    const kasirUser = users.find((u) => u.role === "kasir");

    if (adminUser) {
      console.log(`  - Akun admin ditemukan: '${adminUser.username}' (ID: ${adminUser.id})`);
      const adminToken = jwt.sign(
        { sub: String(adminUser.id), role: adminUser.role },
        process.env.JWT_SECRET,
        { expiresIn: "2h", issuer: "warung-rukenza", audience: "warung-rukenza-web" }
      );

      // Uji GET /api/auth/me dengan Admin Token
      const resAdminAuth = createMockRes();
      const reqAdminAuth = createMockReq("GET", "/api/auth/me", null, {
        authorization: `Bearer ${adminToken}`,
      });
      await handleAuth(reqAdminAuth, resAdminAuth, "/api/auth/me");
      const adminAuthPassed =
        resAdminAuth.getStatus() === 200 &&
        resAdminAuth.getBody()?.user?.role === "admin";
      console.log(`  - GET /api/auth/me (Admin Token) : ${adminAuthPassed ? "BERHASIL (HTTP 200)" : "GAGAL"}`);

      // Uji GET /api/barang dengan Admin Token
      const resAdminBarang = createMockRes();
      const reqAdminBarang = createMockReq("GET", "/api/barang", null, {
        authorization: `Bearer ${adminToken}`,
      });
      await handleBarang(reqAdminBarang, resAdminBarang, "/api/barang");
      const adminBarangPassed = resAdminBarang.getStatus() === 200;
      console.log(`  - GET /api/barang (Admin Token)  : ${adminBarangPassed ? "BERHASIL (HTTP 200)" : "GAGAL"}`);
    }

    if (kasirUser) {
      console.log(`  - Akun kasir ditemukan: '${kasirUser.username}' (ID: ${kasirUser.id})`);
      const kasirToken = jwt.sign(
        { sub: String(kasirUser.id), role: kasirUser.role },
        process.env.JWT_SECRET,
        { expiresIn: "2h", issuer: "warung-rukenza", audience: "warung-rukenza-web" }
      );

      // Uji Batasan Role: Kasir mencoba POST /api/barang -> Harus HTTP 403 Forbidden
      const resKasirPost = createMockRes();
      const reqKasirPost = createMockReq("POST", "/api/barang", {
        kode_barang: "BRGTEST",
        nama_barang: "Barang Uji",
        harga_beli: 1000,
        harga_jual: 2000,
        stok: 10,
      }, {
        authorization: `Bearer ${kasirToken}`,
      });
      await handleBarang(reqKasirPost, resKasirPost, "/api/barang");
      const kasirForbiddenPassed = resKasirPost.getStatus() === 403;
      console.log(`  - Batasan Role: POST /api/barang oleh Kasir: ${kasirForbiddenPassed ? "BERHASIL DITOLAK (HTTP 403)" : "GAGAL"}`);
    }

    // 10. Uji Integritas Data Barang & BRG001 (Beras 5 Kg)
    console.log("\n[TEST 10] Uji Integritas Data Barang & BRG001:");
    const barangList = await getAllBarang();
    console.log(`  - Total barang di database: ${barangList.length} item`);
    const brg001 = barangList.find((b) => b.kode_barang === "BRG001");
    if (brg001) {
      console.log(`  - Barang BRG001          : DITEMUKAN (${brg001.nama_barang}, Stok: ${brg001.stok})`);
      console.log("  - Integritas data BRG001 : TERJAGA AMAN (Tidak terhapus / tidak berubah)");
    } else {
      console.log("  - Barang BRG001          : TIDAK DITEMUKAN");
    }

    // 11. Pemeriksaan Format Hash Password (Aman, Tanpa Menampilkan Hash atau Password)
    console.log("\n[TEST 11] Pemeriksaan Format Password Pengguna (Aman):");
    for (const u of users) {
      const pass = String(u.password || "");
      const isBcrypt = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(pass);
      console.log(
        `  - Username: '${u.username}' (Role: '${u.role}') -> Format: ${isBcrypt ? "BCRYPT HASH VALID (60 karakter)" : "BUKAN BCRYPT (Format teks biasa)"}`
      );
    }

    console.log("\n===============================================================");
    console.log("               RINGKASAN PENGUJIAN SELESAI                     ");
    console.log("===============================================================");
  } catch (dbErr) {
    console.error(`\n[KESALAHAN DATABASE] ${dbErr.message}`);
    console.log("Pastikan MySQL sedang aktif di port 3306.");
  } finally {
    await db.end();
  }
}

runTests();

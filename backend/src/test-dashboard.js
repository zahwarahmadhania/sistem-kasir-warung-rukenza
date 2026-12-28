const path = require("node:path");
require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
const { Readable } = require("node:stream");
const jwt = require("jsonwebtoken");
const db = require("./config/database");
const handleAuth = require("./routes/authRoutes");
const handleBarang = require("./routes/barangRoutes");
const handleDashboard = require("./routes/dashboardRoutes");
const handleTransaksi = require("./routes/transaksiRoutes");
const { getAllBarang } = require("./controllers/barangController");
const {
  midtransConfig,
  computeMidtransSignature,
} = require("./config/midtrans");

function createMockReq(method, pathname, body = null, headers = {}) {
  const stream = body
    ? Readable.from([typeof body === "string" ? body : JSON.stringify(body)])
    : Readable.from([]);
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

async function runDashboardIntegrationTests() {
  console.log("===============================================================");
  console.log("   PENGUJIAN INTEGRASI LENGKAP DASHBOARD ADMIN & KASIR WARUNG  ");
  console.log("===============================================================\n");

  let allPassed = true;

  try {
    // 0. Uji Koneksi Database & Verifikasi Skema Aktual
    const conn = await db.getConnection();
    console.log("[TAHAP 0] Koneksi Database MySQL: TERHUBUNG");
    const [trxCols] = await conn.query("DESCRIBE transaksi");
    const trxFields = trxCols.map((c) => c.Field);
    console.log(`  - Kolom tabel transaksi: ${trxFields.join(", ")}`);
    conn.release();

    // Ambil data users dari database
    const [users] = await db.query(
      "SELECT id, nama, username, role, password FROM users"
    );
    const adminUser = users.find((u) => u.role === "admin");
    const kasirUser = users.find((u) => u.role === "kasir");

    console.log(`  - Akun terdaftar di MySQL: ${users.length} akun`);
    console.log(`  - Admin: '${adminUser?.username}' (ID: ${adminUser?.id})`);
    console.log(`  - Kasir: '${kasirUser?.username}' (ID: ${kasirUser?.id})`);

    const secret = process.env.JWT_SECRET;
    const adminToken = jwt.sign(
      { sub: String(adminUser.id), role: adminUser.role },
      secret,
      { expiresIn: "2h", issuer: "warung-rukenza", audience: "warung-rukenza-web" }
    );

    const kasirToken = jwt.sign(
      { sub: String(kasirUser.id), role: kasirUser.role },
      secret,
      { expiresIn: "2h", issuer: "warung-rukenza", audience: "warung-rukenza-web" }
    );

    const expiredToken = jwt.sign(
      { sub: String(adminUser.id), role: adminUser.role },
      secret,
      { expiresIn: "-1s", issuer: "warung-rukenza", audience: "warung-rukenza-web" }
    );

    // =========================================================================
    // TEST 0.5: Verifikasi Endpoint Sesi /api/auth/me untuk Admin & Kasir
    // =========================================================================
    console.log("\n[TEST 0.5] Verifikasi Sesi JWT (/api/auth/me) Admin & Kasir:");
    const resMeAdmin = createMockRes();
    await handleAuth(
      createMockReq("GET", "/api/auth/me", null, {
        authorization: `Bearer ${adminToken}`,
      }),
      resMeAdmin,
      "/api/auth/me"
    );
    const resMeKasir = createMockRes();
    await handleAuth(
      createMockReq("GET", "/api/auth/me", null, {
        authorization: `Bearer ${kasirToken}`,
      }),
      resMeKasir,
      "/api/auth/me"
    );
    const testMePassed =
      resMeAdmin.getStatus() === 200 &&
      resMeAdmin.getBody()?.user?.role === "admin" &&
      resMeKasir.getStatus() === 200 &&
      resMeKasir.getBody()?.user?.role === "kasir";
    console.log(`  - GET /api/auth/me (Admin): HTTP ${resMeAdmin.getStatus()} (role: ${resMeAdmin.getBody()?.user?.role})`);
    console.log(`  - GET /api/auth/me (Kasir): HTTP ${resMeKasir.getStatus()} (role: ${resMeKasir.getBody()?.user?.role})`);
    console.log(`  - Status Test 0.5: ${testMePassed ? "BERHASIL" : "GAGAL"}`);
    if (!testMePassed) allPassed = false;

    // =========================================================================
    // TEST 1: Akses Endpoint Tanpa Token -> HTTP 401
    // =========================================================================
    console.log("\n[TEST 1] Akses Endpoint Dashboard Tanpa Token (Harus HTTP 401):");
    const res1a = createMockRes();
    const req1a = createMockReq("GET", "/api/dashboard/admin");
    await handleDashboard(req1a, res1a, "/api/dashboard/admin");

    const res1b = createMockRes();
    const req1b = createMockReq("GET", "/api/dashboard/kasir");
    await handleDashboard(req1b, res1b, "/api/dashboard/kasir");

    const test1Passed = res1a.getStatus() === 401 && res1b.getStatus() === 401;
    console.log(`  - GET /api/dashboard/admin (Tanpa Token): ${res1a.getStatus()} (${res1a.getBody()?.message})`);
    console.log(`  - GET /api/dashboard/kasir (Tanpa Token): ${res1b.getStatus()} (${res1b.getBody()?.message})`);
    console.log(`  - Status Test 1: ${test1Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test1Passed) allPassed = false;

    // =========================================================================
    // TEST 2: Akses Menggunakan Token Tidak Valid atau Kedaluwarsa -> HTTP 401
    // =========================================================================
    console.log("\n[TEST 2] Akses dengan Token Tidak Valid & Kedaluwarsa (Harus HTTP 401):");
    const res2a = createMockRes();
    const req2a = createMockReq("GET", "/api/dashboard/admin", null, {
      authorization: "Bearer token_acak_forged_xyz_invalid",
    });
    await handleDashboard(req2a, res2a, "/api/dashboard/admin");

    const res2b = createMockRes();
    const req2b = createMockReq("GET", "/api/dashboard/admin", null, {
      authorization: `Bearer ${expiredToken}`,
    });
    await handleDashboard(req2b, res2b, "/api/dashboard/admin");

    const test2Passed = res2a.getStatus() === 401 && res2b.getStatus() === 401;
    console.log(`  - Token Rusak/Palsu   : HTTP ${res2a.getStatus()} ("${res2a.getBody()?.message}")`);
    console.log(`  - Token Kedaluwarsa   : HTTP ${res2b.getStatus()} ("${res2b.getBody()?.message}")`);
    console.log(`  - Status Test 2: ${test2Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test2Passed) allPassed = false;

    // =========================================================================
    // TEST 3: Pembatasan Role: Kasir Mengakses Dashboard Admin -> HTTP 403 Forbidden
    // =========================================================================
    console.log("\n[TEST 3] Pembatasan Role: Akun Kasir Mengakses Dashboard Admin (Harus HTTP 403):");
    const res3 = createMockRes();
    const req3 = createMockReq("GET", "/api/dashboard/admin", null, {
      authorization: `Bearer ${kasirToken}`,
    });
    await handleDashboard(req3, res3, "/api/dashboard/admin");

    const test3Passed =
      res3.getStatus() === 403 &&
      res3.getBody()?.message?.includes("Akses ditolak");
    console.log(`  - Status HTTP didapat : ${res3.getStatus()} (Diharapkan: 403)`);
    console.log(`  - Pesan respons       : "${res3.getBody()?.message}"`);
    console.log(`  - Status Test 3: ${test3Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test3Passed) allPassed = false;

    // =========================================================================
    // TEST 4: Dashboard Admin dengan Token Admin -> HTTP 200 & Data Riil MySQL
    // =========================================================================
    console.log("\n[TEST 4] Akses Dashboard Admin dengan Token Sah (Harus HTTP 200 & Data Riil):");
    const res4 = createMockRes();
    const req4 = createMockReq("GET", "/api/dashboard/admin", null, {
      authorization: `Bearer ${adminToken}`,
    });
    await handleDashboard(req4, res4, "/api/dashboard/admin");

    const body4 = res4.getBody();
    const ringkasanAdmin = body4?.data?.ringkasan;
    const modulStatus = body4?.data?.modul_status;
    const test4Passed =
      res4.getStatus() === 200 &&
      typeof ringkasanAdmin?.total_jenis_barang === "number" &&
      typeof ringkasanAdmin?.total_stok_barang === "number" &&
      typeof ringkasanAdmin?.total_penjualan === "number" &&
      typeof ringkasanAdmin?.total_transaksi_berhasil === "number" &&
      Array.isArray(body4?.data?.barang_stok_menipis) &&
      Array.isArray(body4?.data?.transaksi_terbaru) &&
      typeof modulStatus?.pengeluaran === "boolean" &&
      typeof modulStatus?.laporan === "boolean";

    console.log(`  - Status HTTP didapat     : ${res4.getStatus()} (Diharapkan: 200)`);
    console.log(`  - Total Jenis Barang      : ${ringkasanAdmin?.total_jenis_barang} jenis`);
    console.log(`  - Total Stok Fisik        : ${ringkasanAdmin?.total_stok_barang} unit`);
    console.log(`  - Barang Stok Menipis     : ${ringkasanAdmin?.stok_menipis_count} produk`);
    console.log(`  - Total Transaksi Berhasil: ${ringkasanAdmin?.total_transaksi_berhasil} transaksi`);
    console.log(`  - Total Penjualan Riil    : Rp ${ringkasanAdmin?.total_penjualan}`);
    console.log(`  - Modul Pengeluaran/Laporan: ${modulStatus?.pengeluaran ? "Tersedia" : "Belum"} / ${modulStatus?.laporan ? "Tersedia" : "Belum"}`);
    console.log(`  - Status Test 4: ${test4Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test4Passed) allPassed = false;

    // =========================================================================
    // TEST 5: Dashboard Kasir dengan Token Kasir -> HTTP 200 & Sanitasi Harga Beli
    // =========================================================================
    console.log("\n[TEST 5] Akses Dashboard Kasir & Sanitasi Data Sensitif:");
    const res5 = createMockRes();
    const req5 = createMockReq("GET", "/api/dashboard/kasir", null, {
      authorization: `Bearer ${kasirToken}`,
    });
    await handleDashboard(req5, res5, "/api/dashboard/kasir");

    const body5 = res5.getBody();
    const ringkasanKasir = body5?.data?.ringkasan_hari_ini;
    const barangTersedia = body5?.data?.barang_tersedia || [];
    const hasHargaBeliLeak = barangTersedia.some((b) => "harga_beli" in b);

    const test5Passed =
      res5.getStatus() === 200 &&
      typeof ringkasanKasir?.total_penjualan_hari_ini === "number" &&
      typeof ringkasanKasir?.total_transaksi_berhasil === "number" &&
      typeof ringkasanKasir?.rata_rata_transaksi === "number" &&
      Array.isArray(barangTersedia) &&
      Array.isArray(body5?.data?.riwayat_transaksi) &&
      body5?.data?.kasir?.username === kasirUser.username &&
      !hasHargaBeliLeak;

    console.log(`  - Status HTTP didapat         : ${res5.getStatus()} (Diharapkan: 200)`);
    console.log(`  - Akun Kasir Terverifikasi    : ${body5?.data?.kasir?.nama} (@${body5?.data?.kasir?.username})`);
    console.log(`  - Penjualan Hari Ini          : Rp ${ringkasanKasir?.total_penjualan_hari_ini}`);
    console.log(`  - Transaksi Berhasil Hari Ini : ${ringkasanKasir?.total_transaksi_berhasil} transaksi`);
    console.log(`  - Rata-rata Transaksi         : Rp ${ringkasanKasir?.rata_rata_transaksi}`);
    console.log(`  - Total Barang Siap Jual      : ${barangTersedia.length} produk`);
    console.log(`  - Proteksi harga_beli (Kasir) : ${!hasHargaBeliLeak ? "TERJAGA (harga_beli tidak dikirim)" : "BOCOR (Perlu diperbaiki)"}`);
    console.log(`  - Status Test 5: ${test5Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test5Passed) allPassed = false;

    // =========================================================================
    // TEST 6: Integritas Tabel Barang di MySQL
    // =========================================================================
    console.log("\n[TEST 6] Pemeriksaan Integritas Data Barang di MySQL:");
    const barangList = await getAllBarang();
    const test6Passed =
      Array.isArray(barangList) &&
      barangList.every(
        (b) => Number(b.stok) >= 0 && Number(b.harga_jual) >= 0
      );

    console.log(`  - Total Barang di Database    : ${barangList.length} item`);
    if (barangList.length > 0) {
      console.log(
        `  - Contoh Barang Aktif         : "${barangList[0].nama_barang}" (${barangList[0].kode_barang}), Stok: ${barangList[0].stok}`
      );
    }
    console.log(`  - Status Test 6: ${test6Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test6Passed) allPassed = false;

    // =========================================================================
    // TEST 7: Pembatasan Mutasi Barang: Kasir Tidak Boleh Menambah/Mengubah Barang
    // =========================================================================
    console.log("\n[TEST 7] Pembatasan Mutasi Barang oleh Kasir (Harus HTTP 403):");
    const res7 = createMockRes();
    const req7 = createMockReq("POST", "/api/barang", {
      kode_barang: "BRGILIK",
      nama_barang: "Barang Ilegal",
      harga_beli: 1000,
      harga_jual: 2000,
      stok: 5,
    }, {
      authorization: `Bearer ${kasirToken}`,
    });
    await handleBarang(req7, res7, "/api/barang");

    const test7Passed = res7.getStatus() === 403;
    console.log(`  - Status HTTP didapat : ${res7.getStatus()} (Diharapkan: 403)`);
    console.log(`  - Pesan respons       : "${res7.getBody()?.message}"`);
    console.log(`  - Status Test 7: ${test7Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test7Passed) allPassed = false;

    // =========================================================================
    // TEST 8: Verifikasi Metode HTTP (Method Not Allowed 405)
    // =========================================================================
    console.log("\n[TEST 8] Method Not Allowed pada Dashboard (POST -> 405):");
    const res8 = createMockRes();
    const req8 = createMockReq("POST", "/api/dashboard/admin", null, {
      authorization: `Bearer ${adminToken}`,
    });
    await handleDashboard(req8, res8, "/api/dashboard/admin");

    const test8Passed = res8.getStatus() === 405;
    console.log(`  - Status HTTP didapat : ${res8.getStatus()} (Diharapkan: 405)`);
    console.log(`  - Status Test 8: ${test8Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test8Passed) allPassed = false;

    // =========================================================================
    // TEST 9: Siklus Lengkap CRUD Kelola Barang oleh Admin (Tampil, Validasi, Tambah, Duplikat, Edit, Hapus)
    // =========================================================================
    console.log("\n[TEST 9] Siklus Lengkap CRUD Kelola Barang oleh Administrator:");
    // Bersihkan sisa data uji jika pernah ada
    await db.query("DELETE FROM barang WHERE kode_barang = 'BRG_UJI_999'");

    // 9A. Validasi input negatif -> harus HTTP 400
    const res9Neg = createMockRes();
    await handleBarang(
      createMockReq(
        "POST",
        "/api/barang",
        {
          kode_barang: "BRG_UJI_999",
          nama_barang: "Barang Negatif",
          kategori: "Uji",
          harga_beli: -5000,
          harga_jual: 10000,
          stok: 5,
        },
        { authorization: `Bearer ${adminToken}` }
      ),
      res9Neg,
      "/api/barang"
    );

    // 9B. Tambah barang baru yang valid -> harus HTTP 201
    const res9Create = createMockRes();
    await handleBarang(
      createMockReq(
        "POST",
        "/api/barang",
        {
          kode_barang: "BRG_UJI_999",
          nama_barang: "Minyak Goreng Uji 1L",
          kategori: "Sembako",
          harga_beli: 14000,
          harga_jual: 16500,
          stok: 3,
        },
        { authorization: `Bearer ${adminToken}` }
      ),
      res9Create,
      "/api/barang"
    );
    const createdItem = res9Create.getBody()?.data;

    // 9C. Uji duplikasi kode_barang -> harus HTTP 409 Conflict
    const res9Dup = createMockRes();
    await handleBarang(
      createMockReq(
        "POST",
        "/api/barang",
        {
          kode_barang: "brg_uji_999",
          nama_barang: "Barang Duplikat",
          kategori: "Sembako",
          harga_beli: 10000,
          harga_jual: 12000,
          stok: 5,
        },
        { authorization: `Bearer ${adminToken}` }
      ),
      res9Dup,
      "/api/barang"
    );

    // 9D. Edit barang (PUT /api/barang/:id) -> harus HTTP 200
    const res9Update = createMockRes();
    await handleBarang(
      createMockReq(
        "PUT",
        `/api/barang/${createdItem?.id}`,
        {
          kode_barang: "BRG_UJI_999",
          nama_barang: "Minyak Goreng Uji 1L (Updated)",
          kategori: "Sembako",
          harga_beli: 14500,
          harga_jual: 17500,
          stok: 12,
        },
        { authorization: `Bearer ${adminToken}` }
      ),
      res9Update,
      `/api/barang/${createdItem?.id}`
    );
    const updatedItem = res9Update.getBody()?.data;

    // 9E. Hapus barang (DELETE /api/barang/:id) -> harus HTTP 200
    const res9Delete = createMockRes();
    await handleBarang(
      createMockReq("DELETE", `/api/barang/${createdItem?.id}`, null, {
        authorization: `Bearer ${adminToken}`,
      }),
      res9Delete,
      `/api/barang/${createdItem?.id}`
    );

    const test9Passed =
      res9Neg.getStatus() === 400 &&
      res9Create.getStatus() === 201 &&
      Boolean(createdItem?.id) &&
      res9Dup.getStatus() === 409 &&
      res9Update.getStatus() === 200 &&
      Number(updatedItem?.harga_jual) === 17500 &&
      Number(updatedItem?.stok) === 12 &&
      res9Delete.getStatus() === 200;

    console.log(`  - Validasi Harga/Stok Negatif : HTTP ${res9Neg.getStatus()} (Diharapkan: 400)`);
    console.log(`  - Tambah Barang (POST)        : HTTP ${res9Create.getStatus()} (ID: ${createdItem?.id}, Kode: ${createdItem?.kode_barang})`);
    console.log(`  - Tolak Kode Duplikat (POST)  : HTTP ${res9Dup.getStatus()} ("${res9Dup.getBody()?.message}")`);
    console.log(`  - Edit Barang (PUT)           : HTTP ${res9Update.getStatus()} (Harga Jual: ${updatedItem?.harga_jual}, Stok: ${updatedItem?.stok})`);
    console.log(`  - Hapus Barang (DELETE)       : HTTP ${res9Delete.getStatus()} (Diharapkan: 200)`);
    console.log(`  - Status Test 9: ${test9Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test9Passed) allPassed = false;

    // =========================================================================
    // TEST 10: Pengujian Lengkap Transaksi Kasir (POS) & Riwayat Transaksi
    // =========================================================================
    console.log("\n[TEST 10] Pengujian Lengkap POS, Validasi Stok, Pembayaran Tunai, & Riwayat:");
    // Buat 1 barang uji sementara khusus untuk simulasi POS
    await db.query("DELETE FROM barang WHERE kode_barang = 'BRG_POS_UJI'");
    const [posInsert] = await db.query(
      `INSERT INTO barang (kode_barang, nama_barang, kategori, harga_beli, harga_jual, stok)
       VALUES ('BRG_POS_UJI', 'Gula Pasir POS 1Kg', 'Sembako', 13000, 16000, 10)`
    );
    const posBarangId = posInsert.insertId;

    // 10A. Tolak pembelian melebihi stok tersedia (Stok: 10, Diminta: 25) -> HTTP 400
    const res10OverStock = createMockRes();
    await handleTransaksi(
      createMockReq(
        "POST",
        "/api/transaksi",
        {
          items: [{ barang_id: posBarangId, jumlah: 25 }],
          metode_pembayaran: "tunai",
          uang_diterima: 500000,
        },
        { authorization: `Bearer ${kasirToken}` }
      ),
      res10OverStock,
      "/api/transaksi"
    );

    // 10B. Tolak pembayaran tunai yang uangnya kurang (Total: 2 x 16000 = 32000, Bayar: 20000) -> HTTP 400
    const res10UnderPay = createMockRes();
    await handleTransaksi(
      createMockReq(
        "POST",
        "/api/transaksi",
        {
          items: [{ barang_id: posBarangId, jumlah: 2 }],
          metode_pembayaran: "tunai",
          uang_diterima: 20000,
        },
        { authorization: `Bearer ${kasirToken}` }
      ),
      res10UnderPay,
      "/api/transaksi"
    );

    // 10C. Pembayaran tunai valid (2 x 16000 = 32000, Bayar: 50000 -> Kembalian: 18000, Stok: 10 -> 8) -> HTTP 201
    // Sekaligus uji bahwa harga palsu dari frontend (harga_jual: 100) DIABAIKAN oleh backend!
    const uniqueIdempKey = `test-idemp-${Date.now()}`;
    const res10Success = createMockRes();
    await handleTransaksi(
      createMockReq(
        "POST",
        "/api/transaksi",
        {
          items: [{ barang_id: posBarangId, jumlah: 2, harga_jual: 100 }],
          total: 200,
          metode_pembayaran: "tunai",
          uang_diterima: 50000,
          idempotency_key: uniqueIdempKey,
        },
        { authorization: `Bearer ${kasirToken}` }
      ),
      res10Success,
      "/api/transaksi"
    );
    const trxCreated = res10Success.getBody()?.data;

    // 10D. Cegah transaksi ganda dengan idempotency_key yang sama -> HTTP 409 Conflict
    const res10Duplicate = createMockRes();
    await handleTransaksi(
      createMockReq(
        "POST",
        "/api/transaksi",
        {
          items: [{ barang_id: posBarangId, jumlah: 2 }],
          metode_pembayaran: "tunai",
          uang_diterima: 50000,
          idempotency_key: uniqueIdempKey,
        },
        { authorization: `Bearer ${kasirToken}` }
      ),
      res10Duplicate,
      "/api/transaksi"
    );

    // 10E. Verifikasi stok barang di MySQL berkurang dari 10 menjadi 8
    const [afterStockRows] = await db.query(
      "SELECT stok FROM barang WHERE id = ?",
      [posBarangId]
    );
    const stokSetelahTransaksi = Number(afterStockRows[0]?.stok);

    // 10F. Verifikasi Riwayat Transaksi Kasir (GET /api/transaksi) menampilkan transaksi beserta detail_barang
    const res10History = createMockRes();
    await handleTransaksi(
      createMockReq("GET", "/api/transaksi", null, {
        authorization: `Bearer ${kasirToken}`,
      }),
      res10History,
      "/api/transaksi"
    );
    const historyList = res10History.getBody()?.data || [];
    const foundInHistory = historyList.find((t) => t.id === trxCreated?.id);

    // Bersihkan data transaksi uji dan barang uji agar database tetap bersih seperti semula
    if (trxCreated?.id) {
      await db.query("DELETE FROM transaksi_detail WHERE transaksi_id = ?", [
        trxCreated.id,
      ]);
      await db.query("DELETE FROM transaksi WHERE id = ?", [trxCreated.id]);
    }
    await db.query("DELETE FROM barang WHERE id = ?", [posBarangId]);

    const test10Passed =
      res10OverStock.getStatus() === 400 &&
      res10UnderPay.getStatus() === 400 &&
      res10Success.getStatus() === 201 &&
      Number(trxCreated?.total) === 32000 &&
      Number(trxCreated?.kembalian) === 18000 &&
      trxCreated?.status_pembayaran === "berhasil" &&
      res10Duplicate.getStatus() === 409 &&
      stokSetelahTransaksi === 8 &&
      Boolean(foundInHistory && foundInHistory.detail_barang?.length === 1);

    console.log(`  - Tolak Melebihi Stok (25 > 10)  : HTTP ${res10OverStock.getStatus()} ("${res10OverStock.getBody()?.message}")`);
    console.log(`  - Tolak Uang Kurang (20rb < 32rb): HTTP ${res10UnderPay.getStatus()} ("${res10UnderPay.getBody()?.message}")`);
    console.log(`  - Transaksi Tunai Berhasil       : HTTP ${res10Success.getStatus()} (Kode: ${trxCreated?.kode_transaksi}, Total: Rp ${trxCreated?.total}, Kembalian: Rp ${trxCreated?.kembalian})`);
    console.log(`  - Cegah Transaksi Ganda          : HTTP ${res10Duplicate.getStatus()} ("${res10Duplicate.getBody()?.message}")`);
    console.log(`  - Pengurangan Stok (10 -> 8)     : Stok di MySQL = ${stokSetelahTransaksi} unit`);
    console.log(`  - Riwayat & Detail Barang Tampil : ${foundInHistory ? "YA (" + foundInHistory.detail_barang.length + " item detail)" : "TIDAK"}`);
    console.log(`  - Status Test 10: ${test10Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test10Passed) allPassed = false;

    // =========================================================================
    // TEST 11: Pengujian Integrasi Midtrans Snap, Webhook Signature, Idempotensi, & Stok
    // =========================================================================
    console.log("\n[TEST 11] Pengujian Integrasi Midtrans Snap, Webhook Signature, & Idempotensi:");
    await db.query("DELETE FROM barang WHERE kode_barang = 'BRG_MID_UJI'");
    const [midInsert] = await db.query(
      `INSERT INTO barang (kode_barang, nama_barang, kategori, harga_beli, harga_jual, stok)
       VALUES ('BRG_MID_UJI', 'Kopi Bubuk Midtrans 250g', 'Minuman', 12000, 15000, 10)`
    );
    const midBarangId = midInsert.insertId;

    // 11A. Buat Transaksi QRIS (2 x 15000 = 30000) -> Status awal 'pending', stok masih 10
    const res11CreateQris = createMockRes();
    await handleTransaksi(
      createMockReq(
        "POST",
        "/api/transaksi",
        {
          items: [{ barang_id: midBarangId, jumlah: 2 }],
          metode_pembayaran: "qris",
          idempotency_key: `mid-qris-${Date.now()}`,
        },
        { authorization: `Bearer ${kasirToken}` }
      ),
      res11CreateQris,
      "/api/transaksi"
    );
    const qrisTrx = res11CreateQris.getBody()?.data;
    const [stokSaatPendingRows] = await db.query(
      "SELECT stok FROM barang WHERE id = ?",
      [midBarangId]
    );
    const stokSaatPending = Number(stokSaatPendingRows[0]?.stok);

    const activeSecretKey =
      midtransConfig.signatureKey || midtransConfig.serverKey;
    const orderIdQris = qrisTrx?.kode_transaksi;
    const grossStr = "30000.00";

    // 11B. Webhook dengan Signature Key PALSU -> harus ditolak HTTP 403
    const res11BadSig = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: orderIdQris,
        status_code: "200",
        gross_amount: grossStr,
        signature_key: "0000000000000000000000000000000000000000000000000000000000000000",
        transaction_status: "settlement",
        payment_type: "qris",
        transaction_id: "mid-trx-forged",
      }),
      res11BadSig,
      "/api/pembayaran/notifikasi"
    );

    // 11C. Webhook dengan Gross Amount TIDAK COCOK (Rp 1.000 vs Rp 30.000) -> harus ditolak HTTP 400
    const wrongGrossSig = computeMidtransSignature(
      orderIdQris,
      "200",
      "1000.00",
      activeSecretKey
    );
    const res11WrongGross = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: orderIdQris,
        status_code: "200",
        gross_amount: "1000.00",
        signature_key: wrongGrossSig,
        transaction_status: "settlement",
        payment_type: "qris",
        transaction_id: "mid-trx-wrong-gross",
      }),
      res11WrongGross,
      "/api/pembayaran/notifikasi"
    );

    // 11D. Webhook Status 'pending' Sah -> Status tetap 'pending', stok tetap 10
    const pendingSig = computeMidtransSignature(
      orderIdQris,
      "201",
      grossStr,
      activeSecretKey
    );
    const res11Pending = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: orderIdQris,
        status_code: "201",
        gross_amount: grossStr,
        signature_key: pendingSig,
        transaction_status: "pending",
        payment_type: "qris",
        transaction_id: "mid-trx-001",
      }),
      res11Pending,
      "/api/pembayaran/notifikasi"
    );

    // 11E. Webhook Status 'settlement' Sah Pertama Kali -> Status 'berhasil', stok berkurang 10 -> 8
    const settlementSig = computeMidtransSignature(
      orderIdQris,
      "200",
      grossStr,
      activeSecretKey
    );
    const res11Settlement1 = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: orderIdQris,
        status_code: "200",
        gross_amount: grossStr,
        signature_key: settlementSig,
        transaction_status: "settlement",
        payment_type: "qris",
        transaction_id: "mid-trx-001",
      }),
      res11Settlement1,
      "/api/pembayaran/notifikasi"
    );
    const [stokSetelahSettlement1Rows] = await db.query(
      "SELECT stok FROM barang WHERE id = ?",
      [midBarangId]
    );
    const stokSetelahSettlement1 = Number(stokSetelahSettlement1Rows[0]?.stok);

    // 11F. Webhook 'settlement' Berulang / Duplikat (Idempotensi) -> HTTP 200 idempotent, stok TETAP 8!
    const res11Settlement2 = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: orderIdQris,
        status_code: "200",
        gross_amount: grossStr,
        signature_key: settlementSig,
        transaction_status: "settlement",
        payment_type: "qris",
        transaction_id: "mid-trx-001",
      }),
      res11Settlement2,
      "/api/pembayaran/notifikasi"
    );
    const [stokSetelahSettlement2Rows] = await db.query(
      "SELECT stok FROM barang WHERE id = ?",
      [midBarangId]
    );
    const stokSetelahSettlement2 = Number(stokSetelahSettlement2Rows[0]?.stok);

    // 11G. Cegah Perubahan Status Final Secara Tidak Sah ('expire' setelah 'berhasil') -> HTTP 409
    const expireAfterSettledSig = computeMidtransSignature(
      orderIdQris,
      "407",
      grossStr,
      activeSecretKey
    );
    const res11IllegalRevert = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: orderIdQris,
        status_code: "407",
        gross_amount: grossStr,
        signature_key: expireAfterSettledSig,
        transaction_status: "expire",
        payment_type: "qris",
        transaction_id: "mid-trx-001",
      }),
      res11IllegalRevert,
      "/api/pembayaran/notifikasi"
    );

    // 11H. Uji Transaksi Transfer Gagal / Expire -> Status menjadi 'gagal', stok TIDAK berkurang (tetap 8)
    const res11CreateTransfer = createMockRes();
    await handleTransaksi(
      createMockReq(
        "POST",
        "/api/transaksi",
        {
          items: [{ barang_id: midBarangId, jumlah: 3 }],
          metode_pembayaran: "transfer",
          idempotency_key: `mid-tf-${Date.now()}`,
          skip_snap_token: true,
        },
        { authorization: `Bearer ${kasirToken}` }
      ),
      res11CreateTransfer,
      "/api/transaksi"
    );
    const tfTrx = res11CreateTransfer.getBody()?.data;
    const tfExpireSig = computeMidtransSignature(
      tfTrx?.kode_transaksi,
      "407",
      "45000.00",
      activeSecretKey
    );
    const res11TfExpire = createMockRes();
    await handleTransaksi(
      createMockReq("POST", "/api/pembayaran/notifikasi", {
        order_id: tfTrx?.kode_transaksi,
        status_code: "407",
        gross_amount: "45000.00",
        signature_key: tfExpireSig,
        transaction_status: "expire",
        payment_type: "bank_transfer",
        transaction_id: "mid-trx-002",
      }),
      res11TfExpire,
      "/api/pembayaran/notifikasi"
    );
    const [stokSetelahExpireRows] = await db.query(
      "SELECT stok FROM barang WHERE id = ?",
      [midBarangId]
    );
    const stokSetelahExpire = Number(stokSetelahExpireRows[0]?.stok);

    // Bersihkan data uji Midtrans
    for (const tId of [qrisTrx?.id, tfTrx?.id].filter(Boolean)) {
      await db.query("DELETE FROM transaksi_detail WHERE transaksi_id = ?", [
        tId,
      ]);
      await db.query("DELETE FROM transaksi WHERE id = ?", [tId]);
    }
    await db.query("DELETE FROM barang WHERE id = ?", [midBarangId]);

    const test11Passed =
      res11CreateQris.getStatus() === 201 &&
      qrisTrx?.status_pembayaran === "pending" &&
      stokSaatPending === 10 &&
      res11BadSig.getStatus() === 403 &&
      res11WrongGross.getStatus() === 400 &&
      res11Pending.getStatus() === 200 &&
      res11Pending.getBody()?.data?.status_pembayaran === "pending" &&
      res11Settlement1.getStatus() === 200 &&
      res11Settlement1.getBody()?.data?.status_pembayaran === "berhasil" &&
      res11Settlement1.getBody()?.stock_deducted === true &&
      stokSetelahSettlement1 === 8 &&
      res11Settlement2.getStatus() === 200 &&
      res11Settlement2.getBody()?.idempotent === true &&
      res11Settlement2.getBody()?.stock_deducted === false &&
      stokSetelahSettlement2 === 8 &&
      res11IllegalRevert.getStatus() === 409 &&
      res11TfExpire.getStatus() === 200 &&
      res11TfExpire.getBody()?.data?.status_pembayaran === "gagal" &&
      stokSetelahExpire === 8;

    console.log(`  - Transaksi QRIS Dibuat (Pending): HTTP ${res11CreateQris.getStatus()} (Stok tetap ${stokSaatPending}, Snap Token: ${qrisTrx?.snap_token ? "BERHASIL DIBUAT (" + qrisTrx.snap_token.slice(0, 12) + "...)" : "Catatan: " + (qrisTrx?.snap_error || "-")})`);
    console.log(`  - Tolak Signature Palsu          : HTTP ${res11BadSig.getStatus()} (Diharapkan: 403)`);
    console.log(`  - Tolak Gross Amount Tidak Cocok : HTTP ${res11WrongGross.getStatus()} (Diharapkan: 400)`);
    console.log(`  - Notifikasi Pending             : HTTP ${res11Pending.getStatus()} (Status: ${res11Pending.getBody()?.data?.status_pembayaran})`);
    console.log(`  - Notifikasi Settlement Pertama  : HTTP ${res11Settlement1.getStatus()} (Status: ${res11Settlement1.getBody()?.data?.status_pembayaran}, Stok: 10 -> ${stokSetelahSettlement1})`);
    console.log(`  - Notifikasi Settlement Berulang : HTTP ${res11Settlement2.getStatus()} (Idempotent: ${res11Settlement2.getBody()?.idempotent}, Stok Tetap: ${stokSetelahSettlement2})`);
    console.log(`  - Tolak Ubah Status Final        : HTTP ${res11IllegalRevert.getStatus()} (Diharapkan: 409)`);
    console.log(`  - Notifikasi Expire / Gagal      : HTTP ${res11TfExpire.getStatus()} (Status: ${res11TfExpire.getBody()?.data?.status_pembayaran}, Stok Tetap: ${stokSetelahExpire})`);
    console.log(`  - Status Test 11: ${test11Passed ? "BERHASIL" : "GAGAL"}`);
    if (!test11Passed) allPassed = false;

    console.log("\n===============================================================");
    console.log(`  HASIL AKHIR PENGUJIAN: ${allPassed ? "SEMUA PENGUJIAN BERHASIL (100% PASS)" : "ADA PENGUJIAN YANG GAGAL"}`);
    console.log("===============================================================");
  } catch (error) {
    console.error("\n[KESALAHAN FATAL DALAM TEST]:", error.message);
  } finally {
    await db.end();
  }
}

runDashboardIntegrationTests();

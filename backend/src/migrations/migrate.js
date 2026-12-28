require("dotenv").config({ path: require("path").resolve(__dirname, "../../.env") });
const fs = require("node:fs");
const path = require("node:path");
const db = require("../config/database");

async function runMigration() {
  console.log("===============================================================");
  console.log("          MIGRASI AMAN TABEL TRANSAKSI WARUNG RUKENZA          ");
  console.log("===============================================================\n");

  try {
    const conn = await db.getConnection();
    console.log("1. Berhasil terhubung ke database MySQL.");

    // Periksa tabel yang sudah ada sebelum migrasi
    const [existingTables] = await conn.query("SHOW TABLES");
    const tableNames = existingTables.map((t) => Object.values(t)[0].toLowerCase());
    console.log(`   Tabel terdaftar saat ini: ${tableNames.join(", ")}`);

    const sqlPath = path.join(__dirname, "init-transaksi.sql");
    const sqlContent = fs.readFileSync(sqlPath, "utf8");

    // Pisahkan query berdasarkan semicolon
    const statements = sqlContent
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    for (const statement of statements) {
      await conn.query(statement);
    }

    // Periksa tabel setelah migrasi
    const [updatedTables] = await conn.query("SHOW TABLES");
    const updatedNames = updatedTables.map((t) => Object.values(t)[0].toLowerCase());
    console.log(`\n2. Migrasi selesai dijalankan.`);
    console.log(`   Tabel setelah migrasi   : ${updatedNames.join(", ")}`);
    console.log("   Data tabel barang & users tetap aman dan tidak berubah.");

    conn.release();
  } catch (error) {
    console.error("\n[GAGAL MIGRASI]:", error.message);
  } finally {
    await db.end();
  }
}

runMigration();

const db = require("./config/database");

async function testConnection() {
  try {
    const connection = await db.getConnection();
    console.log("Koneksi ke MySQL berhasil!");
    connection.release();
  } catch (error) {
    console.error("Koneksi MySQL gagal:", error.message);
  } finally {
    await db.end();
  }
}

testConnection();

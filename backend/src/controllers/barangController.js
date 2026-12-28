const db = require("../config/database");

// Ambil seluruh daftar barang dari MySQL
async function getAllBarang() {
  const [rows] = await db.query(
    `SELECT id, kode_barang, nama_barang, kategori,
            harga_beli, harga_jual, stok, created_at, updated_at
     FROM barang
     ORDER BY id DESC`
  );

  return rows;
}

// Ambil satu barang berdasarkan ID
async function getBarangById(id) {
  const [rows] = await db.query(
    `SELECT id, kode_barang, nama_barang, kategori,
            harga_beli, harga_jual, stok, created_at, updated_at
     FROM barang
     WHERE id = ?
     LIMIT 1`,
    [id]
  );

  if (rows.length === 0) {
    const error = new Error("Barang tidak ditemukan");
    error.statusCode = 404;
    throw error;
  }

  return rows[0];
}

// Helper validasi input data barang (tambah & edit)
function validateBarangInput({
  kode_barang,
  nama_barang,
  kategori,
  harga_beli,
  harga_jual,
  stok,
}) {
  const kode = typeof kode_barang === "string" ? kode_barang.trim() : "";
  const nama = typeof nama_barang === "string" ? nama_barang.trim() : "";
  const kat =
    typeof kategori === "string" && kategori.trim() ? kategori.trim() : null;

  if (!kode || !nama) {
    const error = new Error("Kode barang dan nama barang wajib diisi");
    error.statusCode = 400;
    throw error;
  }

  if (kode.length > 30) {
    const error = new Error("Kode barang maksimal 30 karakter");
    error.statusCode = 400;
    throw error;
  }

  if (nama.length > 150) {
    const error = new Error("Nama barang maksimal 150 karakter");
    error.statusCode = 400;
    throw error;
  }

  if (
    harga_beli === undefined ||
    harga_beli === null ||
    harga_beli === "" ||
    harga_jual === undefined ||
    harga_jual === null ||
    harga_jual === "" ||
    stok === undefined ||
    stok === null ||
    stok === ""
  ) {
    const error = new Error("Harga beli, harga jual, dan stok wajib diisi");
    error.statusCode = 400;
    throw error;
  }

  const hargaBeli = Number(harga_beli);
  const hargaJual = Number(harga_jual);
  const stokBarang = Number(stok);

  if (
    !Number.isFinite(hargaBeli) ||
    !Number.isFinite(hargaJual) ||
    !Number.isInteger(stokBarang) ||
    hargaBeli < 0 ||
    hargaJual < 0 ||
    stokBarang < 0
  ) {
    const error = new Error(
      "Harga dan stok harus berupa angka valid serta tidak boleh bernilai negatif"
    );
    error.statusCode = 400;
    throw error;
  }

  return {
    kode_barang: kode,
    nama_barang: nama,
    kategori: kat,
    harga_beli: hargaBeli,
    harga_jual: hargaJual,
    stok: stokBarang,
  };
}

// Tambah barang baru ke MySQL
async function createBarang(data) {
  const validated = validateBarangInput(data || {});

  // Periksa duplikasi kode_barang secara eksplisit (case-insensitive)
  const [duplicate] = await db.query(
    `SELECT id FROM barang WHERE LOWER(kode_barang) = LOWER(?) LIMIT 1`,
    [validated.kode_barang]
  );

  if (duplicate.length > 0) {
    const error = new Error(
      `Kode barang "${validated.kode_barang}" sudah digunakan oleh barang lain`
    );
    error.statusCode = 409;
    throw error;
  }

  const [result] = await db.query(
    `INSERT INTO barang
      (kode_barang, nama_barang, kategori, harga_beli, harga_jual, stok)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      validated.kode_barang,
      validated.nama_barang,
      validated.kategori,
      validated.harga_beli,
      validated.harga_jual,
      validated.stok,
    ]
  );

  return getBarangById(result.insertId);
}

// Perbarui informasi barang di MySQL
async function updateBarang(id, data) {
  const [existing] = await db.query(
    "SELECT * FROM barang WHERE id = ? LIMIT 1",
    [id]
  );

  if (existing.length === 0) {
    const error = new Error("Barang tidak ditemukan");
    error.statusCode = 404;
    throw error;
  }

  const old = existing[0];

  const mergedInput = {
    kode_barang:
      data?.kode_barang !== undefined ? data.kode_barang : old.kode_barang,
    nama_barang:
      data?.nama_barang !== undefined ? data.nama_barang : old.nama_barang,
    kategori: data?.kategori !== undefined ? data.kategori : old.kategori,
    harga_beli:
      data?.harga_beli !== undefined ? data.harga_beli : old.harga_beli,
    harga_jual:
      data?.harga_jual !== undefined ? data.harga_jual : old.harga_jual,
    stok: data?.stok !== undefined ? data.stok : old.stok,
  };

  const validated = validateBarangInput(mergedInput);

  // Periksa apakah kode_barang baru bentrok dengan barang lain
  const [duplicate] = await db.query(
    `SELECT id FROM barang WHERE LOWER(kode_barang) = LOWER(?) AND id != ? LIMIT 1`,
    [validated.kode_barang, id]
  );

  if (duplicate.length > 0) {
    const error = new Error(
      `Kode barang "${validated.kode_barang}" sudah digunakan oleh barang lain`
    );
    error.statusCode = 409;
    throw error;
  }

  await db.query(
    `UPDATE barang
     SET kode_barang = ?, nama_barang = ?, kategori = ?,
         harga_beli = ?, harga_jual = ?, stok = ?
     WHERE id = ?`,
    [
      validated.kode_barang,
      validated.nama_barang,
      validated.kategori,
      validated.harga_beli,
      validated.harga_jual,
      validated.stok,
      id,
    ]
  );

  return getBarangById(id);
}

// Hapus barang dari MySQL
async function deleteBarang(id) {
  const [result] = await db.query("DELETE FROM barang WHERE id = ?", [id]);

  if (result.affectedRows === 0) {
    const error = new Error("Barang tidak ditemukan");
    error.statusCode = 404;
    throw error;
  }

  return { id: Number(id) };
}

module.exports = {
  getAllBarang,
  getBarangById,
  createBarang,
  updateBarang,
  deleteBarang,
};

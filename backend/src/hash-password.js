// Skrip utilitas untuk menghasilkan hash bcrypt yang valid
// Cara pakai: node src/hash-password.js "password_anda"
const bcrypt = require("bcryptjs");

const passwordInput = process.argv[2];

if (!passwordInput) {
  console.log("Penggunaan: node src/hash-password.js <kata_sandi>");
  console.log("Contoh    : node src/hash-password.js \"rahasia123\"");
  process.exit(1);
}

async function generateHash() {
  const salt = await bcrypt.genSalt(10);
  const hash = await bcrypt.hash(passwordInput, salt);
  console.log("Hash Bcrypt berhasil dibuat:");
  console.log(hash);
  console.log("\nQuery SQL untuk memperbarui akun di MySQL:");
  console.log(`UPDATE users SET password = '${hash}' WHERE username = 'admin';`);
}

generateHash();

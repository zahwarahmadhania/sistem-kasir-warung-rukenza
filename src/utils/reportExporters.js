import { formatRupiah } from "./formatters.js";

function escapeXml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDateTimeId(value) {
  if (!value) return "-";
  const str = String(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(str)) {
    const [dPart, tPart] = str.split(" ");
    const [y, m, d] = dPart.split("-").map(Number);
    const formattedDate = new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(y, m - 1, d));
    return `${formattedDate}, ${tPart.slice(0, 5)}`;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return str;
  return parsed.toLocaleString("id-ID");
}

function xmlCell(value, type = "String", styleId = "sCell") {
  if (type === "Number") {
    const num = Number(value || 0);
    const safeNum = Number.isFinite(num) ? num : 0;
    return `<Cell ss:StyleID="${styleId}"><Data ss:Type="Number">${safeNum}</Data></Cell>`;
  }
  return `<Cell ss:StyleID="${styleId}"><Data ss:Type="String">${escapeXml(
    value
  )}</Data></Cell>`;
}

/**
 * Ekspor Laporan Usaha ke file Microsoft Excel (.xls Multi-Worksheet SpreadsheetML)
 * Mengikuti filter tanggal, status/metode penjualan, dan kategori pengeluaran yang sedang aktif.
 */
export function exportLaporanToExcel({
  periode,
  ringkasan,
  penjualan = [],
  pengeluaran = [],
  adminName = "Administrator",
  kategoriPengeluaranFilter = "ALL",
  statusPenjualanFilter = "ALL",
}) {
  const startDate = periode?.start_date || "-";
  const endDate = periode?.end_date || "-";
  const periodeText = `${periode?.label || "Periode"} (${startDate} s/d ${endDate})`;
  const printedAt = new Date().toLocaleString("id-ID");

  const summaryRowsXml = [
    ["Total Penjualan (Transaksi Berhasil)", ringkasan?.total_penjualan ?? 0],
    [
      "Total Pemasukan Penjualan Berhasil",
      ringkasan?.total_pemasukan_berhasil ?? 0,
    ],
    ["  - Pemasukan Tunai", ringkasan?.pemasukan_tunai ?? 0],
    [
      "  - Pemasukan Non-Tunai (Midtrans QRIS & VA)",
      ringkasan?.pemasukan_non_tunai ?? 0,
    ],
    [
      "Harga Pokok Penjualan (HPP Barang Terjual)",
      ringkasan?.total_hpp ?? 0,
    ],
    [
      "Laba Kotor (Pemasukan Berhasil - HPP)",
      ringkasan?.laba_kotor ?? 0,
    ],
    [
      "Total Seluruh Pengeluaran Tercatat",
      ringkasan?.total_pengeluaran ?? 0,
    ],
    [
      "  - Biaya Operasional (Non-Pembelian Stok)",
      ringkasan?.pengeluaran_operasional_non_stok ?? 0,
    ],
    [
      "  - Pengeluaran Pembelian Stok Barang",
      ringkasan?.pengeluaran_pembelian_stok ?? 0,
    ],
    [
      "Selisih Pemasukan - Total Pengeluaran (Arus Kas, Belum HPP)",
      ringkasan?.selisih_pemasukan_pengeluaran ?? 0,
    ],
    [
      "Keuntungan Bersih Akuntansi (Laba Kotor - Operasional Non-Stok)",
      ringkasan?.keuntungan_bersih ?? 0,
    ],
    [
      "Jumlah Transaksi Penjualan Berhasil",
      ringkasan?.jumlah_transaksi_berhasil ?? 0,
    ],
    [
      "Jumlah Unit Barang Terjual (Berhasil)",
      ringkasan?.jumlah_item_terjual ?? 0,
    ],
    [
      "Transaksi Pending (Tidak Dihitung Pemasukan)",
      ringkasan?.nominal_transaksi_pending ?? 0,
    ],
    [
      "Transaksi Gagal/Kedaluwarsa (Tidak Dihitung Pemasukan)",
      ringkasan?.nominal_transaksi_gagal ?? 0,
    ],
  ]
    .map(
      ([label, val]) =>
        `<Row>${xmlCell(label, "String", "sCell")}${xmlCell(
          val,
          "Number",
          "sNumber"
        )}</Row>`
    )
    .join("\n");

  const penjualanRowsXml = penjualan
    .map(
      (item, idx) => `<Row>
        ${xmlCell(idx + 1, "Number", "sCell")}
        ${xmlCell(item.kode_transaksi, "String", "sCell")}
        ${xmlCell(
          item.tanggal_waktu || item.tanggal || "-",
          "String",
          "sCell"
        )}
        ${xmlCell(item.nama_kasir || "Kasir", "String", "sCell")}
        ${xmlCell(item.jumlah_item ?? 0, "Number", "sCell")}
        ${xmlCell(
          String(item.metode_pembayaran || "").toUpperCase(),
          "String",
          "sCell"
        )}
        ${xmlCell(
          String(item.status_pembayaran || "").toUpperCase(),
          "String",
          "sCell"
        )}
        ${xmlCell(
          item.status_pembayaran === "berhasil"
            ? "Ya (Masuk Pemasukan)"
            : "Tidak (Dikecualikan)",
          "String",
          "sCell"
        )}
        ${xmlCell(item.total ?? 0, "Number", "sNumber")}
      </Row>`
    )
    .join("\n");

  const pengeluaranRowsXml = pengeluaran
    .map(
      (item, idx) => `<Row>
        ${xmlCell(idx + 1, "Number", "sCell")}
        ${xmlCell(item.tanggal || "-", "String", "sCell")}
        ${xmlCell(item.kategori || "Lainnya", "String", "sCell")}
        ${xmlCell(item.nama_pengeluaran || "-", "String", "sCell")}
        ${xmlCell(item.keterangan || "-", "String", "sCell")}
        ${xmlCell(item.nama_admin || "Admin", "String", "sCell")}
        ${xmlCell(item.nominal ?? item.jumlah ?? 0, "Number", "sNumber")}
      </Row>`
    )
    .join("\n");

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="sTitle">
      <Font ss:Bold="1" ss:Size="14" ss:Color="#064E3B"/>
    </Style>
    <Style ss:ID="sSub">
      <Font ss:Size="10" ss:Color="#555555"/>
    </Style>
    <Style ss:ID="sHeader">
      <Font ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#087F5B" ss:Pattern="Solid"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sCell">
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5EBE7"/>
      </Borders>
    </Style>
    <Style ss:ID="sNumber">
      <NumberFormat ss:Format="#,##0"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#E5EBE7"/>
      </Borders>
    </Style>
  </Styles>

  <Worksheet ss:Name="Ringkasan Keuangan">
    <Table>
      <Column ss:Width="340"/>
      <Column ss:Width="160"/>
      <Row><Cell ss:StyleID="sTitle"><Data ss:Type="String">LAPORAN USAHA WARUNG RUKENZA</Data></Cell></Row>
      <Row><Cell ss:StyleID="sSub"><Data ss:Type="String">Periode Filter: ${escapeXml(
        periodeText
      )}</Data></Cell></Row>
      <Row><Cell ss:StyleID="sSub"><Data ss:Type="String">Dicetak oleh: ${escapeXml(
        adminName
      )} pada ${escapeXml(printedAt)}</Data></Cell></Row>
      <Row/>
      <Row>
        ${xmlCell("Komponen Ringkasan Keuangan", "String", "sHeader")}
        ${xmlCell("Nilai (Rp / Jumlah)", "String", "sHeader")}
      </Row>
      ${summaryRowsXml}
      <Row/>
      <Row><Cell ss:StyleID="sSub"><Data ss:Type="String">Catatan HPP: ${escapeXml(
        ringkasan?.catatan_hpp?.keterangan || "-"
      )}</Data></Cell></Row>
    </Table>
  </Worksheet>

  <Worksheet ss:Name="Laporan Penjualan">
    <Table>
      <Column ss:Width="45"/>
      <Column ss:Width="175"/>
      <Column ss:Width="135"/>
      <Column ss:Width="120"/>
      <Column ss:Width="85"/>
      <Column ss:Width="105"/>
      <Column ss:Width="95"/>
      <Column ss:Width="145"/>
      <Column ss:Width="130"/>
      <Row><Cell ss:StyleID="sTitle"><Data ss:Type="String">LAPORAN PENJUALAN — WARUNG RUKENZA</Data></Cell></Row>
      <Row><Cell ss:StyleID="sSub"><Data ss:Type="String">Periode: ${escapeXml(
        periodeText
      )} | Filter Status: ${escapeXml(statusPenjualanFilter)}</Data></Cell></Row>
      <Row/>
      <Row>
        ${xmlCell("No", "String", "sHeader")}
        ${xmlCell("Kode Transaksi", "String", "sHeader")}
        ${xmlCell("Tanggal dan Jam", "String", "sHeader")}
        ${xmlCell("Nama Kasir", "String", "sHeader")}
        ${xmlCell("Jumlah Item", "String", "sHeader")}
        ${xmlCell("Metode", "String", "sHeader")}
        ${xmlCell("Status", "String", "sHeader")}
        ${xmlCell("Perhitungan Pemasukan", "String", "sHeader")}
        ${xmlCell("Total Transaksi (Rp)", "String", "sHeader")}
      </Row>
      ${penjualanRowsXml}
    </Table>
  </Worksheet>

  <Worksheet ss:Name="Laporan Pengeluaran">
    <Table>
      <Column ss:Width="45"/>
      <Column ss:Width="105"/>
      <Column ss:Width="155"/>
      <Column ss:Width="200"/>
      <Column ss:Width="220"/>
      <Column ss:Width="120"/>
      <Column ss:Width="130"/>
      <Row><Cell ss:StyleID="sTitle"><Data ss:Type="String">LAPORAN PENGELUARAN — WARUNG RUKENZA</Data></Cell></Row>
      <Row><Cell ss:StyleID="sSub"><Data ss:Type="String">Periode: ${escapeXml(
        periodeText
      )} | Filter Kategori: ${escapeXml(
    kategoriPengeluaranFilter
  )}</Data></Cell></Row>
      <Row/>
      <Row>
        ${xmlCell("No", "String", "sHeader")}
        ${xmlCell("Tanggal", "String", "sHeader")}
        ${xmlCell("Kategori", "String", "sHeader")}
        ${xmlCell("Nama Pengeluaran", "String", "sHeader")}
        ${xmlCell("Keterangan", "String", "sHeader")}
        ${xmlCell("Admin Pencatat", "String", "sHeader")}
        ${xmlCell("Nominal (Rp)", "String", "sHeader")}
      </Row>
      ${pengeluaranRowsXml}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([workbookXml], {
    type: "application/vnd.ms-excel;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `Laporan_Warung_Rukenza_${startDate}_sd_${endDate}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Ekspor Laporan Usaha menjadi Dokumen PDF A4 Siap Simpan (Save as PDF)
 * menggunakan iframe cetak terisolasi agar tidak terhalang popup blocker dan rapi di kertas A4.
 */
export function exportLaporanToPdfDocument({
  periode,
  ringkasan,
  penjualan = [],
  pengeluaran = [],
  adminName = "Administrator",
  kategoriPengeluaranFilter = "ALL",
  statusPenjualanFilter = "ALL",
}) {
  const startDate = periode?.start_date || "-";
  const endDate = periode?.end_date || "-";
  const periodeText = `${periode?.label || "Periode"} (${startDate} s/d ${endDate})`;
  const printedAt = new Date().toLocaleString("id-ID");

  const penjualanHtml =
    penjualan.length === 0
      ? `<tr><td colspan="7" style="text-align:center;color:#666;padding:14px;">Tidak ada data penjualan pada filter periode ini.</td></tr>`
      : penjualan
          .map(
            (t, i) => `<tr>
              <td>${i + 1}</td>
              <td><strong>${escapeHtml(t.kode_transaksi)}</strong></td>
              <td>${escapeHtml(formatDateTimeId(t.tanggal_waktu || t.tanggal))}</td>
              <td>${escapeHtml(t.nama_kasir || "Kasir")}</td>
              <td style="text-align:center;">${Number(t.jumlah_item || 0)}</td>
              <td style="text-transform:uppercase;">${escapeHtml(
                t.metode_pembayaran
              )}</td>
              <td>${escapeHtml(t.status_pembayaran)}${
              t.status_pembayaran !== "berhasil" ? " (Dikecualikan)" : ""
            }</td>
              <td style="text-align:right;font-weight:700;">${escapeHtml(
                formatRupiah(t.total || 0)
              )}</td>
            </tr>`
          )
          .join("");

  const pengeluaranHtml =
    pengeluaran.length === 0
      ? `<tr><td colspan="7" style="text-align:center;color:#666;padding:14px;">Tidak ada data pengeluaran pada filter periode ini.</td></tr>`
      : pengeluaran
          .map(
            (p, i) => `<tr>
              <td>${i + 1}</td>
              <td>${escapeHtml(p.tanggal || "-")}</td>
              <td>${escapeHtml(p.kategori || "Lainnya")}</td>
              <td><strong>${escapeHtml(p.nama_pengeluaran)}</strong></td>
              <td>${escapeHtml(p.keterangan || "-")}</td>
              <td>${escapeHtml(p.nama_admin || "Admin")}</td>
              <td style="text-align:right;font-weight:700;color:#b91c1c;">${escapeHtml(
                formatRupiah(p.nominal ?? p.jumlah ?? 0)
              )}</td>
            </tr>`
          )
          .join("");

  const htmlDoc = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Laporan_Warung_Rukenza_${escapeHtml(startDate)}_sd_${escapeHtml(
    endDate
  )}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #17211D;
      font-size: 11px;
      line-height: 1.45;
      margin: 0;
      padding: 0;
    }
    .doc-header {
      border-bottom: 2px solid #087F5B;
      padding-bottom: 10px;
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
    }
    .doc-header h1 { margin: 0; font-size: 18px; color: #064E3B; }
    .doc-header p { margin: 3px 0 0; color: #555; font-size: 11px; }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .sum-box {
      border: 1px solid #D1DCD6;
      border-radius: 6px;
      padding: 8px 10px;
      background: #F8FAF9;
    }
    .sum-box span { display: block; font-size: 9.5px; color: #555; text-transform: uppercase; font-weight: 700; }
    .sum-box strong { display: block; font-size: 14px; margin-top: 3px; color: #064E3B; }
    h2 {
      font-size: 12.5px;
      color: #064E3B;
      margin: 14px 0 6px;
      border-left: 3px solid #087F5B;
      padding-left: 7px;
    }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th {
      background: #087F5B;
      color: #FFFFFF;
      text-align: left;
      padding: 6px 8px;
      font-size: 10px;
      text-transform: uppercase;
    }
    td {
      border-bottom: 1px solid #E5EBE7;
      padding: 6px 8px;
      font-size: 10.5px;
      vertical-align: top;
    }
    .note-box {
      border: 1px solid #C4E5D6;
      background: #E8F5EF;
      padding: 8px 10px;
      border-radius: 6px;
      font-size: 10px;
      margin-bottom: 12px;
    }
    .sign-area {
      margin-top: 24px;
      display: flex;
      justify-content: flex-end;
    }
    .sign-box {
      width: 210px;
      text-align: center;
    }
    .sign-line {
      margin-top: 48px;
      border-top: 1px solid #333;
      padding-top: 4px;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div>
      <h1>WARUNG RUKENZA — LAPORAN KEUANGAN USAHA</h1>
      <p>Periode Laporan: <strong>${escapeHtml(periodeText)}</strong></p>
    </div>
    <div style="text-align:right;font-size:10px;color:#555;">
      <div>Dicetak oleh: <strong>${escapeHtml(adminName)}</strong></div>
      <div>Waktu Cetak: ${escapeHtml(printedAt)}</div>
    </div>
  </div>

  <div class="summary-grid">
    <div class="sum-box">
      <span>Total Penjualan Berhasil</span>
      <strong>${escapeHtml(formatRupiah(ringkasan?.total_penjualan ?? 0))}</strong>
    </div>
    <div class="sum-box">
      <span>Pemasukan Penjualan Berhasil</span>
      <strong>${escapeHtml(
        formatRupiah(ringkasan?.total_pemasukan_berhasil ?? 0)
      )}</strong>
    </div>
    <div class="sum-box">
      <span>Total Pengeluaran</span>
      <strong style="color:#b91c1c;">${escapeHtml(
        formatRupiah(ringkasan?.total_pengeluaran ?? 0)
      )}</strong>
    </div>
    <div class="sum-box">
      <span>Laba Kotor (Omzet Berhasil − HPP)</span>
      <strong>${escapeHtml(formatRupiah(ringkasan?.laba_kotor ?? 0))}</strong>
    </div>
    <div class="sum-box">
      <span>Keuntungan Bersih Akuntansi</span>
      <strong>${escapeHtml(
        formatRupiah(ringkasan?.keuntungan_bersih ?? 0)
      )}</strong>
    </div>
    <div class="sum-box">
      <span>Jumlah Transaksi Berhasil</span>
      <strong>${Number(ringkasan?.jumlah_transaksi_berhasil ?? 0)} Transaksi (${Number(
    ringkasan?.jumlah_item_terjual ?? 0
  )} Item)</strong>
    </div>
  </div>

  <div class="note-box">
    <strong>Rincian Perhitungan Laba:</strong>
    Pemasukan Berhasil (${escapeHtml(
      formatRupiah(ringkasan?.total_pemasukan_berhasil ?? 0)
    )}: Tunai ${escapeHtml(
    formatRupiah(ringkasan?.pemasukan_tunai ?? 0)
  )} + Non-Tunai Midtrans ${escapeHtml(
    formatRupiah(ringkasan?.pemasukan_non_tunai ?? 0)
  )}) − HPP Barang Terjual (${escapeHtml(
    formatRupiah(ringkasan?.total_hpp ?? 0)
  )}) = <strong>Laba Kotor ${escapeHtml(
    formatRupiah(ringkasan?.laba_kotor ?? 0)
  )}</strong>.
    Dikurangi Biaya Operasional Non-Stok (${escapeHtml(
      formatRupiah(ringkasan?.pengeluaran_operasional_non_stok ?? 0)
    )}) = <strong>Keuntungan Bersih ${escapeHtml(
    formatRupiah(ringkasan?.keuntungan_bersih ?? 0)
  )}</strong>.
    (Selisih Pemasukan − Total Pengeluaran tanpa HPP: ${escapeHtml(
      formatRupiah(ringkasan?.selisih_pemasukan_pengeluaran ?? 0)
    )}).
    <br/><em>Catatan HPP: ${escapeHtml(
      ringkasan?.catatan_hpp?.keterangan || "-"
    )}</em>
  </div>

  <h2>1. Laporan Penjualan (Filter Status: ${escapeHtml(
    statusPenjualanFilter
  )})</h2>
  <table>
    <thead>
      <tr>
        <th style="width:32px;">No</th>
        <th>Kode Transaksi</th>
        <th>Tanggal &amp; Jam</th>
        <th>Kasir</th>
        <th style="text-align:center;">Item</th>
        <th>Metode</th>
        <th>Status</th>
        <th style="text-align:right;">Total</th>
      </tr>
    </thead>
    <tbody>${penjualanHtml}</tbody>
  </table>

  <h2>2. Laporan Pengeluaran (Filter Kategori: ${escapeHtml(
    kategoriPengeluaranFilter
  )})</h2>
  <table>
    <thead>
      <tr>
        <th style="width:32px;">No</th>
        <th>Tanggal</th>
        <th>Kategori</th>
        <th>Nama Pengeluaran</th>
        <th>Keterangan</th>
        <th>Admin</th>
        <th style="text-align:right;">Nominal</th>
      </tr>
    </thead>
    <tbody>${pengeluaranHtml}</tbody>
  </table>

  <div class="sign-area">
    <div class="sign-box">
      <div>Mengetahui, Administrator Warung Rukenza</div>
      <div class="sign-line">${escapeHtml(adminName)}</div>
    </div>
  </div>
</body>
</html>`;

  const existingFrame = document.getElementById("rukenza-pdf-print-frame");
  if (existingFrame) {
    existingFrame.remove();
  }

  const iframe = document.createElement("iframe");
  iframe.id = "rukenza-pdf-print-frame";
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentWindow?.document;
  if (frameDoc) {
    frameDoc.open();
    frameDoc.write(htmlDoc);
    frameDoc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    }, 250);
  }
}

import { useState } from "react";
import { BarChart3, PieChart as PieChartIcon } from "lucide-react";
import { formatRupiah } from "../../utils/formatters";

const DONUT_COLORS = [
  "#087F5B",
  "#E9A23B",
  "#2563EB",
  "#DC5252",
  "#7C3AED",
  "#0D9488",
  "#64748B",
];

function formatCompactRupiah(val) {
  const num = Number(val || 0);
  if (num === 0) return "Rp 0";
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    return `Rp ${(num / 1_000_000_000).toFixed(1).replace(".0", "")}M`;
  }
  if (abs >= 1_000_000) {
    return `Rp ${(num / 1_000_000).toFixed(1).replace(".0", "")}jt`;
  }
  if (abs >= 1_000) {
    return `Rp ${Math.round(num / 1_000)}rb`;
  }
  return `Rp ${num}`;
}

function ChartEmptyBox({ icon: Icon = BarChart3, title, description }) {
  return (
    <div
      style={{
        minHeight: "230px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        textAlign: "center",
        padding: "24px 16px",
        color: "var(--text-muted)",
        background: "var(--surface-subtle)",
        borderRadius: "10px",
        border: "1px dashed var(--border-color)",
      }}
    >
      <Icon size={26} style={{ opacity: 0.45, marginBottom: "8px" }} />
      <strong style={{ fontSize: "13.5px", color: "var(--text-main)" }}>
        {title}
      </strong>
      <span style={{ fontSize: "12px", marginTop: "3px", maxWidth: "300px" }}>
        {description}
      </span>
    </div>
  );
}

/**
 * 1. Grafik Penjualan Harian (Bar + Trend Dot Vector SVG)
 */
export function DailySalesChart({ data = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const hasAnySales = data.some((d) => Number(d.penjualan_berhasil || 0) > 0);
  if (!data.length || !hasAnySales) {
    return (
      <ChartEmptyBox
        title="Belum Ada Penjualan Berhasil"
        description="Grafik penjualan harian akan muncul setelah terdapat transaksi berstatus berhasil pada rentang tanggal ini."
      />
    );
  }

  const maxVal = Math.max(
    ...data.map((d) => Number(d.penjualan_berhasil || 0)),
    1
  );
  const width = 560;
  const height = 225;
  const padLeft = 64;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const stepX = plotW / data.length;
  const barW = Math.max(6, Math.min(28, stepX * 0.58));
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));

  const ticks = [0, 0.5, 1].map((t) => ({
    y: padTop + plotH * (1 - t),
    val: Math.round(maxVal * t),
  }));

  const activeItem = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div>
      <div
        style={{
          minHeight: "24px",
          marginBottom: "6px",
          fontSize: "12px",
          color: "var(--text-muted)",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        {activeItem ? (
          <span>
            <strong>{activeItem.tanggal}</strong>:{" "}
            <strong style={{ color: "var(--primary-dark)" }}>
              {formatRupiah(activeItem.penjualan_berhasil)}
            </strong>{" "}
            ({activeItem.jumlah_transaksi} transaksi berhasil)
          </span>
        ) : (
          <span>Arahkan kursor pada batang untuk melihat detail harian</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Grafik Penjualan Harian"
      >
        {ticks.map((tk, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={tk.y}
              x2={width - padRight}
              y2={tk.y}
              stroke="#E5EBE7"
              strokeDasharray={i === 0 ? "none" : "4 3"}
            />
            <text
              x={padLeft - 8}
              y={tk.y + 4}
              textAnchor="end"
              fontSize="10"
              fill="#77827C"
            >
              {formatCompactRupiah(tk.val)}
            </text>
          </g>
        ))}

        {data.map((d, idx) => {
          const val = Number(d.penjualan_berhasil || 0);
          const barH = Math.max(val > 0 ? 3 : 0, (val / maxVal) * plotH);
          const x = padLeft + idx * stepX + (stepX - barW) / 2;
          const y = padTop + plotH - barH;
          const isHovered = hoverIdx === idx;

          return (
            <g
              key={d.tanggal}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <rect
                x={padLeft + idx * stepX}
                y={padTop}
                width={stepX}
                height={plotH}
                fill="transparent"
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="4"
                fill={isHovered ? "#064E3B" : "#087F5B"}
                opacity={val === 0 ? 0.15 : 1}
              />
              {(idx % labelEvery === 0 || idx === data.length - 1) && (
                <text
                  x={padLeft + idx * stepX + stepX / 2}
                  y={height - 12}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#77827C"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * 2. Grafik Pemasukan dan Pengeluaran (Grouped Dual-Bar SVG)
 */
export function IncomeVsExpenseChart({ data = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const hasAnyActivity = data.some(
    (d) => Number(d.pemasukan || 0) > 0 || Number(d.pengeluaran || 0) > 0
  );

  if (!data.length || !hasAnyActivity) {
    return (
      <ChartEmptyBox
        title="Belum Ada Aktivitas Pemasukan / Pengeluaran"
        description="Perbandingan pemasukan penjualan berhasil dan pengeluaran operasional akan tampil otomatis sesuai periode."
      />
    );
  }

  const maxVal = Math.max(
    ...data.flatMap((d) => [
      Number(d.pemasukan || 0),
      Number(d.pengeluaran || 0),
    ]),
    1
  );

  const width = 560;
  const height = 225;
  const padLeft = 64;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const stepX = plotW / data.length;
  const groupW = Math.min(34, stepX * 0.72);
  const singleBarW = Math.max(3, (groupW - 2) / 2);
  const labelEvery = Math.max(1, Math.ceil(data.length / 8));

  const ticks = [0, 0.5, 1].map((t) => ({
    y: padTop + plotH * (1 - t),
    val: Math.round(maxVal * t),
  }));

  const activeItem = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
          minHeight: "24px",
          marginBottom: "6px",
          fontSize: "12px",
        }}
      >
        <div style={{ display: "inline-flex", gap: "14px" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: "#087F5B",
                display: "inline-block",
              }}
            />
            Pemasukan Berhasil
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: "#DC5252",
                display: "inline-block",
              }}
            />
            Pengeluaran
          </span>
        </div>

        {activeItem && (
          <span style={{ color: "var(--text-muted)" }}>
            <strong>{activeItem.tanggal}</strong>: Masuk{" "}
            <strong style={{ color: "var(--primary-dark)" }}>
              {formatRupiah(activeItem.pemasukan)}
            </strong>{" "}
            • Keluar{" "}
            <strong style={{ color: "var(--danger)" }}>
              {formatRupiah(activeItem.pengeluaran)}
            </strong>
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Grafik Pemasukan dan Pengeluaran"
      >
        {ticks.map((tk, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={tk.y}
              x2={width - padRight}
              y2={tk.y}
              stroke="#E5EBE7"
              strokeDasharray={i === 0 ? "none" : "4 3"}
            />
            <text
              x={padLeft - 8}
              y={tk.y + 4}
              textAnchor="end"
              fontSize="10"
              fill="#77827C"
            >
              {formatCompactRupiah(tk.val)}
            </text>
          </g>
        ))}

        {data.map((d, idx) => {
          const inc = Number(d.pemasukan || 0);
          const exp = Number(d.pengeluaran || 0);
          const incH = Math.max(inc > 0 ? 3 : 0, (inc / maxVal) * plotH);
          const expH = Math.max(exp > 0 ? 3 : 0, (exp / maxVal) * plotH);

          const groupStart = padLeft + idx * stepX + (stepX - groupW) / 2;
          const isHovered = hoverIdx === idx;

          return (
            <g
              key={d.tanggal}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <rect
                x={padLeft + idx * stepX}
                y={padTop}
                width={stepX}
                height={plotH}
                fill={isHovered ? "rgba(8, 127, 91, 0.05)" : "transparent"}
              />
              <rect
                x={groupStart}
                y={padTop + plotH - incH}
                width={singleBarW}
                height={incH}
                rx="3"
                fill="#087F5B"
              />
              <rect
                x={groupStart + singleBarW + 2}
                y={padTop + plotH - expH}
                width={singleBarW}
                height={expH}
                rx="3"
                fill="#DC5252"
              />
              {(idx % labelEvery === 0 || idx === data.length - 1) && (
                <text
                  x={padLeft + idx * stepX + stepX / 2}
                  y={height - 12}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#77827C"
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * 3. Grafik Ringkasan Penjualan Bulanan (6 Bulan Terakhir)
 */
export function MonthlySalesChart({ data = [] }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const hasAnyMonthly = data.some(
    (d) =>
      Number(d.penjualan_berhasil || 0) > 0 || Number(d.pengeluaran || 0) > 0
  );

  if (!data.length || !hasAnyMonthly) {
    return (
      <ChartEmptyBox
        title="Belum Ada Riwayat Penjualan Bulanan"
        description="Ringkasan omzet penjualan bulanan akan terisi otomatis berdasarkan transaksi berstatus berhasil."
      />
    );
  }

  const maxVal = Math.max(
    ...data.map((d) =>
      Math.max(Number(d.penjualan_berhasil || 0), Number(d.pengeluaran || 0))
    ),
    1
  );

  const width = 560;
  const height = 225;
  const padLeft = 64;
  const padRight = 16;
  const padTop = 22;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const stepX = plotW / data.length;
  const barW = Math.min(38, stepX * 0.48);

  const ticks = [0, 0.5, 1].map((t) => ({
    y: padTop + plotH * (1 - t),
    val: Math.round(maxVal * t),
  }));

  const activeItem = hoverIdx !== null ? data[hoverIdx] : null;

  return (
    <div>
      <div
        style={{
          minHeight: "24px",
          marginBottom: "6px",
          fontSize: "12px",
          color: "var(--text-muted)",
        }}
      >
        {activeItem ? (
          <span>
            <strong>{activeItem.label}</strong>: Penjualan{" "}
            <strong style={{ color: "var(--primary-dark)" }}>
              {formatRupiah(activeItem.penjualan_berhasil)}
            </strong>{" "}
            ({activeItem.jumlah_transaksi} trx) • Pengeluaran{" "}
            <strong style={{ color: "var(--danger)" }}>
              {formatRupiah(activeItem.pengeluaran)}
            </strong>
          </span>
        ) : (
          <span>Tren penjualan berhasil dalam 6 bulan terakhir</span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: "100%", height: "auto", display: "block" }}
        role="img"
        aria-label="Grafik Ringkasan Penjualan Bulanan"
      >
        {ticks.map((tk, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={tk.y}
              x2={width - padRight}
              y2={tk.y}
              stroke="#E5EBE7"
              strokeDasharray={i === 0 ? "none" : "4 3"}
            />
            <text
              x={padLeft - 8}
              y={tk.y + 4}
              textAnchor="end"
              fontSize="10"
              fill="#77827C"
            >
              {formatCompactRupiah(tk.val)}
            </text>
          </g>
        ))}

        {data.map((d, idx) => {
          const val = Number(d.penjualan_berhasil || 0);
          const barH = Math.max(val > 0 ? 4 : 0, (val / maxVal) * plotH);
          const x = padLeft + idx * stepX + (stepX - barW) / 2;
          const y = padTop + plotH - barH;
          const isHovered = hoverIdx === idx;

          return (
            <g
              key={d.bulan}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <rect
                x={padLeft + idx * stepX}
                y={padTop}
                width={stepX}
                height={plotH}
                fill="transparent"
              />
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx="6"
                fill={isHovered ? "#1D4ED8" : "#2563EB"}
              />
              {val > 0 && (
                <text
                  x={x + barW / 2}
                  y={Math.max(12, y - 5)}
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="700"
                  fill="#1E3A8A"
                >
                  {formatCompactRupiah(val)}
                </text>
              )}
              <text
                x={padLeft + idx * stepX + stepX / 2}
                y={height - 12}
                textAnchor="middle"
                fontSize="10.5"
                fontWeight="600"
                fill="#55605A"
              >
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * 4. Grafik Distribusi Pengeluaran Berdasarkan Kategori (Donut SVG + Breakdown)
 */
export function ExpenseCategoryChart({ data = [] }) {
  const totalAll = data.reduce((acc, item) => acc + Number(item.total || 0), 0);

  if (!data.length || totalAll <= 0) {
    return (
      <ChartEmptyBox
        icon={PieChartIcon}
        title="Belum Ada Pengeluaran pada Periode Ini"
        description="Distribusi persentase kategori pengeluaran akan tampil setelah Admin mencatat pengeluaran pada periode terpilih."
      />
    );
  }

  const size = 164;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  // Hitung offset kumulatif secara deklaratif tanpa mutasi variabel luar saat render
  const segments = data.reduce((acc, item, idx) => {
    const val = Number(item.total || 0);
    const fraction = totalAll > 0 ? val / totalAll : 0;
    const dashLen = fraction * circumference;
    const prevOffset =
      acc.length > 0 ? acc[acc.length - 1].nextOffset : 0;

    acc.push({
      ...item,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
      dashLen,
      dashOffset: -prevOffset,
      nextOffset: prevOffset + dashLen,
    });
    return acc;
  }, []);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "164px 1fr",
        gap: "18px",
        alignItems: "center",
      }}
      className="donut-chart-layout"
    >
      <div style={{ position: "relative", width: size, height: size, margin: "0 auto" }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label="Distribusi Pengeluaran per Kategori"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="#EEF2EF"
            strokeWidth={strokeWidth}
          />
          <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            {segments.map((seg) => (
              <circle
                key={seg.kategori}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${seg.dashLen} ${circumference}`}
                strokeDashoffset={seg.dashOffset}
              />
            ))}
          </g>
        </svg>
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            padding: "18px",
          }}
        >
          <span style={{ fontSize: "10px", color: "var(--text-muted)", fontWeight: 700 }}>
            TOTAL
          </span>
          <strong style={{ fontSize: "12.5px", color: "var(--text-main)" }}>
            {formatCompactRupiah(totalAll)}
          </strong>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {segments.map((seg) => (
          <div
            key={seg.kategori}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              fontSize: "12.5px",
              padding: "6px 10px",
              borderRadius: "8px",
              background: "var(--surface-subtle)",
              border: "1px solid var(--border-color)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: seg.color,
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontWeight: 600,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {seg.kategori}
              </span>
            </div>
            <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
              <strong style={{ color: "var(--text-main)" }}>
                {formatRupiah(seg.total)}
              </strong>{" "}
              <span style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                ({seg.persentase}%)
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

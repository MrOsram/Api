/**
 * Canvas chart renderer.
 *
 * A canvas in a hidden container is enough for bar/line charts, and it removes a
 * 400 kB charting dependency plus the export-to-image step that usually follows.
 * The PNG is produced directly, so it can be stored with the other media.
 */
export function drawChart(o: { title: string; labels: string[]; values: number[] }): string {
  if (typeof document === "undefined") throw new Error("Charts need a document (browser) context.");
  const W = 960, H = 540, pad = 64;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser did not provide a 2D canvas context.");
  ctx.fillStyle = "#0b0d12";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#e8eaf0";
  ctx.font = "600 24px system-ui, sans-serif";
  ctx.fillText(o.title.slice(0, 80), pad, pad * 0.7);
  const max = Math.max(...o.values, 1), min = Math.min(0, ...o.values);
  const plotW = W - pad * 2, plotH = H - pad * 2;
  const y = (v: number) => pad + plotH - ((v - min) / (max - min || 1)) * plotH;
  ctx.strokeStyle = "#252a36";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gy = pad + (plotH / 4) * i;
    ctx.beginPath(); ctx.moveTo(pad, gy); ctx.lineTo(W - pad, gy); ctx.stroke();
    ctx.fillStyle = "#8b93a7"; ctx.font = "12px system-ui, sans-serif";
    ctx.fillText(String(Math.round(max - ((max - min) / 4) * i)), 8, gy + 4);
  }
  const step = plotW / Math.max(1, o.values.length);
  ctx.strokeStyle = "#8b5cf6"; ctx.lineWidth = 2.5;
  ctx.beginPath();
  o.values.forEach((v, i) => {
    const cx = pad + step * i + step / 2, cy = y(v);
    if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
  });
  ctx.stroke();
  o.values.forEach((v, i) => {
    const cx = pad + step * i + step / 2, cy = y(v);
    ctx.fillStyle = "#8b5cf6";
    ctx.beginPath(); ctx.arc(cx, cy, 4, 0, Math.PI * 2); ctx.fill();
    if (o.values.length <= 20) {
      ctx.fillStyle = "#8b93a7"; ctx.font = "11px system-ui, sans-serif";
      ctx.fillText((o.labels[i] ?? String(i + 1)).slice(0, 12), cx - 18, H - pad + 20);
    }
  });
  return canvas.toDataURL("image/png");
}

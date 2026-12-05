import type { AttachedVideoAsset, UploadedCsvDataset } from './types';

const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // local metadata probe only (never uploaded)

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Parses a user-uploaded CSV dataset locally and computes deterministic column KPIs
 * (counts, sums, averages, min/max, top categories) so Analytics can analyze REAL numbers.
 */
export async function parseUploadedCsvFile(file: File): Promise<UploadedCsvDataset> {
  if (!/\.csv$/i.test(file.name) && !file.type.includes('csv') && file.type !== 'text/plain') {
    throw new Error('Please select a valid .csv file.');
  }
  if (file.size === 0 || file.size > MAX_CSV_BYTES) {
    throw new Error('CSV file must be non-empty and under 2 MB.');
  }

  const rawText = (await file.text()).replace(/^\uFEFF/, '');
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const columns = parseCsvLine(lines[0]).slice(0, 20).map((c, idx) => c.slice(0, 48) || `Column_${idx + 1}`);
  const dataLines = lines.slice(1, 501);
  const rows = dataLines.map((line) => parseCsvLine(line));

  const colStats: string[] = [];
  columns.forEach((col, cIdx) => {
    const rawVals = rows.map((r) => (r[cIdx] ?? '').trim()).filter(Boolean);
    const numericVals = rawVals
      .map((v) => Number(v.replace(/[$,%\s,]/g, '')))
      .filter((n) => Number.isFinite(n));

    if (rawVals.length > 0 && numericVals.length >= rawVals.length * 0.6) {
      const sum = numericVals.reduce((a, b) => a + b, 0);
      const avg = sum / numericVals.length;
      const min = Math.min(...numericVals);
      const max = Math.max(...numericVals);
      colStats.push(
        `- ${col} (numeric, n=${numericVals.length}): sum=${Math.round(sum * 100) / 100}, avg=${Math.round(avg * 100) / 100}, min=${min}, max=${max}`,
      );
    } else {
      const freq = new Map<string, number>();
      for (const v of rawVals) {
        const key = v.slice(0, 40);
        freq.set(key, (freq.get(key) ?? 0) + 1);
      }
      const top = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([k, count]) => `${k} (${count})`)
        .join(', ');
      colStats.push(`- ${col} (categorical, ${freq.size} unique): top = ${top || 'n/a'}`);
    }
  });

  const sampleRows = rows
    .slice(0, 8)
    .map((r) => columns.map((c, i) => `${c}=${(r[i] ?? '').slice(0, 40)}`).join(' | '));

  const summaryText = [
    `File: ${file.name}`,
    `Total Rows Analyzed: ${rows.length}${lines.length - 1 > 500 ? ` (capped from ${lines.length - 1})` : ''}`,
    `Columns (${columns.length}): ${columns.join(', ')}`,
    'Deterministic Column Statistics:',
    ...colStats,
    'First Sample Rows:',
    ...sampleRows.map((s) => `  ${s}`),
  ]
    .join('\n')
    .slice(0, 5800);

  return {
    fileName: file.name.slice(0, 120),
    rowCount: rows.length,
    columnCount: columns.length,
    columns,
    summaryText,
    uploadedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

function formatAspectRatio(w: number, h: number): string {
  if (!w || !h) return 'unknown';
  const r = w / h;
  if (Math.abs(r - 16 / 9) < 0.08) return '16:9 (Landscape)';
  if (Math.abs(r - 9 / 16) < 0.08) return '9:16 (Vertical / Reels)';
  if (Math.abs(r - 1) < 0.08) return '1:1 (Square)';
  if (Math.abs(r - 4 / 5) < 0.08) return '4:5 (Social Portrait)';
  if (Math.abs(r - 4 / 3) < 0.08) return '4:3 (Classic)';
  return `${w}:${h}`;
}

/**
 * Inspects a local video file inside the browser (<video> metadata + single frame preview).
 * The raw video file NEVER leaves the user's device; only safe metadata text is shared with Video Editor.
 */
export async function probeLocalVideoFile(file: File): Promise<AttachedVideoAsset> {
  if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v)$/i.test(file.name)) {
    throw new Error('Please choose a supported video file (.mp4, .webm, .mov).');
  }
  if (file.size === 0 || file.size > MAX_VIDEO_BYTES) {
    throw new Error('Video file must be non-empty and under 500 MB.');
  }

  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not read metadata from this video file.'));
    });

    const durationSec = Math.round((Number.isFinite(video.duration) ? video.duration : 0) * 10) / 10;
    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const aspectRatio = formatAspectRatio(width, height);
    const fileSizeMb = Math.round((file.size / (1024 * 1024)) * 10) / 10;

    let thumbnailDataUrl: string | undefined;
    try {
      if (width > 0 && height > 0) {
        video.currentTime = Math.min(1, durationSec * 0.15);
        await new Promise<void>((resolve) => {
          const done = () => resolve();
          video.onseeked = done;
          window.setTimeout(done, 600);
        });
        const canvas = document.createElement('canvas');
        const targetW = 240;
        const targetH = Math.max(90, Math.round((height / width) * targetW));
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, targetW, targetH);
          const candidate = canvas.toDataURL('image/jpeg', 0.72);
          if (candidate.startsWith('data:image/jpeg;base64,')) {
            thumbnailDataUrl = candidate;
          }
        }
      }
    } catch {
      // Thumbnail extraction is optional
    }

    const mins = Math.floor(durationSec / 60);
    const rem = Math.round(durationSec % 60);
    const durationLabel = `${mins}:${String(rem).padStart(2, '0')} (${durationSec}s)`;

    const summaryText = [
      `Video Filename: ${file.name}`,
      `Format / MIME: ${file.type || 'video/mp4'}`,
      `File Size: ${fileSizeMb} MB`,
      `Duration: ${durationLabel}`,
      `Resolution: ${width}x${height}`,
      `Aspect Ratio: ${aspectRatio}`,
      'Note: Video inspected locally in browser; automated MP4 rendering is not attached, so provide timecode-accurate editing instructions.',
    ].join('\n');

    return {
      fileName: file.name.slice(0, 120),
      fileSizeMb,
      mimeType: file.type || 'video/mp4',
      durationSec,
      width,
      height,
      aspectRatio,
      thumbnailDataUrl,
      summaryText,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

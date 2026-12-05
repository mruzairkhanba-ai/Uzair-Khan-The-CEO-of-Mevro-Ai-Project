import type { MeetingTaskRecord, TaskTable } from './types';

function sanitizeFileSlug(raw: string, fallback = 'mevro-report'): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return slug || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel cells starting with =, +, -, @, tab, CR)
 * and applies RFC-4180 quoting.
 */
function safeCsvCell(raw: string): string {
  const str = String(raw ?? '').replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

function escapeXml(raw: string): string {
  const str = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return neutralized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function downloadTableAsCsv(table: TaskTable): void {
  const lines = [
    table.columns.map(safeCsvCell).join(','),
    ...table.rows.map((row) => table.columns.map((_, i) => safeCsvCell(row[i] ?? '')).join(',')),
  ];
  // UTF-8 BOM ensures Excel renders international characters cleanly
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  triggerBlobDownload(blob, `${sanitizeFileSlug(table.filenameBase)}.csv`);
}

/**
 * Generates a native Microsoft Excel SpreadsheetML (.xls) workbook with styled header
 * row and formula-injection neutralization—opens directly in Excel, Google Sheets, and LibreOffice.
 */
export function downloadTableAsExcel(table: TaskTable, sheetLabel = 'Report'): void {
  const safeSheet = sheetLabel.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report';
  const headerCells = table.columns
    .map(
      (col) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(col)}</Data></Cell>`,
    )
    .join('');

  const dataRows = table.rows
    .map((row) => {
      const cells = table.columns
        .map((_, idx) => {
          const val = String(row[idx] ?? '');
          return `<Cell ss:StyleID="Body"><Data ss:Type="String">${escapeXml(val)}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n');

  const colDefs = table.columns
    .map((c) => {
      const width = Math.max(105, Math.min(260, c.length * 10 + 48));
      return `<Column ss:AutoFitWidth="1" ss:Width="${width}"/>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Header">
      <Font ss:Bold="1" ss:Color="#FFFFFF" ss:Size="10"/>
      <Interior ss:Color="#0B2E20" ss:Pattern="Solid"/>
      <Alignment ss:Vertical="Center" ss:WrapText="1"/>
    </Style>
    <Style ss:ID="Body">
      <Font ss:Color="#111827" ss:Size="10"/>
      <Alignment ss:Vertical="Top" ss:WrapText="1"/>
    </Style>
  </Styles>
  <Worksheet ss:Name="${escapeXml(safeSheet)}">
    <Table>
      ${colDefs}
      <Row ss:Height="24">${headerCells}</Row>
      ${dataRows}
    </Table>
  </Worksheet>
</Workbook>`;

  const blob = new Blob([xml], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  triggerBlobDownload(blob, `${sanitizeFileSlug(table.filenameBase)}.xls`);
}

export function downloadTaskReportMarkdown(task: MeetingTaskRecord): void {
  const parts: string[] = [
    `# ${task.title}`,
    '',
    `- **Agent:** ${task.agentName} (${task.agentRole})`,
    `- **Status:** ${task.status}`,
    `- **Timestamp:** ${task.updatedAt}`,
    `- **Prompt:** ${task.prompt}`,
    '',
    '## Executive Summary',
    task.summary,
    '',
  ];

  if (task.limitationNote) {
    parts.push('## Limitation / Note', task.limitationNote, '');
  }

  if (task.findings.length > 0) {
    parts.push('## Key Findings', ...task.findings.map((f) => `- ${f}`), '');
  }

  parts.push('## Full Report', task.reportMarkdown, '');

  if (task.table && task.table.rows.length > 0) {
    parts.push(
      `## ${task.table.title}`,
      `| ${task.table.columns.join(' | ')} |`,
      `| ${task.table.columns.map(() => '---').join(' | ')} |`,
      ...task.table.rows.map((r) => `| ${r.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`),
      '',
    );
  }

  if (task.sources.length > 0) {
    parts.push(
      '## Verified Sources',
      ...task.sources.map((s) => `- [${s.title}](${s.url}) (${s.domain})`),
      '',
    );
  }

  const blob = new Blob([parts.join('\n')], { type: 'text/markdown;charset=utf-8;' });
  triggerBlobDownload(blob, `${sanitizeFileSlug(`${task.agentId}-${task.title}`)}.md`);
}

export function downloadTaskReportJson(task: MeetingTaskRecord): void {
  const blob = new Blob([JSON.stringify(task, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  triggerBlobDownload(blob, `${sanitizeFileSlug(`${task.agentId}-${task.title}`)}.json`);
}

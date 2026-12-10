// Builds Excel (.xlsx) and Word (.docx) files from saved reports, on demand at download time.
// Nothing is stored as a file: reports keep structured data (Markdown and/or sheets) in DynamoDB.
// Cell values are always written as plain values (never formulas), so text like "=HYPERLINK(...)" stays text.
import ExcelJS from "exceljs";
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType,
} from "docx";

/** Snapshot reports (generated from the Reports page) as sheets. */
function snapshotSheets(s) {
  return [
    { name: "Totals", columns: ["Metric", "Value"], rows: Object.entries(s.totals || {}).map(([k, v]) => [k, v ?? ""]) },
    { name: "Projects", columns: ["Project", "Tasks", "Done", "Progress %", "Agent runs"], rows: (s.byProject || []).map((p) => [p.name, p.tasks, p.done, p.progress, p.runs]) },
    { name: "AI models", columns: ["Model", "Cost (USD)"], rows: (s.byModel || []).map((m) => [m.label, Number(m.costUsd) || 0]) },
    { name: "Daily", columns: ["Day", "Created", "Completed", "Runs", "Cost (USD)"], rows: (s.series || []).map((d) => [d.day, d.created, d.completed, d.runs, Number(d.costUsd) || 0]) },
  ];
}
const sheetsOf = (report) => report.sheets?.length ? report.sheets : report.snapshot ? snapshotSheets(report.snapshot) : [];

export async function buildXlsx(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "NEXORA";
  wb.created = new Date(report.createdAt || Date.now());
  for (const sheet of sheetsOf(report)) {
    const ws = wb.addWorksheet(sheet.name);
    ws.addRow(sheet.columns);
    for (const row of sheet.rows) ws.addRow(row.map((c) => (c === null || c === undefined ? "" : c)));
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.columns.forEach((col, i) => {
      const longest = Math.max(String(sheet.columns[i] ?? "").length, ...sheet.rows.map((r) => String(r[i] ?? "").length));
      col.width = Math.min(Math.max(longest + 2, 8), 60);
    });
  }
  if (!wb.worksheets.length) wb.addWorksheet("Report").addRow([report.title]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ── Markdown → Word (the subset agents write: headings, bullets, numbered lists, tables, **bold**) ── */
function runs(text) {
  return String(text).split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part) =>
    part.startsWith("**") && part.endsWith("**") ? new TextRun({ text: part.slice(2, -2), bold: true }) : new TextRun(part.replace(/`/g, "")));
}
function table(rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map((cells, r) => new TableRow({
      tableHeader: r === 0,
      children: cells.map((c) => new TableCell({ children: [new Paragraph({ children: r === 0 ? [new TextRun({ text: String(c ?? ""), bold: true })] : runs(String(c ?? "")) })] })),
    })),
  });
}
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
export function markdownToBlocks(md) {
  const blocks = [];
  const lines = String(md || "").replace(/\r/g, "").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trimEnd();
    if (!line.trim()) continue;
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        const cells = lines[i].trim().slice(1, -1).split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      i--;
      if (rows.length) blocks.push(table(rows), new Paragraph(""));
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { blocks.push(new Paragraph({ heading: HEADINGS[Math.min(h[1].length, 3) - 1], children: runs(h[2]) })); continue; }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    if (bullet) { blocks.push(new Paragraph({ bullet: { level: line.search(/\S/) >= 2 ? 1 : 0 }, children: runs(bullet[1]) })); continue; }
    const num = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    if (num) { blocks.push(new Paragraph({ children: [new TextRun(`${num[1]}. `), ...runs(num[2])] })); continue; }
    if (/^-{3,}$/.test(line.trim())) continue;
    blocks.push(new Paragraph({ children: runs(line) }));
  }
  return blocks;
}

export async function buildDocx(report) {
  const children = [new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(report.title || "Report")] })];
  if (report.createdAt) children.push(new Paragraph({ children: [new TextRun({ text: `Created ${report.createdAt.slice(0, 10)}`, italics: true })] }));
  children.push(...markdownToBlocks(report.summary));
  for (const sheet of sheetsOf(report)) {
    children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(sheet.name)] }));
    children.push(table([sheet.columns, ...sheet.rows]), new Paragraph(""));
  }
  return Packer.toBuffer(new Document({ creator: "NEXORA", title: report.title, sections: [{ children }] }));
}

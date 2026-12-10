// Report download formats. Kept apart from _files.js so the Excel/Word libraries load only when a file is built.
export const FILE_TYPES = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Formats a report can be downloaded in. */
export function formatsFor(report) {
  const out = [];
  if (report.sheets?.length || report.snapshot) out.push("xlsx");
  if (report.summary || report.sheets?.length || report.snapshot) out.push("docx");
  return out;
}

export const fileName = (title, ext) =>
  `${String(title || "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "report"}.${ext}`;

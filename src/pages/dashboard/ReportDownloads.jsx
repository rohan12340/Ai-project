import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { downloadReportFile } from "../../api";
import { Button } from "./ui";

const LABELS = { xlsx: ["Excel", FileSpreadsheet], docx: ["Word", FileText] };

/** Excel / Word download buttons for one report. formats: ["xlsx", "docx"] from the API. */
export default function ReportDownloads({ id, formats = [], small = true }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!formats.length) return null;
  const run = async (format) => {
    setBusy(format); setError("");
    try { await downloadReportFile(id, format); } catch (e) { setError(e.message); } finally { setBusy(""); }
  };
  return (
    <span className="row-actions">
      {formats.map((f) => {
        const [label, Icon] = LABELS[f] || [f, FileText];
        return <Button key={f} variant="secondary" small={small} disabled={Boolean(busy)} onClick={() => run(f)}><Icon size={13} /> {busy === f ? "Preparing…" : label}</Button>;
      })}
      {error ? <small className="form-error">{error}</small> : null}
    </span>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check, Download } from "lucide-react";
import { get, patch } from "../api";
import { useWorkspace } from "../workspace";
import { useRole } from "../orgs";
import { Button, SectionHead, Loading, ErrorNote, downloadCsv } from "./dashboard/ui";

const ZONES = ["Asia/Kolkata", "UTC", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];

function Switch({ on, toggle, label }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={"switch" + (on ? " on" : "")} onClick={toggle}><span className="knob" /></button>;
}

export default function SettingsPage() {
  const { setSettings: setShared } = useWorkspace();
  const { canAdmin, isOrg } = useRole();
  const [settings, setSettings] = useState(null);
  const [choices, setChoices] = useState([30, 90, 180, 365]);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    get("/api/settings").then((d) => { setSettings(d.settings); setChoices(d.retentionChoices); setName(d.settings.workspaceName); }).catch((e) => setError(e.message));
  }, []);

  const save = async (p, label = "Saved") => {
    setError("");
    try {
      const d = await patch("/api/settings", p);
      setSettings(d.settings); setShared(d.settings);
      setFlash(label); setTimeout(() => setFlash(""), 1800);
    } catch (e) { setError(e.message); }
  };

  const exportData = async () => {
    const [{ projects }, { tasks }] = await Promise.all([get("/api/projects"), get("/api/tasks")]);
    const pName = Object.fromEntries(projects.map((p) => [p.id, p.name]));
    downloadCsv("nexora-tasks.csv", ["Project", "Title", "Status", "Priority", "Due", "Created", "Completed", "Description"],
      tasks.map((t) => [pName[t.projectId] || "", t.title, t.status, t.priority, t.dueDate || "", t.createdAt, t.completedAt || "", t.description || ""]));
  };

  if (!settings) return <div className="page-wrap"><SectionHead eyebrow="Workspace controls" title="Settings" />{error ? <ErrorNote error={error} /> : <Loading />}</div>;
  const zones = ZONES.includes(settings.timezone) ? ZONES : [settings.timezone, ...ZONES];

  return (
    <div className="page-wrap settings-page">
      <SectionHead eyebrow="Workspace controls" title="Settings" action={<>
        {flash ? <span className="saved-flash"><Check size={14} /> {flash}</span> : null}
        <Button variant="secondary" small onClick={exportData}><Download size={15} /> Export tasks (CSV)</Button>
      </>} />
      <ErrorNote error={error} />
      {isOrg && !canAdmin ? <p className="muted small">Only admins can change this organization's settings.</p> : null}
      <fieldset className="settings-fieldset" disabled={!canAdmin}>
      <div className="table-wrap glass-panel">
        <table>
          <thead><tr><th>Setting</th><th>Value</th></tr></thead>
          <tbody>
            <tr>
              <td><b>Workspace name</b><small className="row-hint">Shown in the sidebar and greeting</small></td>
              <td>
                <form className="inline-edit" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save({ workspaceName: name.trim() }, "Workspace renamed"); }}>
                  <input className="form-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Workspace name" />
                  <Button type="submit" small disabled={!name.trim() || name.trim() === settings.workspaceName}>Save</Button>
                </form>
              </td>
            </tr>
            <tr>
              <td><b>Timezone</b><small className="row-hint">Used for dates in your workspace</small></td>
              <td><select className="select-btn" value={settings.timezone} onChange={(e) => save({ timezone: e.target.value })} aria-label="Timezone">{zones.map((z) => <option key={z}>{z}</option>)}</select></td>
            </tr>
            <tr>
              <td><b>In-app notifications</b><small className="row-hint">Agent results and failures in the bell menu</small></td>
              <td><Switch on={settings.inAppNotifications} toggle={() => save({ inAppNotifications: !settings.inAppNotifications })} label="In-app notifications" /></td>
            </tr>
            <tr>
              <td><b>Email me when an automation fails</b><small className="row-hint">Sent to your account email</small></td>
              <td><Switch on={settings.emailOnAutomationFailure} toggle={() => save({ emailOnAutomationFailure: !settings.emailOnAutomationFailure })} label="Email on automation failure" /></td>
            </tr>
            <tr>
              <td><b>Activity retention</b><small className="row-hint">New activity entries are deleted after this period</small></td>
              <td><select className="select-btn" value={settings.activityRetentionDays} onChange={(e) => save({ activityRetentionDays: Number(e.target.value) })} aria-label="Retention">{choices.map((d) => <option key={d} value={d}>{d} days</option>)}</select></td>
            </tr>
            <tr>
              <td><b>Automation rules</b><small className="row-hint">Rules are set per project</small></td>
              <td><Link className="table-action" to="/dashboard/projects">Open a project → Automations</Link></td>
            </tr>
            <tr>
              <td><b>Account & security</b><small className="row-hint">Name and password</small></td>
              <td><Link className="table-action" to="/dashboard/profile">Open profile</Link></td>
            </tr>
            <tr>
              <td><b>AI usage limits</b><small className="row-hint">Daily spend limit per account</small></td>
              <td><Link className="table-action" to="/dashboard/usage">View usage</Link></td>
            </tr>
          </tbody>
        </table>
      </div>
      </fieldset>
    </div>
  );
}

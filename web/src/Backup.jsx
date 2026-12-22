import React, { useState } from "react";
import { Download, FileUp } from "lucide-react";
import { MIN_PASSWORD } from "./backup-file";
import { backupAgency, restoreBackup } from "./ledger";
import { Dialog, saveFile } from "./ui";

function Password({ value, onChange, fresh }) {
  return (
    <label className="field">
      <span>Backup password</span>
      <input
        type="password"
        value={value}
        autoComplete={fresh ? "new-password" : "current-password"}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

export function BackupDialog({ s, onClose, onSaved }) {
  const [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const text = await backupAgency(s, password);
      saveFile(`agency-backup-${s.program}.json`, text, "application/json");
      onSaved();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Dialog label="Save a backup" onClose={onClose}>
      <h2>Save a backup</h2>
      <p>
        One file with your household list, cards and program. Use it to carry on
        if this browser loses its data, or on another computer.
      </p>
      <form onSubmit={submit}>
        <Password value={password} onChange={setPassword} fresh />
        <p className="note under">
          At least {MIN_PASSWORD} characters. Keep it somewhere safe, because
          nobody can recover it.
        </p>
        {error && <p role="alert">{error}</p>}
        <button
          className="primary wide"
          disabled={busy || password.length < MIN_PASSWORD}
        >
          <Download size={18} /> {busy ? "Encrypting…" : "Download backup"}
        </button>
      </form>
    </Dialog>
  );
}

export function RestoreDialog({ onClose, onRestored }) {
  const [file, setFile] = useState(null),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onRestored(await restoreBackup(await file.text(), password));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Dialog label="Restore a backup" onClose={onClose}>
      <h2>Restore a backup</h2>
      <p>The file is opened in this browser. Nothing is uploaded.</p>
      <form onSubmit={submit}>
        <label className="field file">
          <span>Backup file</span>
          <input
            type="file"
            accept=".json,application/json"
            onChange={(e) => setFile(e.target.files[0] || null)}
          />
        </label>
        <Password value={password} onChange={setPassword} />
        {error && <p role="alert">{error}</p>}
        <button className="primary wide" disabled={busy || !file || !password}>
          <FileUp size={18} /> {busy ? "Opening…" : "Restore program"}
        </button>
      </form>
    </Dialog>
  );
}

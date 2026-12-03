import { Save, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { Capabilities, WorkbenchSettings } from '../types';

interface Props {
  capabilities: Capabilities | null;
  onSettingsUpdated: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsView({ capabilities, onSettingsUpdated, onNotify }: Props) {
  const [form, setForm] = useState<WorkbenchSettings | null>(null);

  useEffect(() => {
    api.getSettings().then((r) => setForm(r.settings)).catch(() => {});
  }, []);

  if (!form) return <div className="page-scroll">Loading settings...</div>;

  const save = async () => {
    try {
      const res = await api.updateSettings(form);
      setForm(res.settings);
      onSettingsUpdated();
      onNotify('Settings saved to SQLite');
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Workbench Settings</h1>
          <div className="page-sub">Configure toolchain paths, scrcpy streaming parameters, WebDriverAgent/Appium endpoints, and lab mode</div>
        </div>
        <button className="btn btn-sm btn-primary" onClick={save}>
          <Save size={13} /> Save Settings
        </button>
      </div>

      <div className="grid-2">
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong>Android &amp; scrcpy Configuration</strong>
          <label>
            <div className="page-sub">Custom ADB binary path (optional; leave blank for auto-discovery)</div>
            <input className="input mono" value={form.customAdbPath} onChange={(e) => setForm({ ...form, customAdbPath: e.target.value })} placeholder={capabilities?.android.adbPath || '/path/to/adb'} />
          </label>
          <label>
            <div className="page-sub">Custom scrcpy binary path (optional)</div>
            <input className="input mono" value={form.customScrcpyPath} onChange={(e) => setForm({ ...form, customScrcpyPath: e.target.value })} placeholder={capabilities?.android.scrcpyPath || '/opt/homebrew/bin/scrcpy'} />
          </label>
          <div className="grid-3">
            <label>
              <div className="page-sub">scrcpy Max Size</div>
              <input type="number" className="input mono" value={form.scrcpyMaxSize} onChange={(e) => setForm({ ...form, scrcpyMaxSize: Number(e.target.value) })} />
            </label>
            <label>
              <div className="page-sub">scrcpy Bitrate</div>
              <input className="input mono" value={form.scrcpyBitRate} onChange={(e) => setForm({ ...form, scrcpyBitRate: e.target.value })} />
            </label>
            <label>
              <div className="page-sub">ADB Timeout (ms)</div>
              <input type="number" className="input mono" value={form.adbTimeoutMs} onChange={(e) => setForm({ ...form, adbTimeoutMs: Number(e.target.value) })} />
            </label>
          </div>
        </div>

        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong>iPhone / XCTest / Appium Integration</strong>
          <label>
            <div className="page-sub">WebDriverAgent (WDA) Endpoint URL</div>
            <input className="input mono" value={form.wdaEndpoint} onChange={(e) => setForm({ ...form, wdaEndpoint: e.target.value })} />
          </label>
          <label>
            <div className="page-sub">Appium XCUITest Server URL</div>
            <input className="input mono" value={form.appiumEndpoint} onChange={(e) => setForm({ ...form, appiumEndpoint: e.target.value })} />
          </label>
        </div>
      </div>

      <div className="panel-card" style={{ borderColor: form.simulatedMode ? 'var(--amber)' : 'var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700 }}>
            <ShieldAlert size={15} color="#f59e0b" />
            Simulated Lab Mode (UI &amp; Workflow Development Only)
          </div>
          <div className="page-sub">
            Strictly isolated from real hardware. When enabled, adds clearly labeled [SIM] Android HU &amp; iPhone devices so you can preview dual-device layouts offline without pretending they are real devices.
          </div>
        </div>
        <button
          className={`btn btn-sm ${form.simulatedMode ? 'btn-primary' : ''}`}
          onClick={() => setForm({ ...form, simulatedMode: !form.simulatedMode })}
        >
          {form.simulatedMode ? 'Simulated Mode: ON' : 'Simulated Mode: OFF'}
        </button>
      </div>
    </div>
  );
}

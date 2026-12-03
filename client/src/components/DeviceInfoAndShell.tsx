import { Play, Terminal } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { Device } from '../types';

interface Props {
  device: Device;
  onNotify: (msg: string, isError?: boolean) => void;
}

const PRESET_COMMANDS = [
  { label: 'Top Activity', cmd: 'dumpsys activity activities | grep -E "mResumedActivity|topResumedActivity"' },
  { label: 'Disk Space', cmd: 'df -h' },
  { label: 'Memory Info', cmd: 'cat /proc/meminfo | head -n 12' },
  { label: 'Network Interfaces', cmd: 'ip addr show' },
  { label: 'Device Properties', cmd: 'getprop | head -n 40' }
];

export function DeviceInfoAndShell({ device, onNotify }: Props) {
  const [command, setCommand] = useState('uname -a && getprop ro.build.fingerprint');
  const [output, setOutput] = useState<string>('');
  const [running, setRunning] = useState(false);

  const run = async (cmdToRun: string) => {
    setCommand(cmdToRun);
    setRunning(true);
    try {
      const res = await api.runShell(device.id, cmdToRun);
      setOutput([res.stdout, res.stderr].filter(Boolean).join('\n'));
    } catch (err) {
      onNotify((err as Error).message, true);
    } finally {
      setRunning(false);
    }
  };

  const specs = [
    { label: 'Name', value: device.name },
    { label: 'Platform', value: device.platform.toUpperCase() },
    { label: 'Kind', value: device.kind },
    { label: 'Serial / UDID', value: device.serial || device.udid || '—' },
    { label: 'OS Version', value: device.osVersion || '—' },
    { label: 'SDK / API Level', value: device.sdkVersion || '—' },
    { label: 'Architecture / ABI', value: device.abi || '—' },
    { label: 'Resolution', value: device.resolution || '—' },
    {
      label: 'Battery',
      value:
        typeof device.batteryLevel === 'number'
          ? `${device.batteryLevel}% ${device.batteryCharging ? '(Charging)' : ''}`
          : '—'
    },
    { label: 'IP Address', value: device.ipAddress || '—' }
  ];

  return (
    <div className="tab-body">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 8 }}>
        {specs.map((item) => (
          <div key={item.label} className="panel-card" style={{ padding: '9px 12px' }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.label}</div>
            <div className="mono" style={{ marginTop: 2, wordBreak: 'break-all' }}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {device.platform === 'android' && (
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <Terminal size={14} />
            Quick Diagnostics & Shell
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PRESET_COMMANDS.map((p) => (
              <button key={p.label} className="btn btn-sm" onClick={() => run(p.cmd)} disabled={running}>
                {p.label}
              </button>
            ))}
          </div>
          <form
            style={{ display: 'flex', gap: 6 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (command.trim()) run(command.trim());
            }}
          >
            <input
              className="input mono"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="Enter shell command..."
            />
            <button className="btn btn-sm btn-primary" type="submit" disabled={running || !command.trim()}>
              <Play size={12} />
              Run
            </button>
          </form>
          <pre
            className="mono"
            style={{
              flex: 1,
              minHeight: 0,
              overflow: 'auto',
              margin: 0,
              padding: 10,
              borderRadius: 8,
              background: '#080b10',
              border: '1px solid var(--border)',
              whiteSpace: 'pre-wrap'
            }}
          >
            {output || 'Click a preset above or run any device diagnostic command.'}
          </pre>
        </div>
      )}
    </div>
  );
}

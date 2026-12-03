import { ArrowLeftRight, Bluetooth, Camera, Play, RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api';
import type { BluetoothStatus, Capabilities, Device, UiNode } from '../types';
import { ScreenMirror } from './ScreenMirror';

interface Props {
  devices: Device[];
  capabilities: Capabilities | null;
  androidDevice: Device | null;
  iosDevice: Device | null;
  onSelectAndroid: (id: string) => void;
  onSelectIos: (id: string) => void;
  uiNodes: UiNode[];
  selectedUiNodeId: string | null;
  showUiOverlay: boolean;
  onToggleUiOverlay: () => void;
  onSelectUiNode: (node: UiNode) => void;
  onRefresh: () => void;
  onRunBtWorkflow: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function DualWorkspace({
  devices,
  capabilities,
  androidDevice,
  iosDevice,
  onSelectAndroid,
  onSelectIos,
  uiNodes,
  selectedUiNodeId,
  showUiOverlay,
  onToggleUiOverlay,
  onSelectUiNode,
  onRefresh,
  onRunBtWorkflow,
  onNotify
}: Props) {
  const [splitPct, setSplitPct] = useState(52);
  const [swapped, setSwapped] = useState(false);
  const [btInfo, setBtInfo] = useState<BluetoothStatus | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);

  const androidList = devices.filter((d) => d.platform === 'android');
  const iosList = devices.filter((d) => d.platform === 'ios');

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const container = splitContainerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const onMove = (ev: MouseEvent) => {
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      setSplitPct(Math.max(28, Math.min(72, pct)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const checkBluetooth = async () => {
    if (!androidDevice || androidDevice.status !== 'online') {
      onNotify('Select an online Android Head Unit first.', true);
      return;
    }
    try {
      const st = await api.getBluetoothStatus(androidDevice.id);
      setBtInfo(st);
      onNotify(`HU Bluetooth: ${st.state} · Bonded: ${st.bondedDevices.length}`);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const captureSyncSnapshots = () => {
    let count = 0;
    for (const dev of [androidDevice, iosDevice]) {
      if (dev && dev.status === 'online' && (dev.platform === 'android' || dev.capabilities?.screenshot)) {
        const a = document.createElement('a');
        a.href = api.getScreenshotUrl(dev.id);
        a.download = `${dev.name.replace(/\s+/g, '_')}-${Date.now()}.png`;
        a.click();
        count++;
      }
    }
    if (count === 0) {
      onNotify('No screenshot-capable online device in the workspace.', true);
    } else {
      onNotify(`Captured synchronized screenshots (${count} device(s))`);
    }
  };

  const androidPane = (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', background: '#0d131f', borderBottom: '1px solid var(--border)' }}>
        <span style={{ fontWeight: 700, fontSize: 12, color: '#60a5fa' }}>ANDROID HEAD UNIT</span>
        <select
          className="select"
          style={{ flex: 1, padding: '4px 8px' }}
          value={androidDevice?.id || ''}
          onChange={(e) => onSelectAndroid(e.target.value)}
        >
          <option value="">-- Select Android HU --</option>
          {androidList.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.status})
            </option>
          ))}
        </select>
      </div>
      <ScreenMirror
        device={androidDevice}
        capabilities={capabilities}
        roleLabel="Android Head Unit"
        uiNodes={uiNodes}
        selectedUiNodeId={selectedUiNodeId}
        showUiOverlay={showUiOverlay}
        onToggleUiOverlay={onToggleUiOverlay}
        onSelectUiNode={onSelectUiNode}
        onNotify={onNotify}
      />
    </div>
  );

  const iosPane = (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', background: '#0d131f', borderBottom: '1px solid var(--border)' }}>
        <span style={{ fontWeight: 700, fontSize: 12, color: '#34d399' }}>IPHONE / CARPLAY</span>
        <select
          className="select"
          style={{ flex: 1, padding: '4px 8px' }}
          value={iosDevice?.id || ''}
          onChange={(e) => onSelectIos(e.target.value)}
        >
          <option value="">-- Select iPhone --</option>
          {iosList.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} ({d.status})
            </option>
          ))}
        </select>
      </div>
      <ScreenMirror
        device={iosDevice}
        capabilities={capabilities}
        roleLabel="iPhone / CarPlay"
        onNotify={onNotify}
      />
    </div>
  );

  return (
    <div className="dual-workspace">
      <div className="sync-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13 }}>Dual-Device Cockpit</strong>
          <button className="btn btn-sm" onClick={() => setSwapped((s) => !s)} title="Swap left/right panels">
            <ArrowLeftRight size={12} />
            Swap Panels
          </button>
          <button className="btn btn-sm" onClick={onRefresh}>
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm" onClick={checkBluetooth}>
            <Bluetooth size={12} />
            Check HU Bluetooth
          </button>
          <button className="btn btn-sm" onClick={captureSyncSnapshots}>
            <Camera size={12} />
            Sync Snapshot
          </button>
          <button className="btn btn-sm btn-primary" onClick={onRunBtWorkflow}>
            <Play size={12} />
            Start BT Pairing Workflow
          </button>
        </div>
      </div>

      {btInfo && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 14px', background: '#111a2e', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
          <span>
            <strong>HU Bluetooth:</strong> <span className="mono">{btInfo.state}</span> · Adapter:{' '}
            <span className="mono">{btInfo.adapterName || '—'}</span> · Bonded:{' '}
            <span className="mono">
              {btInfo.bondedDevices.length ? btInfo.bondedDevices.map((b) => b.name).join(', ') : 'None'}
            </span>
          </span>
          <button className="btn btn-sm" onClick={() => setBtInfo(null)}>Dismiss</button>
        </div>
      )}

      <div ref={splitContainerRef} className="dual-split">
        <div style={{ width: `${splitPct}%`, display: 'flex', minWidth: 260, minHeight: 0 }}>
          {swapped ? iosPane : androidPane}
        </div>
        <div className="split-resizer" onMouseDown={startResize} title="Drag to resize panels" />
        <div style={{ flex: 1, display: 'flex', minWidth: 260, minHeight: 0 }}>
          {swapped ? androidPane : iosPane}
        </div>
      </div>
    </div>
  );
}

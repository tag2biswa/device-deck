import {
  ArrowLeft,
  Camera,
  CornerDownLeft,
  Delete,
  Eye,
  Home,
  Link2,
  Pause,
  Play,
  Power,
  RotateCw,
  Send,
  Smartphone,
  Square,
  Volume1,
  Volume2
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Device, UiNode } from '../types';

interface Props {
  device: Device | null;
  uiNodes: UiNode[];
  selectedUiNodeId: string | null;
  showUiOverlay: boolean;
  onToggleUiOverlay: () => void;
  onSelectUiNode: (node: UiNode) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

interface Ripple {
  id: number;
  xPct: number;
  yPct: number;
}

export function ScreenMirror({
  device,
  uiNodes,
  selectedUiNodeId,
  showUiOverlay,
  onToggleUiOverlay,
  onSelectUiNode,
  onNotify
}: Props) {
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [fps, setFps] = useState(4);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState({ width: 1080, height: 1920 });
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const [textInput, setTextInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [rotation, setRotation] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const lastUrlRef = useRef<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ clientX: number; clientY: number; devX: number; devY: number; time: number } | null>(
    null
  );

  useEffect(() => {
    setStreamError(null);
    if (lastUrlRef.current) {
      URL.revokeObjectURL(lastUrlRef.current);
      lastUrlRef.current = null;
    }
    setFrameUrl(null);

    if (!device || device.status !== 'online') return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/stream?id=${encodeURIComponent(device.id)}&fps=${fps}`);
    ws.binaryType = 'blob';
    wsRef.current = ws;

    ws.onmessage = (event) => {
      if (event.data instanceof Blob) {
        const nextUrl = URL.createObjectURL(event.data);
        if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
        lastUrlRef.current = nextUrl;
        setFrameUrl(nextUrl);
        setStreamError(null);
      } else {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed.type === 'error') setStreamError(parsed.error);
        } catch {
          // ignore
        }
      }
    };

    ws.onerror = () => setStreamError('WebSocket stream disconnected');

    return () => {
      ws.close();
      wsRef.current = null;
      if (lastUrlRef.current) {
        URL.revokeObjectURL(lastUrlRef.current);
        lastUrlRef.current = null;
      }
    };
  }, [device?.id, device?.status]);

  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ paused, fps }));
    }
  }, [paused, fps]);

  const toDeviceCoords = (clientX: number, clientY: number) => {
    const el = wrapperRef.current;
    if (!el) return { devX: 0, devY: 0, xPct: 0, yPct: 0 };
    const rect = el.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return {
      devX: Math.round(xPct * naturalSize.width),
      devY: Math.round(yPct * naturalSize.height),
      xPct: xPct * 100,
      yPct: yPct * 100
    };
  };

  const addRipple = (xPct: number, yPct: number) => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-5), { id, xPct, yPct }]);
    setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 500);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!device || device.status !== 'online' || showUiOverlay) return;
    const { devX, devY } = toDeviceCoords(e.clientX, e.clientY);
    dragStartRef.current = { clientX: e.clientX, clientY: e.clientY, devX, devY, time: Date.now() };
  };

  const handlePointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!device || !dragStartRef.current) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const end = toDeviceCoords(e.clientX, e.clientY);
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    const elapsed = Date.now() - start.time;

    addRipple(end.xPct, end.yPct);

    try {
      if (dist < 10) {
        if (elapsed > 550) {
          await api.sendInput(device.id, {
            type: 'swipe',
            x1: start.devX,
            y1: start.devY,
            x2: start.devX,
            y2: start.devY,
            duration: 700
          });
        } else {
          await api.sendInput(device.id, { type: 'tap', x: end.devX, y: end.devY });
        }
      } else {
        await api.sendInput(device.id, {
          type: 'swipe',
          x1: start.devX,
          y1: start.devY,
          x2: end.devX,
          y2: end.devY,
          duration: Math.max(150, Math.min(800, elapsed))
        });
      }
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const sendKey = async (key: string) => {
    if (!device) return;
    try {
      await api.sendInput(device.id, { type: 'key', key });
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || !textInput) return;
    try {
      await api.sendInput(device.id, { type: 'text', text: textInput });
      setTextInput('');
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleOpenUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!device || !urlInput.trim()) return;
    try {
      await api.sendInput(device.id, { type: 'openUrl', url: urlInput.trim() });
      onNotify(`Opened URL on ${device.name}`);
      setUrlInput('');
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleRotate = async () => {
    if (!device) return;
    const next = (rotation + 1) % 4;
    setRotation(next);
    try {
      await api.sendInput(device.id, { type: 'rotate', rotation: next });
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  if (!device) {
    return (
      <section className="mirror-pane">
        <div className="empty-state">
          <Smartphone size={40} color="var(--text-muted)" />
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No device selected</div>
          <div>Pick an Android or iOS device from the left sidebar to mirror and control it visually.</div>
        </div>
      </section>
    );
  }

  return (
    <section className="mirror-pane">
      <div className="mirror-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="btn btn-sm"
            onClick={() => setPaused((p) => !p)}
            disabled={device.status !== 'online'}
          >
            {paused ? <Play size={12} /> : <Pause size={12} />}
            {paused ? 'Resume' : 'Pause'}
          </button>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--text-secondary)' }}>
            FPS
            <select
              className="input"
              style={{ width: 60, padding: '3px 6px' }}
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
            >
              <option value={1}>1</option>
              <option value={2}>2</option>
              <option value={4}>4</option>
              <option value={8}>8</option>
              <option value={12}>12</option>
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {device.platform === 'android' && (
            <button
              className={`btn btn-sm ${showUiOverlay ? 'btn-primary' : ''}`}
              onClick={onToggleUiOverlay}
              disabled={device.status !== 'online'}
              title="Overlay clickable UI hierarchy bounds on the live screen"
            >
              <Eye size={12} />
              Inspect UI
            </button>
          )}
          <a
            className="btn btn-sm"
            href={`/api/devices/${encodeURIComponent(device.id)}/screenshot`}
            download={`${device.name.replace(/\s+/g, '_')}.png`}
            title="Download PNG Screenshot"
          >
            <Camera size={12} />
            Snap
          </a>
        </div>
      </div>

      <div className="mirror-stage">
        {device.status !== 'online' ? (
          <div className="empty-state">
            <Smartphone size={36} color="var(--text-muted)" />
            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{device.name} is {device.status}</div>
            <div>
              {device.status === 'unauthorized'
                ? 'Accept the "Allow USB debugging?" prompt on your device screen.'
                : 'Start this emulator/simulator from the left panel to begin mirroring.'}
            </div>
          </div>
        ) : (
          <div className="phone-bezel">
            <div
              ref={wrapperRef}
              className="screen-wrapper"
              onPointerDown={handlePointerDown}
              onPointerUp={handlePointerUp}
            >
              {frameUrl ? (
                <img
                  src={frameUrl}
                  alt={device.name}
                  className="screen-img"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    if (img.naturalWidth && img.naturalHeight) {
                      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
                    }
                  }}
                />
              ) : (
                <div style={{ width: 280, height: 520, display: 'grid', placeItems: 'center', color: 'var(--text-secondary)' }}>
                  {streamError ? streamError : 'Connecting screen stream...'}
                </div>
              )}

              {showUiOverlay &&
                uiNodes.map((node) => {
                  if (!node.bounds || node.bounds.width <= 0 || node.bounds.height <= 0) return null;
                  const left = (node.bounds.left / naturalSize.width) * 100;
                  const top = (node.bounds.top / naturalSize.height) * 100;
                  const width = (node.bounds.width / naturalSize.width) * 100;
                  const height = (node.bounds.height / naturalSize.height) * 100;
                  return (
                    <div
                      key={node.id}
                      className={`ui-overlay-box ${selectedUiNodeId === node.id ? 'selected' : ''}`}
                      style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                      title={`${node.className} ${node.resourceId || node.text}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectUiNode(node);
                      }}
                    />
                  );
                })}

              {ripples.map((r) => (
                <span key={r.id} className="touch-ripple" style={{ left: `${r.xPct}%`, top: `${r.yPct}%` }} />
              ))}
            </div>
          </div>
        )}
      </div>

      {streamError && device.status === 'online' && (
        <div style={{ fontSize: 11, color: 'var(--amber)', textAlign: 'center' }}>{streamError}</div>
      )}

      <div className="hardware-dock">
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_BACK')} disabled={device.status !== 'online'} title="Back">
          <ArrowLeft size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_HOME')} disabled={device.status !== 'online'} title="Home">
          <Home size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_APP_SWITCH')} disabled={device.status !== 'online'} title="Recents">
          <Square size={12} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_VOLUME_DOWN')} disabled={device.status !== 'online'} title="Volume Down">
          <Volume1 size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_VOLUME_UP')} disabled={device.status !== 'online'} title="Volume Up">
          <Volume2 size={13} />
        </button>
        <button className="btn btn-sm" onClick={() => sendKey('KEYCODE_POWER')} disabled={device.status !== 'online'} title="Power">
          <Power size={13} />
        </button>
        {device.platform === 'android' && (
          <button className="btn btn-sm" onClick={handleRotate} disabled={device.status !== 'online'} title="Rotate Screen">
            <RotateCw size={13} />
          </button>
        )}
      </div>

      <form className="text-inject-bar" onSubmit={handleSendText}>
        <input
          className="input"
          placeholder="Type text directly onto device..."
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          disabled={device.status !== 'online'}
        />
        <button className="btn btn-sm btn-primary" type="submit" disabled={device.status !== 'online' || !textInput}>
          <Send size={12} />
        </button>
        <button
          className="btn btn-sm"
          type="button"
          title="Send Enter"
          disabled={device.status !== 'online'}
          onClick={() => sendKey('KEYCODE_ENTER')}
        >
          <CornerDownLeft size={12} />
        </button>
        <button
          className="btn btn-sm"
          type="button"
          title="Send Backspace"
          disabled={device.status !== 'online'}
          onClick={() => sendKey('KEYCODE_DEL')}
        >
          <Delete size={12} />
        </button>
      </form>

      <form className="text-inject-bar" onSubmit={handleOpenUrl}>
        <input
          className="input"
          placeholder="Open URL or Deep Link (https://... or myapp://...)"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          disabled={device.status !== 'online'}
        />
        <button className="btn btn-sm" type="submit" disabled={device.status !== 'online' || !urlInput.trim()}>
          <Link2 size={12} />
          Open
        </button>
      </form>
    </section>
  );
}

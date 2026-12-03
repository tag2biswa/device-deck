import {
  ArrowLeft,
  Camera,
  CornerDownLeft,
  Cpu,
  Delete,
  Home,
  Play,
  Power,
  RefreshCw,
  Send,
  ShieldAlert,
  Smartphone,
  Square,
  Volume1,
  Volume2
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AndroidInputPayload,
  EnvironmentCapabilities,
  ManagedDevice,
  ScreenCaptureResult,
  VideoFramePacket
} from '../../../shared/types/device';
import { StatusPill } from '../../components/StatusPill';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';

interface Props {
  devices: ManagedDevice[];
  androidDevice: ManagedDevice | null;
  iosDevice: ManagedDevice | null;
  capabilities: EnvironmentCapabilities | null;
  onSelectAndroid: (id: string) => void;
  onSelectIos: (id: string) => void;
  onRefresh: () => void;
}

interface TouchRipple {
  id: number;
  xPct: number;
  yPct: number;
}

function extractAvcCodecString(spsPayload: Uint8Array): string {
  for (let i = 0; i <= spsPayload.length - 8; i++) {
    const is3Byte = spsPayload[i] === 0 && spsPayload[i + 1] === 0 && spsPayload[i + 2] === 1;
    const is4Byte = i <= spsPayload.length - 9 && spsPayload[i] === 0 && spsPayload[i + 1] === 0 && spsPayload[i + 2] === 0 && spsPayload[i + 3] === 1;
    const nalStart = is4Byte ? i + 4 : is3Byte ? i + 3 : -1;
    if (nalStart !== -1 && (spsPayload[nalStart] & 0x1f) === 7 && nalStart + 3 < spsPayload.length) {
      const p = spsPayload[nalStart + 1].toString(16).padStart(2, '0');
      const c = spsPayload[nalStart + 2].toString(16).padStart(2, '0');
      const l = spsPayload[nalStart + 3].toString(16).padStart(2, '0');
      return `avc1.${p}${c}${l}`;
    }
  }
  return 'avc1.640028';
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function parseDeviceResolution(resStr?: string): { width: number; height: number } {
  const m = resStr?.match(/^(\d+)x(\d+)$/);
  if (m) return { width: Number(m[1]), height: Number(m[2]) };
  return { width: 1080, height: 2400 };
}

export function DeviceWorkspacePage({
  devices,
  androidDevice,
  iosDevice,
  capabilities,
  onSelectAndroid,
  onSelectIos,
  onRefresh
}: Props) {
  const [androidShot, setAndroidShot] = useState<ScreenCaptureResult | null>(null);
  const [androidCaptureBusy, setAndroidCaptureBusy] = useState(false);
  const [androidError, setAndroidError] = useState<string | null>(null);
  const [mirrorActive, setMirrorActive] = useState(false);
  const [mirrorInfo, setMirrorInfo] = useState<string | null>(null);
  const [textInput, setTextInput] = useState('');
  const [ripples, setRipples] = useState<TouchRipple[]>([]);
  const [iosMessage, setIosMessage] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const decoderRef = useRef<VideoDecoder | null>(null);
  const configNalRef = useRef<Uint8Array | null>(null);
  const configuredCodecRef = useRef<string | null>(null);
  const waitingForKeyRef = useRef<boolean>(true);
  const dragStartRef = useRef<{ clientX: number; clientY: number; devX: number; devY: number; time: number } | null>(null);

  const androidDevices = devices.filter((d) => d.platform === 'android');
  const iosDevices = devices.filter((d) => d.platform === 'ios');
  const activeAndroidId = androidDevice?.id ?? null;

  const resetDecoder = () => {
    if (decoderRef.current && decoderRef.current.state !== 'closed') {
      try {
        decoderRef.current.close();
      } catch {
        // ignore close errors
      }
    }
    decoderRef.current = null;
    configNalRef.current = null;
    configuredCodecRef.current = null;
    waitingForKeyRef.current = true;
  };

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();

    const unsubStatus = api.onMirrorStatus((st) => {
      if (st.deviceId !== activeAndroidId) return;
      setMirrorActive(st.active);
      setMirrorInfo(st.message ?? null);
      if (!st.active) {
        resetDecoder();
      }
      if (st.mode === 'error' && st.message) {
        setAndroidError(st.message);
      }
    });

    const unsubFrame = api.onVideoFrame((pkt: VideoFramePacket) => {
      if (pkt.deviceId !== activeAndroidId) return;
      if (typeof VideoDecoder === 'undefined') {
        setAndroidError('WebCodecs VideoDecoder is unavailable in this runtime.');
        return;
      }

      const payload = pkt.data instanceof Uint8Array ? pkt.data : new Uint8Array(pkt.data);

      if (pkt.isConfig) {
        configNalRef.current = payload;
        const codec = extractAvcCodecString(payload);
        if (!decoderRef.current || decoderRef.current.state === 'closed' || configuredCodecRef.current !== codec) {
          resetDecoder();
          configNalRef.current = payload;
          configuredCodecRef.current = codec;
          const decoder = new VideoDecoder({
            output: (frame) => {
              const canvas = canvasRef.current;
              if (canvas) {
                if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
                  canvas.width = frame.displayWidth;
                  canvas.height = frame.displayHeight;
                }
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.drawImage(frame, 0, 0);
                }
              }
              frame.close();
            },
            error: (err) => {
              setAndroidError(`VideoDecoder error: ${err.message}`);
              waitingForKeyRef.current = true;
            }
          });
          decoder.configure({
            codec,
            hardwareAcceleration: 'prefer-hardware',
            optimizeForLatency: true
          });
          decoderRef.current = decoder;
        }
        return;
      }

      const decoder = decoderRef.current;
      if (!decoder || decoder.state !== 'configured') return;

      if (waitingForKeyRef.current && !pkt.isKeyFrame) {
        return;
      }

      let chunkData = payload;
      if (pkt.isKeyFrame && configNalRef.current) {
        chunkData = concatBytes(configNalRef.current, payload);
        waitingForKeyRef.current = false;
      }

      try {
        decoder.decode(
          new EncodedVideoChunk({
            type: pkt.isKeyFrame ? 'key' : 'delta',
            timestamp: pkt.timestampUs,
            data: chunkData
          })
        );
      } catch {
        waitingForKeyRef.current = true;
      }
    });

    return () => {
      unsubStatus();
      unsubFrame();
      resetDecoder();
    };
  }, [activeAndroidId]);

  useEffect(() => {
    return () => {
      resetDecoder();
    };
  }, [activeAndroidId]);

  const handleSelectAndroid = (id: string) => {
    if (mirrorActive && activeAndroidId && hasAutolabBridge()) {
      void getAutolabApi().stopAndroidMirror(activeAndroidId);
    }
    setMirrorActive(false);
    setMirrorInfo(null);
    setAndroidShot(null);
    setAndroidError(null);
    resetDecoder();
    onSelectAndroid(id);
  };

  const handleAndroidScreenshot = async () => {
    if (!androidDevice) return;
    setAndroidCaptureBusy(true);
    setAndroidError(null);
    try {
      const shot = await getAutolabApi().captureScreenshot(androidDevice.id);
      setAndroidShot(shot);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to capture Android screenshot');
    } finally {
      setAndroidCaptureBusy(false);
    }
  };

  const handleToggleAndroidMirror = async () => {
    if (!androidDevice) return;
    if (!capabilities?.scrcpy.available) {
      setAndroidError(
        capabilities?.scrcpy.reason ?? 'scrcpy is not installed. Use Capture Screenshot for real PNG frames.'
      );
      return;
    }
    setAndroidError(null);
    const api = getAutolabApi();
    try {
      if (!mirrorActive) {
        setAndroidShot(null);
        const res = await api.startAndroidMirror(androidDevice.id);
        if (!res.ok) {
          setAndroidError(res.message);
          return;
        }
        setMirrorActive(true);
        setMirrorInfo('Connecting embedded scrcpy H.264 stream...');
      } else {
        await api.stopAndroidMirror(androidDevice.id);
        setMirrorActive(false);
        setMirrorInfo(null);
        resetDecoder();
      }
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to toggle embedded mirror');
    }
  };

  const sendInput = async (payload: AndroidInputPayload) => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    try {
      const res = await getAutolabApi().sendAndroidInput(androidDevice.id, payload);
      if (!res.ok) {
        setAndroidError(res.message);
      }
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to send input');
    }
  };

  const toPhysicalCoords = (el: HTMLElement, clientX: number, clientY: number) => {
    const rect = el.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const yPct = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const phys = parseDeviceResolution(androidDevice?.resolution);
    return {
      devX: Math.round(xPct * phys.width),
      devY: Math.round(yPct * phys.height),
      xPct: xPct * 100,
      yPct: yPct * 100
    };
  };

  const addRipple = (xPct: number, yPct: number) => {
    const id = Date.now() + Math.random();
    setRipples((prev) => [...prev.slice(-4), { id, xPct, yPct }]);
    setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 450);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!androidDevice || androidDevice.connectionState !== 'online') return;
    const coords = toPhysicalCoords(e.currentTarget, e.clientX, e.clientY);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      devX: coords.devX,
      devY: coords.devY,
      time: Date.now()
    };
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;
    const end = toPhysicalCoords(e.currentTarget, e.clientX, e.clientY);
    const dist = Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY);
    const elapsed = Date.now() - start.time;

    addRipple(end.xPct, end.yPct);

    if (dist < 10) {
      if (elapsed > 550) {
        void sendInput({
          type: 'swipe',
          x1: start.devX,
          y1: start.devY,
          x2: start.devX,
          y2: start.devY,
          durationMs: 700
        });
      } else {
        void sendInput({ type: 'tap', x: end.devX, y: end.devY });
      }
    } else {
      void sendInput({
        type: 'swipe',
        x1: start.devX,
        y1: start.devY,
        x2: end.devX,
        y2: end.devY,
        durationMs: Math.max(150, Math.min(800, elapsed))
      });
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-5 py-2.5">
        <div>
          <h1 className="text-sm font-bold text-slate-100">Dual-Device Workspace</h1>
          <p className="text-[11px] text-slate-400">
            Embedded Android Automotive Head Unit live display + Apple iPhone / CarPlay panel
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Scan Fleet
        </button>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2">
        {/* LEFT PANEL: ANDROID HEAD UNIT */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-blue-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-blue-300">
                Android Head Unit
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={androidDevice?.id ?? ''}
                onChange={(e) => handleSelectAndroid(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              >
                <option value="">-- Select Android Device --</option>
                {androidDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.connectionState})
                  </option>
                ))}
              </select>
              <StatusPill state={androidDevice?.connectionState ?? 'offline'} label={androidDevice?.connectionState ?? 'none'} />
            </div>
          </div>

          {/* Device-Specific Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-4 py-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleToggleAndroidMirror()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium disabled:opacity-40 ${
                  mirrorActive
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {mirrorActive ? <Square className="h-3 w-3 text-rose-400" /> : <Play className="h-3 w-3 text-emerald-400" />}
                {mirrorActive ? 'Stop Mirror' : 'Start Mirror'}
              </button>
              <button
                onClick={() => void handleAndroidScreenshot()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online' || androidCaptureBusy}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" />
                {androidCaptureBusy ? 'Capturing...' : 'Screenshot'}
              </button>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              {mirrorInfo ?? (capabilities?.scrcpy.available ? 'scrcpy H.264 Embedded Ready' : 'scrcpy Missing')}
            </span>
          </div>

          {/* Embedded Screen Visualization Area */}
          <div className="flex flex-1 flex-col items-center justify-center bg-slate-950 p-3 min-h-[340px]">
            {!androidDevice ? (
              <div className="max-w-sm rounded-xl border border-dashed border-slate-800 p-6 text-center">
                <Cpu className="mx-auto h-8 w-8 text-slate-600" />
                <div className="mt-2 text-sm font-semibold text-slate-300">No Android Head Unit Connected</div>
                <p className="mt-1 text-xs text-slate-500">
                  Connect an Android device via USB debugging or pair ADB over Wi-Fi in Device Manager.
                </p>
              </div>
            ) : androidDevice.connectionState !== 'online' ? (
              <div className="max-w-sm rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-center">
                <div className="text-sm font-semibold text-amber-200">
                  {androidDevice.name} is {androidDevice.connectionState}
                </div>
                <p className="mt-1 text-xs text-amber-300/80">
                  {androidDevice.connectionState === 'unauthorized'
                    ? 'Accept the "Allow USB debugging?" authorization prompt on the Head Unit.'
                    : 'Verify USB cable or ADB Wi-Fi connectivity.'}
                </p>
              </div>
            ) : mirrorActive ? (
              <div
                onPointerDown={handlePointerDown}
                onPointerUp={handlePointerUp}
                className="relative cursor-crosshair select-none overflow-hidden rounded-2xl border-2 border-slate-700 bg-black shadow-2xl"
              >
                <canvas ref={canvasRef} className="block max-h-[430px] max-w-full object-contain" />
                {ripples.map((r) => (
                  <span
                    key={r.id}
                    className="pointer-events-none absolute -ml-3 -mt-3 h-6 w-6 animate-ping rounded-full border-2 border-sky-400 bg-sky-400/25"
                    style={{ left: `${r.xPct}%`, top: `${r.yPct}%` }}
                  />
                ))}
              </div>
            ) : androidShot ? (
              <div className="flex flex-col items-center gap-2">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerUp={handlePointerUp}
                  className="relative cursor-crosshair select-none overflow-hidden rounded-2xl border-2 border-slate-700 bg-black shadow-2xl"
                >
                  <img
                    src={androidShot.dataUrl}
                    alt={androidDevice.name}
                    className="pointer-events-none block max-h-[420px] max-w-full object-contain"
                  />
                  {ripples.map((r) => (
                    <span
                      key={r.id}
                      className="pointer-events-none absolute -ml-3 -mt-3 h-6 w-6 animate-ping rounded-full border-2 border-sky-400 bg-sky-400/25"
                      style={{ left: `${r.xPct}%`, top: `${r.yPct}%` }}
                    />
                  ))}
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  ADB Screenshot · {androidShot.byteLength.toLocaleString()} bytes · {androidShot.capturedAt.slice(11, 19)}
                </span>
              </div>
            ) : (
              <div className="max-w-sm rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
                <Play className="mx-auto h-8 w-8 text-emerald-400" />
                <div className="mt-2 text-sm font-semibold text-slate-200">{androidDevice.name} Ready</div>
                <p className="mt-1 text-xs text-slate-400">
                  Click <strong>Start Mirror</strong> to stream live H.264 video directly inside this panel with mouse &amp; touch control.
                </p>
              </div>
            )}

            {androidError && (
              <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {androidError}
              </div>
            )}
          </div>

          {/* Embedded Hardware & Text Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/80 px-3 py-2">
            <div className="flex items-center gap-1">
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_BACK' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Back"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_HOME' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Home"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Home className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_APP_SWITCH' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Recents"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Square className="h-3 w-3" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_VOLUME_DOWN' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Vol -"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Volume1 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_VOLUME_UP' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Vol +"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_POWER' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                title="Power"
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Power className="h-3.5 w-3.5" />
              </button>
            </div>

            <form
              className="flex flex-1 items-center gap-1.5 min-w-[180px]"
              onSubmit={(e) => {
                e.preventDefault();
                if (!textInput) return;
                void sendInput({ type: 'text', text: textInput });
                setTextInput('');
              }}
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type text to HU..."
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100 outline-none focus:border-blue-500 disabled:opacity-40"
              />
              <button
                type="submit"
                disabled={!androidDevice || androidDevice.connectionState !== 'online' || !textInput}
                className="rounded bg-blue-600 p-1.5 text-white hover:bg-blue-500 disabled:opacity-40"
                title="Send text"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_ENTER' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Enter"
              >
                <CornerDownLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void sendInput({ type: 'key', key: 'KEYCODE_DEL' })}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                title="Backspace"
              >
                <Delete className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {/* Device Info Footer */}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/90 px-4 py-2.5 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-slate-500">Serial</div>
              <div className="truncate font-mono text-slate-200">{androidDevice?.serial ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">OS / SDK</div>
              <div className="truncate font-mono text-slate-200">
                {androidDevice?.osVersion ?? '—'} {androidDevice?.sdkVersion ? `(API ${androidDevice.sdkVersion})` : ''}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Resolution</div>
              <div className="truncate font-mono text-slate-200">{androidDevice?.resolution ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Transport</div>
              <div className="truncate font-mono uppercase text-slate-200">{androidDevice?.connectionType ?? '—'}</div>
            </div>
          </div>
        </section>

        {/* RIGHT PANEL: IPHONE / CARPLAY */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-emerald-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                iPhone / CarPlay
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={iosDevice?.id ?? ''}
                onChange={(e) => onSelectIos(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              >
                <option value="">-- Select iPhone --</option>
                {iosDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.connectionState})
                  </option>
                ))}
              </select>
              <StatusPill state={iosDevice?.connectionState ?? 'offline'} label={iosDevice?.connectionState ?? 'none'} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-4 py-2">
            <div className="flex items-center gap-2">
              <button
                disabled
                title="Live iOS framebuffer mirroring is not supported over plain USB"
                className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-500"
              >
                <Play className="h-3 w-3" />
                Start Mirror (Unsupported)
              </button>
              <button
                onClick={() =>
                  setIosMessage(
                    iosDevice?.capabilities.screenCapture.reason ??
                      'iPhone screenshot requires libimobiledevice (`idevicescreenshot`) and a mounted Developer Disk Image.'
                  )
                }
                disabled={!iosDevice}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" />
                Screenshot
              </button>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              libimobiledevice: {capabilities?.ios.ideviceIdAvailable ? 'Detected' : 'Missing'}
            </span>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center bg-slate-950 p-4 min-h-[340px]">
            <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center gap-2 text-amber-300">
                <ShieldAlert className="h-5 w-5 shrink-0" />
                <span className="text-sm font-semibold">
                  {iosDevice ? `${iosDevice.name} — iOS Capability Status` : 'No iPhone Connected'}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                {capabilities?.ios.limitationsSummary ??
                  'Apple iOS restricts headless framebuffer mirroring, USB remote touch injection, and CarPlay UI automation.'}
              </p>
              {capabilities && capabilities.ios.missingTools.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Missing Host Prerequisites
                  </div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-amber-200">
                    {capabilities.ios.missingTools.map((tool) => (
                      <li key={tool}>• {tool}</li>
                    ))}
                  </ul>
                </div>
              )}
              {iosMessage && <div className="mt-3 text-xs text-amber-300">{iosMessage}</div>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/90 px-4 py-2.5 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-slate-500">UDID</div>
              <div className="truncate font-mono text-slate-200">{iosDevice?.serial ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">iOS Version</div>
              <div className="truncate font-mono text-slate-200">{iosDevice?.osVersion ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Trust / Pair</div>
              <div className="truncate font-mono text-slate-200">
                {iosDevice ? (iosDevice.paired ? 'Trusted' : 'Unpaired') : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Transport</div>
              <div className="truncate font-mono uppercase text-slate-200">{iosDevice?.connectionType ?? '—'}</div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

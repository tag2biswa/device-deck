import path from 'node:path';
import type {
  AndroidAppItem,
  ConnectionState,
  ConnectionType,
  DiagnosticLogEntry,
  DiagnosticLogLevel,
  FileEntryItem
} from '../../../shared/types/device';
import type { LogBufferType } from '../../../shared/types/diagnostics';

export interface ParsedAdbDeviceLine {
  serial: string;
  rawState: string;
  connectionState: ConnectionState;
  connectionType: ConnectionType;
  model?: string;
  product?: string;
  device?: string;
}

export function mapAdbState(rawState: string): ConnectionState {
  switch (rawState) {
    case 'device':
      return 'online';
    case 'unauthorized':
      return 'unauthorized';
    case 'offline':
      return 'offline';
    default:
      return 'error';
  }
}

export function classifyAdbConnection(serial: string): ConnectionType {
  if (serial.startsWith('emulator-')) return 'emulator';
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(serial) || serial.includes('._adb-tls-connect.')) {
    return 'wifi';
  }
  return 'usb';
}

export function parseAdbDevicesOutput(raw: string): ParsedAdbDeviceLine[] {
  const results: ParsedAdbDeviceLine[] = [];

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices') || trimmed.startsWith('*')) {
      continue;
    }
    const tokens = trimmed.split(/\s+/);
    if (tokens.length < 2) continue;

    const [serial, rawState, ...metaTokens] = tokens;
    const meta: Record<string, string> = {};
    for (const token of metaTokens) {
      const idx = token.indexOf(':');
      if (idx > 0) {
        meta[token.slice(0, idx)] = token.slice(idx + 1);
      }
    }

    results.push({
      serial,
      rawState,
      connectionState: mapAdbState(rawState),
      connectionType: classifyAdbConnection(serial),
      model: meta.model ? meta.model.replace(/_/g, ' ') : undefined,
      product: meta.product,
      device: meta.device
    });
  }

  return results;
}

export function parseAdbVersionOutput(raw: string): string | null {
  const versionMatch = raw.match(/^Version\s+([^\r\n]+)/m) ?? raw.match(/version\s+([^\r\n]+)/i);
  return versionMatch ? versionMatch[1].trim() : null;
}

export function parseWmSizeOutput(raw: string): string | undefined {
  const match = raw.match(/Physical size:\s*(\d+x\d+)/) ?? raw.match(/Override size:\s*(\d+x\d+)/);
  return match ? match[1] : undefined;
}

export function sanitizeAndroidPath(remotePath: string): string {
  if (!remotePath || typeof remotePath !== 'string') return '/';
  const normalized = path.posix.normalize(remotePath.trim());
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

export function parseAndroidLsOutput(raw: string, basePath: string): FileEntryItem[] {
  const entries: FileEntryItem[] = [];
  const cleanBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('total ')) continue;

    const match = trimmed.match(
      /^([dlcbps-][rwxstST-]{9})\s+\d+\s+\S+\s+\S+\s+(\d+)?\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(.+)$/
    );
    if (!match) continue;

    const [, perms, sizeStr, modifiedAt, rawName] = match;
    if (rawName === '.' || rawName === '..') continue;

    const typeChar = perms[0];
    let name = rawName;
    let symlinkTarget: string | null = null;
    if (typeChar === 'l' && rawName.includes(' -> ')) {
      const idx = rawName.indexOf(' -> ');
      name = rawName.slice(0, idx);
      symlinkTarget = rawName.slice(idx + 4);
    }

    const fullPath = cleanBase === '' ? `/${name}` : `${cleanBase}/${name}`;

    entries.push({
      name,
      path: fullPath,
      isDirectory: typeChar === 'd' || typeChar === 'l',
      isSymlink: typeChar === 'l',
      symlinkTarget,
      sizeBytes: sizeStr ? Number(sizeStr) : 0,
      modifiedAt,
      permissions: perms
    });
  }

  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return entries;
}

export function parsePackagesListOutput(raw: string, systemPackageSet: Set<string>): AndroidAppItem[] {
  const apps: AndroidAppItem[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('package:')) continue;
    const body = trimmed.slice('package:'.length);
    const eqIdx = body.lastIndexOf('=');
    const apkPath = eqIdx > 0 ? body.slice(0, eqIdx) : null;
    const packageName = eqIdx > 0 ? body.slice(eqIdx + 1) : body;
    if (!packageName) continue;

    apps.push({
      packageName,
      apkPath,
      isSystem: systemPackageSet.has(packageName) || (apkPath ? apkPath.startsWith('/system') || apkPath.startsWith('/vendor') || apkPath.startsWith('/product') : false)
    });
  }
  apps.sort((a, b) => a.packageName.localeCompare(b.packageName));
  return apps;
}

export function parsePackageVersionDumpsys(raw: string): { versionName?: string; versionCode?: string } {
  const codeMatch = raw.match(/versionCode=(\d+)/);
  const nameMatch = raw.match(/versionName=([^\s\r\n]+)/);
  return {
    versionCode: codeMatch ? codeMatch[1] : undefined,
    versionName: nameMatch ? nameMatch[1] : undefined
  };
}

let logSeq = 0;

export function inferPackageFromLog(tag: string, message: string): string | undefined {
  const procMatch =
    message.match(/Process:\s*([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/) ??
    message.match(/ANR in\s+([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/) ??
    message.match(/Start proc\s+\d+:([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)\//) ??
    message.match(/Force stopping\s+([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)/);
  if (procMatch) return procMatch[1];
  if (/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+){1,}$/.test(tag)) return tag;
  return undefined;
}

export function parseLogcatThreadtimeLine(
  line: string,
  deviceId: string,
  buffer: LogBufferType = 'main'
): DiagnosticLogEntry {
  const threadMatch = line.match(
    /^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+(\d+)\s+(\d+)\s+([VDIWEFA])\s+([^:]*?)\s*:\s?(.*)$/
  );
  if (threadMatch) {
    const rawLevel = threadMatch[4] === 'A' ? 'F' : threadMatch[4];
    const level = (['V', 'D', 'I', 'W', 'E', 'F'].includes(rawLevel) ? rawLevel : 'I') as DiagnosticLogLevel;
    const tag = threadMatch[5].trim() || 'logcat';
    const message = threadMatch[6];
    return {
      id: `lc-${Date.now()}-${++logSeq}`,
      timestamp: threadMatch[1],
      deviceId,
      deviceSource: 'android',
      pid: threadMatch[2],
      tid: threadMatch[3],
      level,
      tag,
      buffer,
      packageName: inferPackageFromLog(tag, message),
      message,
      raw: line
    };
  }
  return {
    id: `lc-${Date.now()}-${++logSeq}`,
    timestamp: new Date().toISOString().slice(11, 23),
    deviceId,
    deviceSource: 'android',
    level: 'I',
    tag: 'logcat',
    buffer,
    message: line,
    raw: line
  };
}

export function parseMeminfoMb(raw: string): { totalMb: number | null; availableMb: number | null } {
  const totalMatch = raw.match(/MemTotal:\s+(\d+)\s+kB/i);
  const availMatch = raw.match(/MemAvailable:\s+(\d+)\s+kB/i) ?? raw.match(/MemFree:\s+(\d+)\s+kB/i);
  return {
    totalMb: totalMatch ? Math.round(Number(totalMatch[1]) / 1024) : null,
    availableMb: availMatch ? Math.round(Number(availMatch[1]) / 1024) : null
  };
}

export function parseBatteryDumpsys(raw: string): { level: number | null; chargingState: string | null } {
  const lvlMatch = raw.match(/level:\s*(\d+)/);
  const level = lvlMatch ? Number(lvlMatch[1]) : null;
  let chargingState: string | null = null;
  if (/AC powered:\s*true/i.test(raw)) chargingState = 'AC Charging';
  else if (/USB powered:\s*true/i.test(raw)) chargingState = 'USB Charging';
  else if (/Wireless powered:\s*true/i.test(raw)) chargingState = 'Wireless Charging';
  else if (/status:\s*\d+/i.test(raw)) chargingState = 'Discharging / Not Charging';
  return { level, chargingState };
}

export function parseForegroundActivity(raw: string): string | null {
  const m =
    raw.match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)[:=][^\r\n]*?\s([a-zA-Z0-9._-]+\/[^\s}]+)/);
  return m ? m[1] : null;
}

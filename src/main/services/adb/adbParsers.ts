import type { ConnectionState, ConnectionType } from '../../../shared/types/device';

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

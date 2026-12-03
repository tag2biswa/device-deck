import { EventEmitter } from 'node:events';
import type { DiagnosticLogEntry, DiagnosticLogLevel } from '../../../shared/types/device';
import type { LogCollectionService } from '../../../shared/types/services';

export class StructuredLogger extends EventEmitter implements LogCollectionService {
  private readonly maxEntries: number;
  private entries: DiagnosticLogEntry[] = [];

  constructor(maxEntries = 1000) {
    super();
    this.maxEntries = maxEntries;
  }

  appendSystemLog(
    level: DiagnosticLogLevel,
    tag: string,
    message: string,
    deviceId = 'system'
  ): DiagnosticLogEntry {
    const deviceSource: DiagnosticLogEntry['deviceSource'] = deviceId.startsWith('android:')
      ? 'android'
      : deviceId.startsWith('ios:')
        ? 'ios'
        : 'system';

    const entry: DiagnosticLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      deviceId,
      deviceSource,
      level,
      tag,
      message
    };

    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.shift();
    }

    this.emit('log', entry);
    return entry;
  }

  getRecentLogs(limit = 250): DiagnosticLogEntry[] {
    return this.entries.slice(-Math.max(1, limit));
  }

  clearLogs(): void {
    this.entries = [];
  }
}

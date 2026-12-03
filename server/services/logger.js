import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';

export class LoggerService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.maxRing = options.maxRing || 1000;
    this.ring = [];
    this.logFile = options.logFile || null;
    if (this.logFile) {
      fs.mkdirSync(path.dirname(this.logFile), { recursive: true });
    }
  }

  log(level, component, message, meta = {}) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      level: String(level || 'info').toLowerCase(),
      component,
      message,
      meta
    };
    this.ring.push(entry);
    if (this.ring.length > this.maxRing) {
      this.ring.shift();
    }
    if (this.logFile) {
      try {
        fs.appendFileSync(this.logFile, JSON.stringify(entry) + '\n');
      } catch {
        // ignore disk log errors
      }
    }
    this.emit('entry', entry);
    return entry;
  }

  info(component, message, meta) {
    return this.log('info', component, message, meta);
  }

  warn(component, message, meta) {
    return this.log('warn', component, message, meta);
  }

  error(component, message, meta) {
    return this.log('error', component, message, meta);
  }

  debug(component, message, meta) {
    return this.log('debug', component, message, meta);
  }

  getRecent(limit = 200) {
    return this.ring.slice(-Math.max(1, limit));
  }
}

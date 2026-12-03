import { execFile } from 'node:child_process';

export interface ExecResult {
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  timeoutMs?: number;
  maxBuffer?: number;
}

export function runBinary(bin: string, args: string[], options: ExecOptions = {}): Promise<ExecResult> {
  const { timeoutMs = 10000, maxBuffer = 8 * 1024 * 1024 } = options;

  return new Promise((resolve, reject) => {
    if (!bin) {
      reject(new Error('Executable path is empty'));
      return;
    }

    execFile(
      bin,
      args,
      { timeout: timeoutMs, maxBuffer, encoding: 'utf8', env: process.env },
      (error, stdout, stderr) => {
        if (error) {
          const detail = stderr.trim() || stdout.trim() || error.message;
          reject(new Error(detail));
          return;
        }
        resolve({ stdout, stderr });
      }
    );
  });
}

export function runBinaryBuffer(bin: string, args: string[], timeoutMs = 10000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (!bin) {
      reject(new Error('Executable path is empty'));
      return;
    }

    execFile(
      bin,
      args,
      { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, encoding: 'buffer', env: process.env },
      (error, stdout, stderr) => {
        if (error) {
          const detail = stderr.toString('utf8').trim() || error.message;
          reject(new Error(detail));
          return;
        }
        resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
      }
    );
  });
}

export interface ParsedScrcpyPacket {
  codec: string;
  width: number;
  height: number;
  isConfig: boolean;
  isKeyFrame: boolean;
  timestampUs: number;
  data: Uint8Array;
}

function inspectH264Nal(payload: Buffer): { isConfig: boolean; isKeyFrame: boolean } {
  let isConfig = false;
  let isKeyFrame = false;

  for (let i = 0; i <= payload.length - 5; i++) {
    if (payload[i] === 0 && payload[i + 1] === 0) {
      let headerByteIndex = -1;
      if (payload[i + 2] === 1) {
        headerByteIndex = i + 3;
      } else if (payload[i + 2] === 0 && payload[i + 3] === 1) {
        headerByteIndex = i + 4;
      }
      if (headerByteIndex !== -1 && headerByteIndex < payload.length) {
        const nalType = payload[headerByteIndex] & 0x1f;
        if (nalType === 7 || nalType === 8) isConfig = true;
        if (nalType === 5) isKeyFrame = true;
      }
    }
  }

  return { isConfig, isKeyFrame };
}

export class ScrcpyStreamParser {
  private buffer: Buffer = Buffer.alloc(0);
  private headerParsed = false;
  public deviceName = '';
  public codec = 'h264';
  public width = 0;
  public height = 0;
  private frameCounter = 0;

  push(chunk: Buffer): ParsedScrcpyPacket[] {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);
    const packets: ParsedScrcpyPacket[] = [];

    if (!this.headerParsed) {
      // Minimum header is 77 bytes; scrcpy 5.x uses 81 bytes when an extra 4-byte field precedes width
      if (this.buffer.length < 81) {
        return packets;
      }
      this.deviceName = this.buffer.subarray(1, 65).toString('utf8').replace(/\0.*$/, '').trim();
      this.codec = this.buffer.subarray(65, 69).toString('ascii').replace(/\0/g, '').trim() || 'h264';

      const wCandidate = this.buffer.readUInt32BE(69);
      let headerSize = 77;
      if (wCandidate === 0x80000000 || wCandidate > 16384 || wCandidate === 0) {
        this.width = this.buffer.readUInt32BE(73);
        this.height = this.buffer.readUInt32BE(77);
        headerSize = 81;
      } else {
        this.width = wCandidate;
        this.height = this.buffer.readUInt32BE(73);
      }

      this.buffer = this.buffer.subarray(headerSize);
      this.headerParsed = true;
    }

    while (this.buffer.length >= 12) {
      const ptsAndFlags = this.buffer.readBigUInt64BE(0);
      const packetSize = this.buffer.readUInt32BE(8);

      if (packetSize > 16 * 1024 * 1024) {
        throw new Error(`Invalid scrcpy packet size: ${packetSize}`);
      }
      if (this.buffer.length < 12 + packetSize) {
        break;
      }

      const payload = Buffer.from(this.buffer.subarray(12, 12 + packetSize));
      this.buffer = this.buffer.subarray(12 + packetSize);

      const { isConfig, isKeyFrame } = inspectH264Nal(payload);
      const rawPts = Number(ptsAndFlags & 0x000fffffffffffffn);
      const timestampUs = Number.isFinite(rawPts) && rawPts > 0 ? rawPts : this.frameCounter++ * 33333;

      packets.push({
        codec: this.codec,
        width: this.width,
        height: this.height,
        isConfig,
        isKeyFrame,
        timestampUs,
        data: new Uint8Array(payload)
      });
    }

    return packets;
  }
}

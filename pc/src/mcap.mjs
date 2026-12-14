// MCAP の最小の読み書き（依存なし）。読むのは Schema・Channel・Message・非圧縮 Chunk・Attachment だけ。
// 圧縮チャンク（zstd・lz4）は数だけ数えて中身は読まない（概要に「未対応」と出す）。
const MAGIC = Buffer.from([0x89, 0x4d, 0x43, 0x41, 0x50, 0x30, 0x0d, 0x0a]);
const OP = { HEADER: 1, FOOTER: 2, SCHEMA: 3, CHANNEL: 4, MESSAGE: 5, CHUNK: 6, ATTACHMENT: 9, DATA_END: 15 };

class R {
  constructor(buf, pos = 0, end = buf.length) { this.b = buf; this.p = pos; this.end = end; }
  u8() { return this.b.readUInt8(this.p++); }
  u16() { const v = this.b.readUInt16LE(this.p); this.p += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.p); this.p += 4; return v; }
  u64() { const v = this.b.readBigUInt64LE(this.p); this.p += 8; return v; }
  str() { const n = this.u32(); const s = this.b.toString('utf8', this.p, this.p + n); this.p += n; return s; }
  bytes32() { const n = this.u32(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  bytes64() { const n = Number(this.u64()); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  map() { const n = this.u32(); const stop = this.p + n; const m = {}; while (this.p < stop) { const k = this.str(); m[k] = this.str(); } return m; }
}

export function isMcap(buf) { return buf.length >= 8 && buf.subarray(0, 8).equals(MAGIC); }

// onMessage(msg) は全メッセージごとに呼ぶ。返り値は表（schemas, channels, attachments, 数）。
export function readMcap(buf, { onMessage } = {}) {
  if (!isMcap(buf)) throw new Error('MCAP の先頭の印がありません');
  const out = { schemas: {}, channels: {}, attachments: [], compressedChunks: 0, compressions: new Set(), messages: 0 };
  const walk = (r) => {
    while (r.p + 9 <= r.end) {
      const op = r.u8();
      const len = Number(r.u64());
      const start = r.p, stop = r.p + len;
      if (stop > r.end) break;                       // 途中で切れた録画は読める所まで
      const c = new R(r.b, start, stop);
      if (op === OP.SCHEMA) {
        const id = c.u16(); out.schemas[id] = { id, name: c.str(), encoding: c.str(), data: c.bytes32() };
      } else if (op === OP.CHANNEL) {
        const id = c.u16(); out.channels[id] = { id, schemaId: c.u16(), topic: c.str(), messageEncoding: c.str(), metadata: c.map() };
      } else if (op === OP.MESSAGE) {
        const channelId = c.u16(), sequence = c.u32(), logTime = c.u64(), publishTime = c.u64();
        out.messages++;
        onMessage?.({ channelId, sequence, logTime, publishTime, data: r.b.subarray(c.p, stop) });
      } else if (op === OP.CHUNK) {
        c.u64(); c.u64(); c.u64(); c.u32();
        const compression = c.str();
        const recs = c.bytes64();
        if (compression === '') walk(new R(recs));
        else { out.compressedChunks++; out.compressions.add(compression); }
      } else if (op === OP.ATTACHMENT) {
        const logTime = c.u64(); c.u64();
        const name = c.str(), mediaType = c.str(), data = c.bytes64();
        out.attachments.push({ logTime, name, mediaType, data });
      } else if (op === OP.FOOTER) {
        return;
      }
      r.p = stop;
    }
  };
  walk(new R(buf, 8, buf.length));
  out.compressions = [...out.compressions];
  return out;
}

// 試験とモック用の小さな書き手（非圧縮・チャンクなし・索引なし）。
export function writeMcap({ schemas = [], channels = [], messages = [], attachments = [] }) {
  const parts = [MAGIC];
  const rec = (op, body) => { const h = Buffer.alloc(9); h.writeUInt8(op, 0); h.writeBigUInt64LE(BigInt(body.length), 1); parts.push(h, body); };
  const str = s => { const b = Buffer.from(s, 'utf8'); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
  const u16 = v => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
  const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
  const u64 = v => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
  rec(OP.HEADER, Buffer.concat([str(''), str('dodai-pc')]));
  for (const s of schemas) { const d = Buffer.from(s.data || ''); rec(OP.SCHEMA, Buffer.concat([u16(s.id), str(s.name), str(s.encoding || 'jsonschema'), u32(d.length), d])); }
  for (const ch of channels) rec(OP.CHANNEL, Buffer.concat([u16(ch.id), u16(ch.schemaId || 0), str(ch.topic), str(ch.messageEncoding || 'json'), u32(0)]));
  for (const m of messages) {
    const d = Buffer.isBuffer(m.data) ? m.data : Buffer.from(typeof m.data === 'string' ? m.data : JSON.stringify(m.data));
    rec(OP.MESSAGE, Buffer.concat([u16(m.channelId), u32(m.sequence || 0), u64(m.logTime), u64(m.publishTime ?? m.logTime), d]));
  }
  for (const a of attachments) rec(OP.ATTACHMENT, Buffer.concat([u64(a.logTime || 0), u64(a.logTime || 0), str(a.name), str(a.mediaType || ''), u64(a.data.length), a.data, u32(0)]));
  rec(OP.DATA_END, u32(0));
  rec(OP.FOOTER, Buffer.concat([u64(0), u64(0), u32(0)]));
  parts.push(MAGIC);
  return Buffer.concat(parts);
}

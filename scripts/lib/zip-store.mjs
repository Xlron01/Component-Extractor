// Component Extractor — deterministic store-only ZIP writer (zero dependencies).
// Used by the Firefox build so the packaged artifact is reproducible from the
// same inputs and commit: fixed entry timestamps, fixed ordering, no deflate.
import { createHash } from 'node:crypto';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const FIXED_DOS_TIME = 0x0000; // 00:00:00
const FIXED_DOS_DATE = 0x5821; // 2026-01-01

function localHeader(name, crc, size) {
  const nameBuf = Buffer.from(name, 'utf8');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);           // local file header signature
  header.writeUInt16LE(20, 4);                    // version needed
  header.writeUInt16LE(0x0800, 6);                // flags: UTF-8 names
  header.writeUInt16LE(0, 8);                     // method: store
  header.writeUInt16LE(FIXED_DOS_TIME, 10);
  header.writeUInt16LE(FIXED_DOS_DATE, 12);
  header.writeUInt32LE(crc, 14);
  header.writeUInt32LE(size, 18);
  header.writeUInt32LE(size, 22);
  header.writeUInt16LE(nameBuf.length, 26);
  header.writeUInt16LE(0, 28);                    // extra length
  return Buffer.concat([header, nameBuf]);
}

function centralHeader(name, crc, size, offset) {
  const nameBuf = Buffer.from(name, 'utf8');
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);                    // version made by
  header.writeUInt16LE(20, 6);                    // version needed
  header.writeUInt16LE(0x0800, 8);
  header.writeUInt16LE(0, 10);
  header.writeUInt16LE(FIXED_DOS_TIME, 12);
  header.writeUInt16LE(FIXED_DOS_DATE, 14);
  header.writeUInt32LE(crc, 16);
  header.writeUInt32LE(size, 20);
  header.writeUInt32LE(size, 24);
  header.writeUInt16LE(nameBuf.length, 28);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, nameBuf]);
}

// entries: [{ path, data(Buffer) }] sorted by the caller for determinism.
export function zipStore(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const entry of entries) {
    const crc = crc32(entry.data);
    const size = entry.data.length;
    locals.push(localHeader(entry.path, crc, size), entry.data);
    centrals.push(centralHeader(entry.path, crc, size, offset));
    offset += 30 + Buffer.from(entry.path, 'utf8').length + size;
  }
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([Buffer.concat(locals), centralBuf, end]);
}

export function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}
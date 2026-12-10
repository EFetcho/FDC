import { deflateSync } from "zlib";
import { mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const FONT = {
  F: ["11110", "10000", "11100", "10000", "10000", "10000", "10000"],
  D: ["11100", "10010", "10010", "10010", "10010", "10010", "11100"],
  C: ["01110", "10000", "10000", "10000", "10000", "10000", "01110"],
};

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let bit = 0; bit < 8; bit += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function paint(x, y, size) {
  const navy = [14, 42, 94, 255];
  const gold = [200, 146, 42, 255];
  const white = [255, 255, 255, 255];
  const margin = size * 0.08;
  if (x < margin || y < margin || x >= size - margin || y >= size - margin) return navy;
  const scale = Math.max(1, Math.round(size / 28));
  const text = "FDC";
  const glyphW = 5 * scale;
  const gap = scale;
  const width = text.length * glyphW + (text.length - 1) * gap;
  const height = 7 * scale;
  const left = Math.round((size - width) / 2);
  const top = Math.round((size - height) / 2) - scale;
  const barY = top + height + scale * 2;
  if (y >= barY && y < barY + scale && x >= left && x < left + width) return gold;
  const col = x - left;
  if (col < 0 || col >= width || y < top || y >= top + height) return navy;
  let cursor = 0;
  for (const letter of text) {
    if (col >= cursor && col < cursor + glyphW) {
      const gx = Math.floor((col - cursor) / scale);
      const gy = Math.floor((y - top) / scale);
      return FONT[letter][gy][gx] === "1" ? white : navy;
    }
    cursor += glyphW + gap;
  }
  return navy;
}

function png(size) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * stride] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = paint(x, y, size);
      const offset = y * stride + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const dir = join(dirname(fileURLToPath(import.meta.url)), "../public/icons");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "icon-192.png"), png(192));
writeFileSync(join(dir, "icon-512.png"), png(512));
writeFileSync(join(dir, "apple-touch-icon.png"), png(180));

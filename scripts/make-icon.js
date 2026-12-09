/* 生成应用图标 build/icon.ico（多尺寸）
   用法：node scripts/make-icon.js
   依赖：无（手写 ICO 容器 + 内嵌 PNG） */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

/* ---------- 最小 PNG 编码器（真彩色 RGBA，无滤波） ---------- */

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePNG(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

/* ---------- 画图标：深色圆角方块 + 红绿 K 线 ---------- */

function drawIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const px = (x, y, r, g, b, a) => {
    const i = (y * size + x) * 4;
    // 简单 alpha 混合（over）
    const sa = a / 255;
    const da = buf[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    if (oa === 0) return;
    buf[i] = Math.round((r * sa + buf[i] * da * (1 - sa)) / oa);
    buf[i + 1] = Math.round((g * sa + buf[i + 1] * da * (1 - sa)) / oa);
    buf[i + 2] = Math.round((b * sa + buf[i + 2] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
  };

  const u = size / 32; // 以 32px 为设计基准
  const radius = 7 * u;

  // 背景圆角方块
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(radius - x, x - (size - 1 - radius), 0);
      const dy = Math.max(radius - y, y - (size - 1 - radius), 0);
      const d = Math.hypot(dx, dy);
      if (d <= radius) {
        const a = Math.min(1, (radius - d + 0.5)) * 255;
        px(x, y, 23, 24, 29, Math.round(a));
      }
    }
  }

  // K 线：4 根蜡烛（红涨绿跌）
  const candles = [
    { x: 8,  top: 11, bot: 21, up: true },
    { x: 13, top: 7,  bot: 17, up: false },
    { x: 18, top: 13, bot: 24, up: true },
    { x: 23, top: 9,  bot: 19, up: false }
  ];
  const UP = [255, 87, 87];
  const DOWN = [46, 204, 113];

  for (const c of candles) {
    const color = c.up ? UP : DOWN;
    const cx = Math.round(c.x * u);
    const bodyW = Math.max(1, Math.round(2.6 * u));
    const x0 = Math.round(cx - bodyW / 2);
    const x1 = x0 + bodyW - 1;
    const yTop = Math.round(c.top * u);
    const yBot = Math.round(c.bot * u);
    const wickX = Math.round(cx);

    // 影线
    for (let y = yTop - Math.round(1.2 * u); y <= yBot + Math.round(1.2 * u); y++) {
      if (y < 0 || y >= size) continue;
      px(wickX, y, color[0], color[1], color[2], 255);
    }
    // 实体
    for (let y = yTop; y <= yBot; y++) {
      if (y < 0 || y >= size) continue;
      for (let x = x0; x <= x1; x++) {
        if (x < 0 || x >= size) continue;
        px(x, y, color[0], color[1], color[2], 255);
      }
    }
  }

  return buf;
}

/* ---------- ICO 容器封装 ---------- */

function buildICO(pngs) {
  const count = pngs.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;
  for (const p of pngs) {
    const e = Buffer.alloc(16);
    e[0] = p.size >= 256 ? 0 : p.size; // width
    e[1] = p.size >= 256 ? 0 : p.size; // height
    e[2] = 0;  // colors
    e[3] = 0;  // reserved
    e.writeUInt16LE(1, 4);  // planes
    e.writeUInt16LE(32, 6); // bpp
    e.writeUInt32LE(p.data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += p.data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

/* ---------- 主流程 ---------- */

const outDir = path.join(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = sizes.map((size) => {
  const rgba = drawIcon(size);
  return { size, data: encodePNG(size, size, rgba) };
});

const ico = buildICO(pngs);
fs.writeFileSync(path.join(outDir, 'icon.ico'), ico);

// 单独存一张 256 png，便于其它用途
fs.writeFileSync(path.join(outDir, 'icon.png'), pngs[pngs.length - 1].data);

console.log(`icon.ico written (${sizes.join(', ')}px), ${ico.length} bytes`);

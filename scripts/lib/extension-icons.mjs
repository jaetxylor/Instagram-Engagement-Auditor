// Rasterize the dashboard's 40-unit mark at build time. App artwork is
// full-bleed RGB. Safari applies its own mask to the monochrome toolbar glyph.
import { deflateSync, crc32 } from "node:zlib";
import { writeFile, mkdir } from "node:fs/promises";
import path from "node:path";

function uint32(n) {
  const data = Buffer.alloc(4);
  data.writeUInt32BE(n);
  return data;
}
function chunk(type, body) {
  const bytes = Buffer.concat([Buffer.from(type), body]);
  return Buffer.concat([uint32(body.length), bytes, uint32(crc32(bytes))]);
}
function icon(size, toolbar) {
  const stride = 1 + size * (toolbar ? 2 : 3);
  const pixels = Buffer.alloc(stride * size);
  const colors = [[100, 69, 239], [173, 64, 220], [255, 123, 92]];
  for (let row = 0; row < size; row++) {
    let out = row * stride + 1;
    for (let col = 0; col < size; col++) {
      const x = (col + 0.5) * 40 / size, y = (row + 0.5) * 40 / size;
      const center = x < 16 ? 12 : x < 24 ? 20 : 28;
      const top = center === 12 ? 20 : center === 20 ? 11 : 16;
      const distance = Math.hypot(x - center, Math.max(0, top - y, y - 27));
      const alpha = Math.min(1, Math.max(0, (1.7 - distance) * size / 40 + 0.5));
      if (toolbar) {
        pixels[out++] = 0;
        pixels[out++] = Math.round(alpha * 255);
        continue;
      }
      const t = (x + y) / 80;
      const stop = t < 0.53 ? 0 : 1;
      const f = stop === 0 ? t / 0.53 : (t - 0.53) / 0.47;
      for (let c = 0; c < 3; c++) {
        const background = colors[stop][c] * (1 - f) + colors[stop + 1][c] * f;
        pixels[out++] = Math.round(background * (1 - alpha) + 255 * alpha);
      }
    }
  }
  const header = Buffer.concat([uint32(size), uint32(size), Buffer.from([8, toolbar ? 4 : 2, 0, 0, 0])]);
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels, { level: 9 })), chunk("IEND", Buffer.alloc(0))
  ]);
}

export async function writeExtensionIcons(dir, manifest) {
  await mkdir(path.join(dir, "icons"), { recursive: true });
  for (const toolbar of [false, true]) {
    const icons = toolbar ? manifest.action.default_icon : manifest.icons;
    for (const [size, file] of Object.entries(icons)) {
      await writeFile(path.join(dir, file), icon(Number(size), toolbar));
    }
  }
}

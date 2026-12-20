// profile/avatar.jpg -> profile/avatar-grid.json. Run locally; the photo itself is never committed.
// Each cell: 0 = background, 1 (brightest) to 7 (darkest).
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const N = 40;
const BG_TOLERANCE = 42; // raise if background leaks into the face grid, lower if the face gets eaten
const at = (f) => new URL(f, import.meta.url);
const { avatarCrop } = JSON.parse(readFileSync(at('config.json')));

// .rotate() applies the phone's EXIF orientation; avatarCrop is { left, top, width, height } in pixels after that
const upright = await sharp(readFileSync(at('avatar.jpg'))).rotate().toBuffer();
const img = avatarCrop ? sharp(upright).extract(avatarCrop) : sharp(upright);
const rgb = await img
  .resize(N, N, { fit: 'cover', position: avatarCrop ? 'centre' : 'attention' })
  .flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer();
const px = (i) => [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];

// Background: flood fill from the top corners over colours close to them
const bg = new Set();
for (const corner of [0, N - 1]) {
  const ref = px(corner), queue = [corner];
  while (queue.length) {
    const i = queue.pop();
    if (bg.has(i) || Math.hypot(...px(i).map((v, c) => v - ref[c])) > BG_TOLERANCE) continue;
    bg.add(i);
    const x = i % N;
    if (x > 0) queue.push(i - 1);
    if (x < N - 1) queue.push(i + 1);
    if (i >= N) queue.push(i - N);
    if (i < N * (N - 1)) queue.push(i + N);
  }
}

// Shades are spread between the 3rd and 97th brightness percentile of the face only
const luma = (i) => { const [r, g, b] = px(i); return 0.299 * r + 0.587 * g + 0.114 * b; };
const face = [...Array(N * N).keys()].filter((i) => !bg.has(i)).map(luma).sort((a, b) => a - b);
if (!face.length) throw new Error('Whole photo was read as background: lower BG_TOLERANCE or crop tighter');
const lo = face[Math.floor(face.length * 0.03)], hi = face[Math.floor(face.length * 0.97)];
const shade = (i) => 7 - Math.round(Math.min(1, Math.max(0, (luma(i) - lo) / (hi - lo || 1))) * 6);

// Outline cells are blended with the background, which leaves a pale halo: take the tone just inside instead
const near = (i) => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [i % N + dx, Math.floor(i / N) + dy]))
  .filter(([x, y]) => x >= 0 && x < N && y >= 0 && y < N).map(([x, y]) => y * N + x);
const outline = (i) => near(i).some((j) => bg.has(j));
const cell = (i) => {
  if (bg.has(i)) return 0;
  const inside = outline(i) ? near(i).filter((j) => !bg.has(j) && !outline(j)).map(shade).sort() : [];
  if (inside.length) return inside[inside.length >> 1];
  return outline(i) && shade(i) <= 2 ? 0 : shade(i); // a pale cell with nothing behind it is leftover halo
};

const rows = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => cell(y * N + x)).join(''));
writeFileSync(at('avatar-grid.json'), JSON.stringify(rows, null, 1) + '\n');
console.log(rows.map((r) => r.replace(/./g, (c) => ' .:-=+*#'[c].repeat(2))).join('\n'));

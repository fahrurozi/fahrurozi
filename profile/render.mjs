// config.json + data/github.json -> cards/*.svg, README.md, preview.html
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as icons from 'simple-icons';
import subsetFont from 'subset-font';
import { streaks } from './streak.mjs';

const at = (f) => new URL(f, import.meta.url);
const json = (f) => JSON.parse(readFileSync(at(f)));
const cfg = json('config.json');

// ---------- themes ----------
const THEMES = {
  light: {
    card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', dim: '#7A5E5A', accent: '#E1141A',
    ramp: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    face: ['#F1E2DD', '#FAD5CF', '#F5ABA2', '#EE7A72', '#E1141A', '#B80F14', '#860A0E', '#4A0608'],
    langs: ['#9A0B10', '#E1141A', '#F08A80', '#7A5E5A', '#F7C6BF', '#DCC5BE'],
  },
  dark: {
    card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', dim: '#A98F8B', accent: '#FF5A5E',
    ramp: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    face: ['#1C0E0E', '#FFC2BD', '#FF8F8C', '#FF5A5E', '#E1141A', '#AD1219', '#7A0F15', '#4A0C10'],
    langs: ['#FF5A5E', '#E1141A', '#9A1218', '#A98F8B', '#5A0D12', '#3D2628'],
  },
};

// config.theme: "dark" or "light" for everyone, "auto" to follow each visitor's GitHub theme
const MODES = cfg.theme === 'auto' ? ['light', 'dark'] : [cfg.theme];
if (!MODES.every((m) => THEMES[m])) throw new Error('config.theme: dark, light or auto');

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const range = (n) => [...Array(n).keys()];
// Seeded, so the same data always draws the same files
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
};
const wrap = (s, width, max) => {
  const lines = [''];
  for (const word of s.split(/\s+/)) {
    const line = `${lines.at(-1)} ${word}`.trim();
    if (line.length <= width) lines[lines.length - 1] = line;
    else lines.push(word);
  }
  return lines.length > max ? [...lines.slice(0, max - 1), clip(lines.slice(max - 1).join(' '), width)] : lines;
};

let glyphs, delays; // what the card being drawn uses
const anim = (cls, delay = 0) => {
  const n = Math.round(delay * 20);
  delays.add(n);
  return ` class="${cls} d${n}"`;
};
const text = (x, y, s, { size = 18, fill, bold = false, anchor, a = '' }) => {
  for (const c of String(s)) glyphs[bold ? 700 : 400].add(c);
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${bold ? ' font-weight="700"' : ''}${anchor ? ` text-anchor="${anchor}"` : ''}${a}>${esc(s)}</text>`;
};
const sq = (x, y, s, fill, a = '') => `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${Math.max(1.5, s * 0.18).toFixed(1)}" fill="${fill}"${a}/>`;
const group = (inner, a) => `<g${a}>${inner}</g>`;
const prompt = (t, cmd, a = anim('fade')) => group(text(32, 46, '$', { fill: t.accent, bold: true }) + text(54, 46, cmd, { fill: t.dim }), a);

const CUSTOM_ICONS = {
  linkedin: '<path d="M3 3h18v18H3zM8 11v6M8 7v.5M12 17v-6M12 14c0-4 5-4 5 0v3"/>',
  website: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18"/>',
  fallback: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>',
};
const icon = (slug, x, y, size, fill) => {
  const si = icons[`si${slug[0].toUpperCase()}${slug.slice(1)}`];
  const body = si
    ? `<path d="${si.path}" fill="${fill}"/>`
    : `<g fill="none" stroke="${fill}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CUSTOM_ICONS[slug] ?? CUSTOM_ICONS.fallback}</g>`;
  return `<g transform="translate(${x} ${y}) scale(${size / 24})">${body}</g>`;
};

// Every animation is one 14s loop: build, hold, clear. Without motion the plain finished card shows.
const LOOP = 14;
const CSS = `.noise{opacity:0}.sweep{opacity:0}
@media (prefers-reduced-motion:no-preference){
.pop,.fade,.drop,.flip,.down,.noise,.sweep{animation:${LOOP}s linear infinite backwards;transform-box:fill-box;transform-origin:center}
.pop{animation-name:pop}.fade{animation-name:fade}.drop{animation-name:drop}.flip{animation-name:flip}
.down{animation-name:down;transform-origin:top}.noise{animation-name:noise}.sweep{animation-name:sweep}
@keyframes pop{0%{opacity:0;transform:scale(0)}2%{opacity:1;transform:scale(1.15)}3%,92%{opacity:1;transform:none}94%,100%{opacity:0;transform:scale(0)}}
@keyframes fade{0%{opacity:0}4%,92%{opacity:1}95%,100%{opacity:0}}
@keyframes drop{0%{opacity:0;transform:translateY(-60px)}3%{opacity:1;transform:translateY(3px)}4%,92%{opacity:1;transform:none}95%,100%{opacity:0;transform:none}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}4%,92%{opacity:1;transform:none}95%,100%{opacity:0;transform:scaleX(0)}}
@keyframes down{0%{transform:scaleY(0)}12%,92%{transform:none}95%,100%{transform:scaleY(0)}}
@keyframes noise{0%,8%{opacity:1}16%,96%{opacity:0}100%{opacity:1}}
@keyframes sweep{0%,24%{opacity:0;transform:translateX(0)}26%{opacity:.6}38%{opacity:.6}40%,100%{opacity:0;transform:translateX(900px)}}
}`;

const fontFile = (w) => readFileSync(new URL(import.meta.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`)));
const FONTS = { 400: fontFile(400), 700: fontFile(700) };

rmSync(at('cards/'), { recursive: true, force: true });
mkdirSync(at('cards/'));
async function card(name, w, h, title, draw, sample = false) {
  for (const mode of MODES) {
    const t = THEMES[mode];
    glyphs = { 400: new Set(), 700: new Set() };
    delays = new Set();
    const body = draw(t) + (sample ? text(w - 24, h - 16, 'Sample data', { size: 13, fill: t.dim, anchor: 'end' }) : '');
    let css = 'text{font-family:JBM,monospace;white-space:pre}';
    for (const [weight, set] of Object.entries(glyphs)) {
      if (!set.size) continue;
      const font = await subsetFont(FONTS[weight], [...set].sort().join(''), { targetFormat: 'woff2' });
      css += `@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`;
    }
    css += CSS + [...delays].sort((a, b) => a - b).map((n) => `.d${n}{animation-delay:${n / 20}s}`).join('');
    writeFileSync(at(`cards/${name}-${mode}.svg`),
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img"><title>${esc(title)}</title><style>${css}</style>` +
      `<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>${body}</svg>\n`);
  }
}

// ---------- data ----------
function sampleData() {
  const rnd = random(7), start = Date.UTC(2025, 0, 5);
  const days = range(364).map((i) => {
    const level = rnd() < 0.3 && !(i > 200 && i < 223) ? 0 : 1 + Math.floor(rnd() * 4);
    return { date: new Date(start + i * 864e5).toISOString().slice(0, 10), count: level * 2, level, weekday: i % 7 };
  });
  return {
    commits: 480, prs: 36, issues: 12, stars: 24, repos: 40, days,
    contributions: days.reduce((n, d) => n + d.count, 0),
    languages: { TypeScript: 42, Python: 21, PHP: 15, Java: 12, Kotlin: 6, Other: 4 },
  };
}
const sample = !existsSync(at('data/github.json'));
const data = sample ? sampleData() : json('data/github.json');

// ---------- header ----------
const PIXEL = Object.fromEntries(`A0E11111F111111 B1E11111E11111E C0E11101010110E D1E11111111111E E1F10101E10101F F1F10101E101010 G0E11101711110F
H1111111F111111 I1F04040404041F J0702020202120C K11121418141211 L1010101010101F M111B1515111111 N11111915131111 O0E11111111110E P1E11111E101010
Q0E11111115120D R1E11111E141211 S0F10100E01011E T1F040404040404 U1111111111110E V11111111110A04 W1111111515150A X11110A040A1111 Y1111110A040404
Z1F01020408101F 00E11131519110E 1040C040404040E 20E11010204081F 31F02040201110E 402060A121F0202 51F101E0101110E 60608101E11110E 71F010204080808
80E11110E11110E 90E11110F01020C`.split(/\s+/).map((g) => [g[0], g.slice(1).match(/../g).map((h) => parseInt(h, 16))]));

// Stand-in silhouette until avatar.mjs has been run
const silhouette = () => range(40).map((y) => range(40).map((x) => {
  const head = Math.hypot((x - 19.5) / 9, (y - 15) / 11), body = Math.hypot((x - 19.5) / 17, (y - 41) / 14);
  return head < 1 ? (y < 10 ? 6 : 2 + Math.round(head * 2)) : body < 1 ? 5 : 0;
}).join(''));
const face = existsSync(at('avatar-grid.json')) ? json('avatar-grid.json') : silhouette();

const name = cfg.name.toUpperCase();
if (!/^[A-Z0-9 ]{1,8}$/.test(name)) throw new Error('config.name: up to 8 letters, digits or spaces');

await card('header', 1280, 420, `${cfg.name}, ${cfg.role}`, (t) => {
  // 1600 squares share 48 fade groups: a ripple without 1600 separate animations
  const rnd = random(1), groups = range(48).map(() => '');
  face.forEach((row, y) => [...row].forEach((v, x) => {
    groups[Math.min(47, Math.floor((x + y) / 2 + rnd() * 9))] += sq(30 + x * 9, 30 + y * 9, 7.6, t.face[v]);
  }));
  let out = groups.map((g, i) => group(g, anim('fade', i * 0.04))).join('');

  // The grid always fills 820x296. 4+ letters span its full width, shorter names sit in the middle
  const letters = name.length * 6 - 1, cols = Math.max(letters + 2, 25), pitch = 820 / cols;
  const rows = Math.floor(296 / pitch), top = (rows - 7) >> 1, left = (cols - letters) / 2;
  const size = +(pitch * 0.86).toFixed(2), X = 430, Y = 30;
  const lit = (c, r) => {
    const i = Math.floor((c - left) / 6), bit = (c - left) % 6;
    return c >= left && bit < 5 && r >= top && r < top + 7 && ((PIXEL[name[i]]?.[r - top] ?? 0) >> (4 - bit)) & 1;
  };
  let base = '', noise = '', word = '', mask = '';
  for (const c of range(cols)) for (const r of range(rows)) {
    const x = +(X + c * pitch).toFixed(2), y = +(Y + r * pitch).toFixed(2);
    base += sq(x, y, size, t.ramp[0]);
    const level = Math.floor(rnd() * 7) - 2;
    if (level > 0) noise += sq(x, y, size, t.ramp[level]);
    if (lit(c, r)) {
      word += sq(x, y, size, rnd() < 0.3 ? t.ramp[4] : t.ramp[3], anim('pop', 1.1 + (c / cols) * 1.7 + rnd() * 0.15));
      mask += sq(x, y, size, '#fff');
    }
  }
  out += `<defs><clipPath id="n">${mask}</clipPath><linearGradient id="s"><stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`;
  out += base + group(noise, anim('noise')) + word;
  out += `<g clip-path="url(#n)"><rect x="${X - 140}" y="30" width="140" height="296" fill="url(#s)"${anim('sweep')}/></g>`;
  const roleSize = Math.min(24, Math.floor(820 / (cfg.role.length * 0.6)));
  out += text(X, 362, cfg.role, { size: roleSize, fill: t.text, bold: true, a: anim('fade', 2.2) });
  return out + group(sq(X, 378, 12, t.accent) + text(X + 22, 390, cfg.location, { fill: t.dim }), anim('fade', 2.5));
});

// ---------- about ----------
await card('about', 1280, 88 + cfg.about.length * 50, `About: ${cfg.about.map((a) => a.message).join('; ')}`, (t) => {
  const y = (i) => 96 + i * 50;
  let out = prompt(t, 'git log --graph');
  out += `<rect x="42" y="${y(0)}" width="4" height="${(cfg.about.length - 1) * 50}" fill="${t.ramp[2]}"${anim('down', 0.3)}/>`;
  cfg.about.forEach((a, i) => {
    const hash = createHash('sha1').update(a.message).digest('hex').slice(0, 7);
    const head = i === 0 ? '(HEAD -> main) ' : '';
    const d = 0.4 + i * 0.45;
    out += sq(35, y(i) - 9, 18, i ? t.ramp[3] : t.accent, anim('pop', d));
    out += group(
      text(76, y(i) + 6, hash, { fill: t.accent }) + (head && text(168, y(i) + 6, head, { fill: t.accent, bold: true })) +
      text(168 + head.length * 10.8, y(i) + 6, clip(a.message, 82 - head.length), { fill: t.text }) +
      text(1248, y(i) + 6, a.date, { size: 16, fill: t.dim, anchor: 'end' }), anim('fade', d + 0.15));
  });
  return out;
});

// ---------- stack ----------
const stack = cfg.stack.slice(0, 16);
await card('stack', 1280, 72 + Math.ceil(stack.length / 8) * 154, `Stack: ${stack.map((s) => s.name).join(', ')}`, (t) =>
  prompt(t, 'ls stack/') + stack.map((s, i) => {
    const x = 32 + (i % 8) * 154, y = 72 + Math.floor(i / 8) * 154;
    return group(
      `<rect x="${x}" y="${y}" width="138" height="138" rx="12" fill="${t.ramp[0]}" stroke="${t.border}"/>` +
      icon(s.icon, x + 45, y + 28, 48, t.text) +
      text(x + 69, y + 112, clip(s.name, 14), { size: 15, fill: t.dim, anchor: 'middle' }), anim('flip', 0.2 + i * 0.12));
  }).join(''));

// ---------- stats ----------
const stats = [['commits', data.commits], ['PRs', data.prs], ['issues', data.issues], ['stars', data.stars], ['repos', data.repos]];
await card('stats', 630, 370, `GitHub stats: ${stats.map(([k, v]) => `${v} ${k}`).join(', ')}. Commits, PRs and issues cover the past year.`, (t) => {
  const top = Math.log10(Math.max(...stats.map(([, v]) => v), 1) + 1);
  let out = prompt(t, 'git shortlog -sn');
  stats.forEach(([label, value], i) => {
    const x = 36 + i * 120, rows = value ? Math.max(1, Math.round((Math.log10(value + 1) / top) * 10)) : 0;
    for (const c of range(4)) out += sq(x + c * 20, 288, 17, t.ramp[0]);
    for (const r of range(rows)) for (const c of range(4))
      out += sq(x + c * 20, 288 - r * 20, 17, t.ramp[Math.min(4, 1 + Math.floor((r / 10) * 4))], anim('drop', 0.2 + i * 0.15 + r * 0.14 + c * 0.04));
    out += text(x + 38, 288 - Math.max(0, rows - 1) * 20 - 12, value.toLocaleString('en-US'), { size: 20, fill: t.text, bold: true, anchor: 'middle', a: anim('fade', 0.5 + i * 0.15 + rows * 0.14) });
    out += text(x + 38, 328, label, { size: 15, fill: t.dim, anchor: 'middle' });
  });
  return out + text(32, 354, 'commits, PRs, issues: past year', { size: 13, fill: t.dim });
}, sample);

// ---------- languages ----------
function percentages(sizes) {
  const total = Object.values(sizes).reduce((a, b) => a + b, 0);
  if (!total) return [];
  const sorted = Object.entries(sizes).filter(([k]) => k !== 'Other').sort((a, b) => b[1] - a[1]);
  const rest = sorted.slice(5).reduce((n, [, v]) => n + v, 0) + (sizes.Other ?? 0);
  const rows = [...sorted.slice(0, 5), ...(rest ? [['Other', rest]] : [])].map(([k, v]) => ({ k, exact: (v / total) * 100 }));
  rows.forEach((r) => (r.n = Math.floor(r.exact)));
  const left = 100 - rows.reduce((n, r) => n + r.n, 0); // largest remainders get the leftover squares
  [...rows].sort((a, b) => b.exact - b.n - (a.exact - a.n)).slice(0, left).forEach((r) => r.n++);
  return rows;
}
const langs = percentages(data.languages);
await card('languages', 630, 370, `Languages: ${langs.map((l) => `${l.k} ${l.n}%`).join(', ')}`, (t) => {
  const cells = langs.flatMap((l, i) => Array(l.n).fill(i));
  let out = prompt(t, 'du -sh languages/*');
  for (const i of range(100)) {
    const x = 34 + (i % 10) * 27, y = 74 + Math.floor(i / 10) * 27;
    out += sq(x, y, 23, t.ramp[0]);
    if (cells[i] !== undefined) out += sq(x, y, 23, t.langs[cells[i]], anim('pop', 0.2 + i * 0.03));
  }
  langs.forEach((l, i) => {
    const y = 92 + i * 42;
    out += group(sq(344, y - 14, 18, t.langs[i]) + text(374, y, clip(l.k, 15), { size: 17, fill: t.text }) +
      text(598, y, l.n ? `${l.n}%` : '<1%', { size: 17, fill: t.dim, anchor: 'end' }), anim('fade', 0.4 + i * 0.35));
  });
  return out;
}, sample);

// ---------- streak ----------
const { longest, current } = streaks(data.days);
const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const span = (s) => (s.length ? `${day(s.start)} - ${day(s.end)}` : 'no streak yet');
const plural = (n) => `${n} day${n === 1 ? '' : 's'}`;
await card('streak', 1280, 270, `${data.contributions} contributions in the past year. Current streak ${plural(current.length)}, longest ${plural(longest.length)}.`, (t) => {
  let out = prompt(t, 'git log --since="1 year ago" --graph');
  const weeks = [[]];
  data.days.forEach((d) => { if (d.weekday === 0 && weeks.at(-1).length) weeks.push([]); weeks.at(-1).push(d); });
  const pos = (w, d) => [34 + w * 18, 86 + d * 18];
  let glow = '', lit = 0;
  const step = Math.min(0.12, 3 / (longest.length || 1));
  weeks.forEach((week, w) => {
    out += group(week.map((d) => sq(...pos(w, d.weekday), 15, t.ramp[d.level])).join(''), anim('fade', 0.1 + w * 0.035));
    for (const d of week) if (longest.length && d.date >= longest.start && d.date <= longest.end)
      glow += sq(...pos(w, d.weekday), 15, t.ramp[4], ` stroke="${t.text}" stroke-width="2"${anim('pop', 2.4 + lit++ * step)}`);
  });
  out += glow;
  [[data.contributions.toLocaleString('en-US'), 'contributions', 'in the past year'], [plural(current.length), 'current', span(current)], [plural(longest.length), 'longest', span(longest)]]
    .forEach(([value, label, when], i) => {
      const y = 72 + i * 66;
      out += group(text(1024, y, value, { size: 26, fill: i === 2 ? t.accent : t.text, bold: true }) +
        text(1034 + value.length * 15.6, y, label, { size: 16, fill: t.dim }) + text(1024, y + 24, when, { size: 16, fill: t.dim }), anim('fade', 0.6 + i * 0.4));
    });
  return out;
}, sample);

// ---------- projects ----------
const strip = (t, x, y, n, seed, delay) => {
  const rnd = random(seed);
  return range(n).map((i) => sq(x + i * 18, y, 14, t.ramp[Math.floor(rnd() * 5)], anim('pop', delay + i * 0.05))).join('');
};
await card('projects', 1280, 76, 'Projects', (t) => prompt(t, 'ls projects/') + strip(t, 892, 31, 20, 3, 0.2));
for (const [i, p] of cfg.projects.entries()) {
  await card(`project-${i + 1}`, 630, 220, `${p.name}: ${p.description}`, (t) => {
    let x = 32, tags = '';
    for (const tag of [p.language, ...p.tags]) {
      const isLang = tag === p.language, w = tag.length * 8.4 + (isLang ? 22 : 20);
      if (x + w > 598) break;
      tags += isLang
        ? sq(x, 176, 14, t.accent) + text(x + 22, 188, tag, { size: 14, fill: t.text })
        : `<rect x="${x}" y="170" width="${w.toFixed(1)}" height="26" rx="6" fill="${t.ramp[0]}"/>` + text(x + 10, 188, tag, { size: 14, fill: t.dim });
      x += Math.round(w) + (isLang ? 18 : 10);
    }
    return text(32, 52, clip(p.name, 32), { size: 24, fill: t.text, bold: true, a: anim('fade', 0.1) }) +
      strip(t, 510, 35, 5, 20 + i, 0.3) +
      wrap(p.description, 58, 3).map((l, n) => text(32, 88 + n * 25, l, { size: 16, fill: t.dim, a: anim('fade', 0.5 + n * 0.25) })).join('') +
      group(tags, anim('fade', 1.4));
  });
}

// ---------- links ----------
const links = cfg.links.slice(0, 4);
for (const [i, l] of links.entries()) {
  await card(`link-${i + 1}`, 300, 84, l.label, (t) =>
    group(icon(l.icon, 40, 26, 32, t.accent), anim('pop', 0.2 + i * 0.2)) +
    text(92, 50, l.label, { size: 24, fill: t.text, bold: true, a: anim('fade', 0.4 + i * 0.2) }));
}

// ---------- footer ----------
await card('footer', 1280, 160, 'git push origin main: Everything up-to-date', (t) =>
  prompt(t, 'git push origin main') +
  range(64).map((i) => sq(33 + i * 19, 72, 16, t.ramp[0]) + sq(33 + i * 19, 72, 16, t.ramp[Math.min(4, 1 + Math.floor(i / 16))], anim('pop', 0.4 + i * 0.04))).join('') +
  text(32, 130, 'Everything up-to-date', { fill: t.text, bold: true, a: anim('fade', 3.2) }));

// ---------- README and preview ----------
const page = (img) => {
  const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
  const row = (...items) => `<p align="center">\n${items.join('\n')}\n</p>`;
  return [
    row(img('header', '100%', `${cfg.name}, ${cfg.role}`)),
    row(img('about', '100%', `About me: ${cfg.about.map((a) => `${a.message} (${a.date})`).join('; ')}`)),
    row(img('stack', '100%', `Stack: ${stack.map((s) => s.name).join(', ')}`)),
    row(img('stats', '49%', 'GitHub stats: commits, pull requests, issues, stars and repos'), img('languages', '49%', 'Most used languages')),
    row(img('streak', '100%', 'Contribution graph for the past year, with current and longest streak')),
    row(img('projects', '100%', 'Projects')),
    row(...cfg.projects.map((p, i) => link(p.url, img(`project-${i + 1}`, '49%', `${p.name}: ${p.description}`)))),
    row(...links.map((l, i) => link(l.url, img(`link-${i + 1}`, '23%', l.label)))),
    row(img('footer', '100%', 'git push origin main: Everything up-to-date')),
  ].join('\n\n') + '\n';
};
writeFileSync(at('../README.md'), '<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->\n\n' + page((n, w, alt) =>
  MODES.length === 1
    ? `<img src="profile/cards/${n}-${MODES[0]}.svg" width="${w}" alt="${esc(alt)}">`
    : `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${n}-dark.svg"><img src="profile/cards/${n}-light.svg" width="${w}" alt="${esc(alt)}"></picture>`));
const pane = (mode, bg) => `<section style="background:${bg}"><div>${page((n, w, alt) => `<img src="cards/${n}-${mode}.svg" width="${w}" alt="${esc(alt)}">`)}</div></section>`;
writeFileSync(at('preview.html'), `<!doctype html><meta charset="utf-8"><title>Profile preview</title><style>body{margin:0}section{padding:32px 0}div{width:846px;max-width:100%;margin:auto}p{margin:0 0 16px}</style>${MODES.length === 1 ? pane(MODES[0], '#0d1117') + pane(MODES[0], '#fff') : pane('dark', '#0d1117') + pane('light', '#fff')}`);
console.log(`Rendered cards with ${sample ? 'sample' : 'real'} data.`);

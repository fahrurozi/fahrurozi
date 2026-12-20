// Fails if the rendered output is broken or config.json still has [ISI: ...] placeholders
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { streaks } from './streak.mjs';

const at = (f) => new URL(f, import.meta.url);
const run = (...counts) => {
  const { current, longest } = streaks(counts.map((count, i) => ({ date: `2025-01-0${i + 1}`, count })));
  return [current.length, longest.length];
};
assert.deepEqual(run(1, 1, 1, 0, 1, 1), [2, 3]); // broken streak
assert.deepEqual(run(0, 1, 1, 0), [2, 2]); // nothing yet today
assert.deepEqual(run(1, 1, 0, 0), [0, 2]); // missed yesterday
assert.deepEqual(run(0, 0, 0), [0, 0]); // no contributions

const files = readdirSync(at('cards/'));
assert.ok(files.length, 'no cards rendered');
for (const f of files) {
  const svg = readFileSync(at(`cards/${f}`), 'utf8').replace(/base64,[\w+/=]+/g, ''); // font bytes can spell anything
  const open = [];
  for (const [, close, tag, self] of svg.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
    if (close) assert.equal(open.pop(), tag, `${f}: unbalanced </${tag}>`);
    else if (!self) open.push(tag);
  }
  assert.deepEqual(open, [], `${f}: unclosed tags`);
  const bad = svg.match(/<script|\son\w+=|href=|url\((?!data:|#)|undefined|NaN/);
  assert.ok(!bad, `${f}: script, outside reference or missing value (${bad?.[0]})`);
}

const readme = readFileSync(at('../README.md'), 'utf8');
for (const [, path] of readme.matchAll(/(?:src|srcset)="([^"]+)"/g)) assert.ok(existsSync(at(`../${path}`)), `README points to missing ${path}`);

const todo = readFileSync(at('config.json'), 'utf8').match(/\[ISI[^\]]*\]/g) ?? [];
if (!existsSync(at('avatar-grid.json'))) todo.push('avatar-grid.json (npm run avatar)');
console.log(`${files.length} cards OK.`);
if (todo.length) {
  console.error(`Still to fill in:\n- ${todo.join('\n- ')}`);
  process.exit(1);
}

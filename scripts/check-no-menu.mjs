// tabkheen A is a social app: nothing is sold. This check fails if any menu, ordering, pickup, pay or InstaPay screen
// or piece of text comes back into the app. It runs before every app update (see .github/workflows/update.yml),
// so a failed check stops the update from reaching phones. Run it yourself with: node scripts/check-no-menu.mjs
// The database keeps its tables, data and functions; only the app code is checked. The staff admin screens are not checked.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const problems = [];

// 1. Screens and parts that must not exist.
const forbiddenFiles = [
  'src/app/dish', 'src/app/order', 'src/app/orders.tsx', 'src/app/pickup-spots.tsx', 'src/app/pickup-map.tsx',
  'src/app/community-today', 'src/app/compose/today.tsx',
  'src/components/dish-card.tsx', 'src/components/dish-list.tsx', 'src/components/active-order-banner.tsx',
  'src/components/order-progress.tsx', 'src/components/request-alerts.tsx',
  'src/lib/orders.ts', 'src/lib/ring.ts', 'src/lib/slots.ts',
];
for (const f of forbiddenFiles) if (existsSync(join(root, f))) problems.push(`${f} must not exist`);

// 2. Source files (staff admin screens, the staff lib, the session's database column names and the Arabic dictionaries are left out).
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}
const files = walk(join(root, 'src')).filter((p) => {
  const r = relative(root, p);
  return !r.startsWith('src/app/admin/') && !['src/lib/admin.ts', 'src/lib/session.tsx'].includes(r) && !/^src\/lib\/ar(-patterns)?\.ts$/.test(r);
});

// An empty screen or module is always a mistake (a bad merge once emptied the Messages screen).
for (const p of walk(join(root, 'src'))) {
  if (/\.(ts|tsx)$/.test(p) && statSync(p).size === 0) problems.push(`${relative(root, p)} is empty`);
}

// 3. Imports and routes that must not appear, and words members must never see.
const forbiddenRefs = [
  /lib\/orders'/, /components\/(dish-card|dish-list|order-progress|active-order-banner|request-alerts)'/,
  /['"`]\/(dish|order|orders|pickup-spots|pickup-map|community-today)(\/|['"`])/, /compose\/today/,
];
const forbiddenWords = [/No reviews yet/, /label: 'Reviews'/, /Today[’']s menu/, /My orders/, /\bReserve\b/, /InstaPay/i, /Menu coming soon/, /Ordering option/i];
for (const p of files) {
  const r = relative(root, p);
  const lines = readFileSync(p, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments are fine
    for (const re of forbiddenRefs) if (re.test(line)) problems.push(`${r}:${i + 1} refers to a removed menu screen or part: ${line.trim().slice(0, 90)}`);
    for (const re of forbiddenWords) if (re.test(line)) problems.push(`${r}:${i + 1} shows menu or payment wording: ${line.trim().slice(0, 90)}`);
  });
}

// 4. The tab bar: no Menu tab.
const tabs = readFileSync(join(root, 'src/app/(tabs)/_layout.tsx'), 'utf8');
if (/title: 'Menu'/.test(tabs)) problems.push("src/app/(tabs)/_layout.tsx has a 'Menu' tab");

if (problems.length) {
  console.error('Menu check failed. tabkheen A has no menu, ordering, pickup or payment screens:\n' + problems.map((x) => ' - ' + x).join('\n'));
  process.exit(1);
}
console.log(`Menu check passed (${files.length} files checked, nothing menu-related in the app).`);

import { DICTS } from '../src/i18n/translations';

const en = Object.keys(DICTS.en);
const tr = Object.keys(DICTS.tr);
const missingInTr = en.filter((k) => !DICTS.tr[k]);
const missingInEn = tr.filter((k) => !DICTS.en[k]);

let fail = 0;
if (missingInTr.length) { fail++; console.log('MISSING IN TR:', missingInTr.join(', ')); }
if (missingInEn.length) { fail++; console.log('MISSING IN EN:', missingInEn.join(', ')); }

// placeholders consistency
for (const k of en) {
  const enVars = (DICTS.en[k].match(/\{(\w+)\}/g) ?? []).sort().join();
  const trVars = ((DICTS.tr[k] ?? '').match(/\{(\w+)\}/g) ?? []).sort().join();
  if (enVars !== trVars) { fail++; console.log('PLACEHOLDER MISMATCH', k, enVars, 'vs', trVars); }
}

// scan src for t('...') keys not in dict
import * as fs from 'node:fs';
import * as path from 'node:path';
const used = new Set<string>();
const walk = (dir: string) => {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|mts)$/.test(f)) {
      const src = fs.readFileSync(p, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*'([\w.]+)'/g)) used.add(m[1]);
      for (const m of src.matchAll(/\bt\(\s*`([^`]+)`/g)) {
        const dyn = m[1];
        if (dyn.startsWith('errors.')) for (const e of Object.keys(DICTS.en)) if (e.startsWith('errors.')) used.add(e);
        if (dyn.startsWith('cat.')) for (const e of Object.keys(DICTS.en)) if (e.startsWith('cat.')) used.add(e);
        if (/^convert\.how\.\d$/.test(dyn)) used.add('convert.how.1');
      }
    }
  }
};
walk('./src');
const unknown = [...used].filter((k) => !DICTS.en[k]);
if (unknown.length) { fail++; console.log('USED BUT NOT DEFINED:', unknown.join(', ')); }
// dynamic faq keys
used.clear();

console.log(fail ? 'I18N FAIL' : 'I18N OK — ' + en.length + ' keys complete in both languages');
process.exit(fail ? 1 : 0);

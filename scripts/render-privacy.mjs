import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { marked } from 'marked';

const DRAFT_PATH = fileURLToPath(new URL('../docs/privacy-policy-final.md', import.meta.url));
const OUT_PATH = fileURLToPath(new URL('../_site/privacy.html', import.meta.url));

function requireEnv(name) {
  const value = process.env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`Missing required environment variable "${name}"`);
  }
  return value.trim();
}

const substitutions = [
  ['[GÜLTIG_AB]', requireEnv('PP_VALID_FROM')],
  ['[VOLLSTÄNDIGER NAME]', requireEnv('PP_NAME')],
  ['[DATENSCHUTZ-KONTAKT-E-MAIL]', requireEnv('PP_EMAIL')],
  ['[POST- ODER DIENSTANSCHRIFT]', requireEnv('PP_ADDRESS')],
  ['**[FRIST EINTRAGEN]** Jahre', `**${requireEnv('PP_RETENTION_CONSENT')}** Jahre`],
];

const DRAFT_WARNING =
  '**Arbeitsfassung. Nicht veröffentlichen, bevor alle eckigen Klammern ersetzt und die Angaben geprüft wurden.**\n\n';

let rendered = await readFile(DRAFT_PATH, 'utf8');

if (rendered.includes(DRAFT_WARNING)) {
  rendered = rendered.replace(DRAFT_WARNING, '');
}

for (const [token, value] of substitutions) {
  if (!rendered.includes(token)) {
    throw new Error(`Placeholder "${token}" not found in the document`);
  }
  rendered = rendered.replaceAll(token, value);
}

const remaining = rendered.match(/\[[^\]]+\]/g);
if (remaining) {
  const unique = [...new Set(remaining)];
  throw new Error(
    `Refusing to publish: unresolved placeholders remain.\n${unique.map((t) => `  - ${t}`).join('\n')}`,
  );
}

const body = marked.parse(rendered);

const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PaketPing — Datenschutzhinweise</title>
<style>
body{font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.5;color:#1c1c1e}
table{border-collapse:collapse;width:100%;margin:1rem 0}
th,td{border:1px solid #d0d0d5;padding:.5rem .6rem;text-align:left;vertical-align:top}
th{background:#f2f2f7}
code{background:#f2f2f7;padding:.1rem .3rem;border-radius:3px}
a{color:#0b57d0}
</style>
</head>
<body>
${body}
</body>
</html>
`;

await mkdir(new URL('../_site/', import.meta.url), { recursive: true });
await writeFile(OUT_PATH, html, 'utf8');
console.log(`Wrote ${OUT_PATH} (${Buffer.byteLength(html)} bytes)`);

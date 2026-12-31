#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { marked } from 'marked';
import QRCode from 'qrcode';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const TEMPLATE_PATH = fileURLToPath(new URL('../invitation_template.md', import.meta.url));
const AVATAR_PATH = fileURLToPath(new URL('../avatar.jpg', import.meta.url));
const DEFAULT_OUT_DIR = 'invitations';
const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const INVITATION_LINK_PATTERN = /^https:\/\/t\.me\/[A-Za-z0-9_]{5,64}\?start=[A-Za-z0-9_-]{22}$/;

function stripAnsi(value) {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

function cleanLogLine(line) {
  return stripAnsi(line).trim().replace(/\s+\+\d+(?:\.\d+)?ms$/, '');
}

function requireKey(value, name) {
  if (typeof value !== 'string' || !KEY_PATTERN.test(value)) {
    throw new Error(`Invalid ${name}`);
  }
  return value;
}

export function createRequestId(now = new Date()) {
  return `print-${now.toISOString().replace(/\D/g, '')}`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function finishPrintable(fields) {
  const parts = fields.Verteilung ? fields.Verteilung.split(' / ') : [];
  if (parts.length !== 2) throw new Error('Invitation output missing distribution');
  const buildingKey = requireKey(parts[0], 'buildingKey');
  const apartmentKey = requireKey(parts[1], 'apartmentKey');

  const addressLabel = fields.Adresse?.trim();
  if (!addressLabel) throw new Error('Invitation output missing address');

  const invitationLink = fields.Einladung?.trim();
  if (!INVITATION_LINK_PATTERN.test(invitationLink ?? '')) {
    throw new Error('Invitation output has an invalid invitation link');
  }

  const expiresAt = fields['Gültig bis']?.trim();
  if (!expiresAt) throw new Error('Invitation output missing expiry');

  const organizerContact = fields.Kontakt?.trim();
  if (!organizerContact) throw new Error('Invitation output missing contact');

  return {
    buildingKey,
    apartmentKey,
    addressLabel,
    invitationLink,
    expiresAt,
    organizerContact,
  };
}

export function parseInvitationPrintables(output) {
  const lines = stripAnsi(String(output)).split(/\r?\n/);
  const blocks = [];
  let fields = null;

  for (const rawLine of lines) {
    const line = cleanLogLine(rawLine);
    if (line.includes('END_PAKETPING_INVITATION_V1')) {
      if (fields) blocks.push(finishPrintable(fields));
      fields = null;
      continue;
    }
    if (line.includes('PAKETPING_INVITATION_V1')) {
      fields = {};
      continue;
    }
    if (!fields) continue;

    const match = /^(Verteilung|Adresse|Einladung|Gültig bis|Kontakt):\s*(.*)$/.exec(line);
    if (match) fields[match[1]] = match[2];
  }

  return blocks;
}

export async function renderInvitationHtml({
  template,
  avatarDataUri,
  invitationLink,
  expiresAt,
  organizerContact,
  apartmentAddress,
}) {
  if (!INVITATION_LINK_PATTERN.test(invitationLink ?? '')) {
    throw new Error('Invalid invitation link');
  }

  const qrSvg = (await QRCode.toString(invitationLink, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
  }))
    .replace(/<\?xml[^>]*>\s*/, '')
    .replace(
      '<svg',
      '<svg role="img" aria-label="QR-Code für die Einladung"',
    );

  const tokens = {
    avatar: 'PAKETPING_RENDER_AVATAR_TOKEN',
    qr: 'PAKETPING_RENDER_QR_TOKEN',
    link: 'PAKETPING_RENDER_LINK_TOKEN',
    expiry: 'PAKETPING_RENDER_EXPIRY_TOKEN',
    contact: 'PAKETPING_RENDER_CONTACT_TOKEN',
    address: 'PAKETPING_RENDER_ADDRESS_TOKEN',
  };
  const requiredPlaceholders = [
    '{avatar_image_}',
    '**{QR_CODE_OF_INVITATION_LINK}**',
    '{invitation_link_}',
    '{expiration_of_link}',
    '{contact name, contact email}',
    '{apartment_address}',
  ];
  const missing = requiredPlaceholders.filter((placeholder) => !template.includes(placeholder));
  if (missing.length > 0) {
    throw new Error(`Unresolved template placeholders: ${missing.join(', ')}`);
  }

  let source = template;
  source = source.replaceAll('{avatar_image_}', tokens.avatar);
  source = source.replaceAll('**{QR_CODE_OF_INVITATION_LINK}**', tokens.qr);
  source = source.replaceAll('{invitation_link_}', tokens.link);
  source = source.replaceAll('{expiration_of_link}', tokens.expiry);
  source = source.replaceAll('{contact name, contact email}', tokens.contact);
  source = source.replaceAll('{apartment_address}', tokens.address);

  const unresolved = [...new Set(source.match(/\{[^}]+\}/g) ?? [])];
  if (unresolved.length > 0) {
    throw new Error(`Unresolved template placeholders: ${unresolved.join(', ')}`);
  }

  const qrFigure = `<figure class="qr">\n${qrSvg}\n</figure>`;
  let body = marked.parse(source);
  body = body.replaceAll(
    tokens.avatar,
    `<img class="avatar" src="${escapeHtml(avatarDataUri)}" alt="" width="56" height="56">`,
  );
  if (body.includes(`<p>${tokens.qr}</p>`)) {
    body = body.replaceAll(`<p>${tokens.qr}</p>`, qrFigure);
  } else {
    body = body.replaceAll(tokens.qr, qrFigure);
  }
  body = body.replaceAll(
    tokens.link,
    `<a href="${escapeHtml(invitationLink)}">${escapeHtml(invitationLink)}</a>`,
  );
  body = body.replaceAll(tokens.expiry, escapeHtml(expiresAt));
  body = body.replaceAll(tokens.contact, escapeHtml(organizerContact));
  body = body.replaceAll(tokens.address, escapeHtml(apartmentAddress));
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PaketPing Einladung</title>
<style>
:root{color-scheme:light}
*{box-sizing:border-box}
body{font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#1c1c1e;background:#fff}
h1{display:flex;align-items:center;gap:.75rem;margin:0 0 1.25rem;font-size:1.7rem;line-height:1.2}
h1 .avatar{width:56px;height:56px;border-radius:10px;object-fit:cover;flex:0 0 auto}
h2{margin:1.5rem 0 .5rem;font-size:1.35rem}
p{margin:.75rem 0}
a{color:#0b57d0;overflow-wrap:anywhere}
hr{border:0;border-top:1px solid #8e8e93;margin:1.5rem 0}
.qr{margin:1.25rem 0;text-align:center;break-inside:avoid}
.qr svg{display:block;width:52mm;height:52mm;max-width:100%;height:auto;margin:0 auto}
@page{size:A4;margin:16mm}
@media print{
body{max-width:none;margin:0;padding:0;font-size:11pt}
a{color:inherit}
.qr svg{width:50mm;height:50mm}
}
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

export function runOperatorInvite(input) {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawnSync(
    npx,
    ['tgcloud', 'run', 'tasks/operatorInvite', JSON.stringify(input)],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    },
  );
  if (child.error) return { ok: false, output: '', error: child.error.message };
  return {
    ok: child.status === 0,
    output: `${child.stdout || ''}\n${child.stderr || ''}`,
  };
}

function outcomeHint(output) {
  const lines = stripAnsi(String(output))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const result = lines.findLast((line) => line.startsWith('< '));
  if (result) return result.slice(2).replace(/\s{2}\d+ms\s*$/, '').trim();
  const error = lines.findLast((line) => line.startsWith('✗'));
  return error ? error.replace(/^✗\s*/, '') : '';
}

export async function printInvitations({
  buildingKey,
  apartmentKeys,
  requestId = createRequestId(),
  replace = false,
  outDir = DEFAULT_OUT_DIR,
}, {
  runInvite = runOperatorInvite,
  template,
  avatarDataUri,
  log = console.log,
} = {}) {
  requireKey(buildingKey, 'buildingKey');
  requireKey(requestId, 'requestId');
  let keys;
  if (apartmentKeys !== undefined) {
    if (!Array.isArray(apartmentKeys) || apartmentKeys.length < 1 || apartmentKeys.length > 200) {
      throw new Error('apartmentKeys must contain 1 to 200 apartment keys');
    }
    keys = apartmentKeys.map((value, index) => requireKey(value, `apartmentKeys[${index}]`));
    if (new Set(keys).size !== keys.length) throw new Error('Duplicate apartment key');
  }
  if (typeof replace !== 'boolean') throw new Error('Invalid replace flag');

  const actualTemplate = template ?? await readFile(TEMPLATE_PATH, 'utf8');
  const actualAvatar = avatarDataUri
    ?? `data:image/jpeg;base64,${(await readFile(AVATAR_PATH)).toString('base64')}`;

  const inviteInput = { buildingKey, requestId, replace };
  if (keys) inviteInput.apartmentKeys = keys;
  const run = runInvite(inviteInput);

  let blocks;
  try {
    blocks = parseInvitationPrintables(run.output ?? '');
  } catch (error) {
    if (String(run.output ?? '').includes('PAKETPING_INVITATION_V1')) {
      throw new Error(`${error.message}. Unparsed printable output:\n${stripAnsi(run.output)}`);
    }
    throw error;
  }

  const hint = outcomeHint(run.output ?? '');
  if (blocks.length === 0) {
    const detail = run.error ?? hint;
    throw new Error(`No invitation was issued.${detail ? ` ${detail}` : ''}`);
  }

  const printableOutput = stripAnsi(run.output ?? '').trim();
  const results = [];
  try {
    for (const block of blocks) {
      const html = await renderInvitationHtml({
        template: actualTemplate,
        avatarDataUri: actualAvatar,
        invitationLink: block.invitationLink,
        expiresAt: block.expiresAt,
        organizerContact: block.organizerContact,
        apartmentAddress: block.addressLabel,
      });
      await mkdir(outDir, { recursive: true });
      const outputPath = join(outDir, `${block.buildingKey}-${block.apartmentKey}-${requestId}.html`);
      await writeFile(outputPath, html, { encoding: 'utf8', flag: 'wx' });
      results.push({
        buildingKey: block.buildingKey,
        apartmentKey: block.apartmentKey,
        outputPath,
      });
      log(`Wrote ${outputPath}`);
    }
  } catch (error) {
    const kept = printableOutput.includes('PAKETPING_INVITATION_V1')
      ? `\nPrintable output (keep locally):\n${printableOutput}`
      : '';
    throw new Error(`${error.message}${kept}`, { cause: error });
  }

  if (!run.ok) {
    throw new Error(
      `operatorInvite failed after issuing ${results.length} invitation(s). Rendered files were kept.${hint ? ` ${hint}` : ''}`,
    );
  }
  return results;
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  try {
    const { values } = parseArgs({
      options: {
        building: { type: 'string' },
        apartment: { type: 'string', multiple: true },
        'request-id': { type: 'string' },
        replace: { type: 'boolean', default: false },
        out: { type: 'string', default: DEFAULT_OUT_DIR },
      },
      allowPositionals: false,
    });
    if (!values.building) {
      throw new Error(
        'Usage: npm run print:invitations -- --building <buildingKey> [--apartment <apartmentKey>] [--apartment <key2>] [--request-id <id>] [--replace] [--out invitations]',
      );
    }
    await printInvitations({
      buildingKey: values.building,
      apartmentKeys: values.apartment,
      requestId: values['request-id'],
      replace: values.replace,
      outDir: resolve(values.out),
    });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

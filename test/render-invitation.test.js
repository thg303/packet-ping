import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createRequestId,
  parseInvitationPrintables,
  printInvitations,
  renderInvitationHtml,
} from '../scripts/render-invitation.mjs';

const TEMPLATE_PATH = fileURLToPath(new URL('../invitation_template.md', import.meta.url));
const AVATAR_DATA_URI = 'data:image/jpeg;base64,AAAA';
const LINK_ONE = 'https://t.me/paketping_test_bot?start=abcdefghijklmnopqrstuv';
const LINK_TWO = 'https://t.me/paketping_test_bot?start=1234567890abcdefghijkl';

function printableBlock({
  buildingKey = 'pilot-building',
  apartmentKey = 'apt-01',
  addressLabel = 'Example entrance, apartment 01',
  invitationLink = LINK_ONE,
  expiresAt = '14.01.2027, 14:00 MEZ',
  organizerContact = 'Organizer, organizer@example.test',
} = {}) {
  return [
    'PAKETPING_INVITATION_V1',
    `Verteilung: ${buildingKey} / ${apartmentKey}`,
    `Adresse: ${addressLabel}`,
    'PaketPing hilft Nachbar:innen dabei, entgegengenommene Pakete zu finden.',
    'Die Teilnahme ist freiwillig.',
    `Einladung: ${invitationLink}`,
    `Gültig bis: ${expiresAt}`,
    `Kontakt: ${organizerContact}`,
    'Datenschutzhinweise: https://example.test/privacy',
    'Sprachen: Deutsch, English, Русский, Українська, Türkçe, العربية',
    'END_PAKETPING_INVITATION_V1',
  ].join('\n');
}

function cliOutput(...blocks) {
  return [
    '> operatorInvite({"buildingKey":"pilot-building","apartmentKeys":["apt-01"]})',
    ...blocks.map((block) => `  ${block}  +12ms`),
    "< {outcomes:['issued']}  45ms",
  ].join('\n');
}

test('generates a stable request id from the current time', () => {
  assert.equal(
    createRequestId(new Date('2026-12-31T20:50:12.345Z')),
    'print-20261231205012345',
  );
});

test('parses one or more invitation printable blocks from CLI output', () => {
  const output = cliOutput(
    printableBlock(),
    printableBlock({ apartmentKey: 'apt-02', addressLabel: 'Second flat', invitationLink: LINK_TWO }),
  );

  assert.deepEqual(parseInvitationPrintables(output), [
    {
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-01',
      addressLabel: 'Example entrance, apartment 01',
      invitationLink: LINK_ONE,
      expiresAt: '14.01.2027, 14:00 MEZ',
      organizerContact: 'Organizer, organizer@example.test',
    },
    {
      buildingKey: 'pilot-building',
      apartmentKey: 'apt-02',
      addressLabel: 'Second flat',
      invitationLink: LINK_TWO,
      expiresAt: '14.01.2027, 14:00 MEZ',
      organizerContact: 'Organizer, organizer@example.test',
    },
  ]);
});

test('renders the full template with logo, QR code, address, expiry, and contact', async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  assert.match(template, /\{apartment_address\}/);

  const html = await renderInvitationHtml({
    template,
    avatarDataUri: AVATAR_DATA_URI,
    invitationLink: LINK_ONE,
    expiresAt: '14.01.2027, 14:00 MEZ',
    organizerContact: 'Organizer, organizer@example.test',
    apartmentAddress: 'Example entrance, apartment 01',
  });

  assert.doesNotMatch(
    html,
    /\{(?:avatar_image_|invitation_link_|QR_CODE_OF_INVITATION_LINK|expiration_of_link|contact name, contact email|apartment_address)\}/,
  );
  assert.match(html, /<html lang="de">/);
  assert.match(html, /<img class="avatar" src="data:image\/jpeg;base64,AAAA"/);
  assert.match(html, /<figure class="qr">\s*<svg[^>]+role="img"[^>]*>/);
  assert.match(html, /href="https:\/\/t\.me\/paketping_test_bot\?start=abcdefghijklmnopqrstuv"/);
  assert.ok(html.includes('Gültig bis: 14.01.2027, 14:00 MEZ'));
  assert.ok(html.includes('Organizer, organizer@example.test'));
  assert.ok(html.includes('Example entrance, apartment 01'));
  assert.match(html, /@page\s*\{\s*size:\s*A4/);
  assert.doesNotMatch(html, /<script/i);
});

test('escapes template data instead of interpreting it as markup or markdown', async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  const html = await renderInvitationHtml({
    template,
    avatarDataUri: AVATAR_DATA_URI,
    invitationLink: LINK_ONE,
    expiresAt: '14.01.2027, 14:00 MEZ',
    organizerContact: 'Org <script> & *team*',
    apartmentAddress: 'Flat <A> & *B*',
  });

  assert.ok(html.includes('Flat &lt;A&gt; &amp; *B*'));
  assert.ok(html.includes('Org &lt;script&gt; &amp; *team*'));
  assert.doesNotMatch(html, /<A>/);
  assert.doesNotMatch(html, /<em>/);
  assert.doesNotMatch(html, /<script>/);
});

test('rejects malformed printable blocks and links', () => {
  assert.throws(
    () => parseInvitationPrintables(cliOutput(printableBlock({ invitationLink: 'javascript:alert(1)' }))),
    /invitation link/i,
  );
  assert.throws(
    () => parseInvitationPrintables(cliOutput(printableBlock().replace(/^Adresse:.*\n/m, ''))),
    /address/i,
  );
  assert.throws(
    () => parseInvitationPrintables(cliOutput(printableBlock().replace(/^Kontakt:.*\n/m, ''))),
    /contact/i,
  );
});

test('validates keys before running operatorInvite', async () => {
  let calls = 0;
  const runInvite = () => {
    calls += 1;
    return { ok: true, output: '' };
  };
  const template = await readFile(TEMPLATE_PATH, 'utf8');

  await assert.rejects(
    printInvitations({
      buildingKey: '../bad',
      apartmentKeys: ['apt-01'],
      requestId: 'print-1',
      outDir: '/tmp/unused',
    }, { runInvite, template, avatarDataUri: AVATAR_DATA_URI }),
    /buildingKey/,
  );
  assert.equal(calls, 0);
});

test('issues invitations and writes one HTML file per apartment without logging links', async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  const outDir = await mkdtemp(join(tmpdir(), 'paketping-invite-'));
  const calls = [];
  const logs = [];
  try {
    const results = await printInvitations({
      buildingKey: 'pilot-building',
      apartmentKeys: ['apt-01', 'apt-02'],
      requestId: 'print-1',
      replace: true,
      outDir,
    }, {
      runInvite: (input) => {
        calls.push(input);
        return {
          ok: true,
          output: cliOutput(
            printableBlock(),
            printableBlock({
              apartmentKey: 'apt-02',
              addressLabel: 'Second flat',
              invitationLink: LINK_TWO,
            }),
          ),
        };
      },
      template,
      avatarDataUri: AVATAR_DATA_URI,
      log: (line) => logs.push(line),
    });

    assert.deepEqual(calls, [{
      buildingKey: 'pilot-building',
      apartmentKeys: ['apt-01', 'apt-02'],
      requestId: 'print-1',
      replace: true,
    }]);
    assert.deepEqual(results.map((item) => item.outputPath), [
      join(outDir, 'pilot-building-apt-01-print-1.html'),
      join(outDir, 'pilot-building-apt-02-print-1.html'),
    ]);

    const first = await readFile(results[0].outputPath, 'utf8');
    const second = await readFile(results[1].outputPath, 'utf8');
    assert.ok(first.includes('Example entrance, apartment 01'));
    assert.ok(first.includes('abcdefghijklmnopqrstuv'));
    assert.ok(second.includes('Second flat'));
    assert.ok(second.includes('1234567890abcdefghijkl'));
    assert.equal(logs.some((line) => line.includes('https://t.me/')), false);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('prints all apartments when apartmentKeys is omitted', async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  const outDir = await mkdtemp(join(tmpdir(), 'paketping-invite-'));
  const calls = [];
  try {
    const results = await printInvitations({
      buildingKey: 'pilot-building',
      requestId: 'print-all',
      outDir,
    }, {
      runInvite: (input) => {
        calls.push(input);
        return {
          ok: true,
          output: cliOutput(
            printableBlock(),
            printableBlock({
              apartmentKey: 'apt-02',
              addressLabel: 'Second flat',
              invitationLink: LINK_TWO,
            }),
          ),
        };
      },
      template,
      avatarDataUri: AVATAR_DATA_URI,
      log: () => {},
    });

    assert.deepEqual(calls, [{
      buildingKey: 'pilot-building',
      requestId: 'print-all',
      replace: false,
    }]);
    assert.deepEqual(results.map((item) => item.apartmentKey), ['apt-01', 'apt-02']);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('keeps rendered files when operatorInvite reports a partial failure', async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  const outDir = await mkdtemp(join(tmpdir(), 'paketping-invite-'));
  try {
    await assert.rejects(
      printInvitations({
        buildingKey: 'pilot-building',
        apartmentKeys: ['apt-01', 'apt-02'],
        requestId: 'print-2',
        outDir,
      }, {
        runInvite: () => ({
          ok: false,
          output: `${cliOutput(printableBlock())}\n✗ OperatorError: something failed  +50ms`,
        }),
        template,
        avatarDataUri: AVATAR_DATA_URI,
        log: () => {},
      }),
      /failed after issuing 1 invitation/,
    );
    const html = await readFile(join(outDir, 'pilot-building-apt-01-print-2.html'), 'utf8');
    assert.ok(html.includes('Example entrance, apartment 01'));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('surfaces the printable block if rendering fails after issuance', async () => {
  const outDir = await mkdtemp(join(tmpdir(), 'paketping-invite-'));
  try {
    await assert.rejects(
      printInvitations({
        buildingKey: 'pilot-building',
        apartmentKeys: ['apt-01'],
        requestId: 'print-4',
        outDir,
      }, {
        runInvite: () => ({ ok: true, output: cliOutput(printableBlock()) }),
        template: '# Broken template without placeholders',
        avatarDataUri: AVATAR_DATA_URI,
        log: () => {},
      }),
      (error) => /Unresolved template placeholders/.test(error.message)
        && error.message.includes(LINK_ONE),
    );
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
});

test('fails clearly when operatorInvite issued no printable invitation', async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  await assert.rejects(
    printInvitations({
      buildingKey: 'pilot-building',
      apartmentKeys: ['apt-01'],
      requestId: 'print-3',
      outDir: '/tmp/unused',
    }, {
      runInvite: () => ({ ok: true, output: "> operatorInvite(...)\n< {outcomes:['already_issued']}  10ms" }),
      template,
      avatarDataUri: AVATAR_DATA_URI,
      log: () => {},
    }),
    /No invitation was issued.*already_issued/,
  );
});

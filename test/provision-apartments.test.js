import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseApartmentCsv,
  parseCsv,
  provisionApartmentsFromCsv,
} from '../scripts/provision-apartments.mjs';

const HEADER = 'buildingKey,apartmentKey,floor,addressLabel,planFileId';
const LANGUAGE_COLUMNS = [
  'addressLabelDe',
  'addressLabelEn',
  'addressLabelRu',
  'addressLabelUk',
  'addressLabelTr',
  'addressLabelAr',
];
const EXTENDED_HEADER = [HEADER, ...LANGUAGE_COLUMNS].join(',');

function csv(...rows) {
  return [HEADER, ...rows].join('\n');
}

function row(overrides = {}) {
  const values = {
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    floor: '1',
    addressLabel: 'Example entrance apartment 01',
    planFileId: '',
    ...overrides,
  };
  return [
    values.buildingKey,
    values.apartmentKey,
    values.floor,
    JSON.stringify(values.addressLabel),
    values.planFileId,
  ].join(',');
}

test('parses RFC 4180 quoting, escaped quotes, and trimming', () => {
  const content = [
    HEADER,
    ' pilot-building , apt-01 , 1 ,"Example entrance, ""north"" wing",',
    'pilot-building,apt-02,2,Example entrance apartment 02,  SYNTHETIC_PLAN_FILE_ID  ',
  ].join('\n');

  const parsed = parseApartmentCsv(content);
  assert.equal(parsed.buildingKey, 'pilot-building');
  assert.deepEqual(parsed.rows.map((item) => ({
    rowNumber: item.rowNumber,
    key: item.key,
    floor: item.floor,
    addressLabel: item.addressLabel,
    planFileId: item.planFileId,
  })), [
    {
      rowNumber: 2,
      key: 'apt-01',
      floor: ' 1 ',
      addressLabel: 'Example entrance, "north" wing',
      planFileId: '',
    },
    {
      rowNumber: 3,
      key: 'apt-02',
      floor: '2',
      addressLabel: 'Example entrance apartment 02',
      planFileId: 'SYNTHETIC_PLAN_FILE_ID',
    },
  ]);
});

test('parses optional trailing language columns and omits blank translations', () => {
  const content = [
    EXTENDED_HEADER,
    'pilot-building,apt-01,1,"Example entrance, apartment 01",,Erdgeschoss,,, ,,',
  ].join('\n');
  const parsed = parseApartmentCsv(content);
  assert.deepEqual(parsed.provisionInput, {
    buildingKey: 'pilot-building',
    apartments: [{
      key: 'apt-01',
      floor: '1',
      addressLabel: 'Example entrance, apartment 01',
      addressLabels: { de: 'Erdgeschoss' },
    }],
  });
  assert.deepEqual(parsed.rows[0].addressLabels, { de: 'Erdgeschoss' });
});

test('reports the language column name for an invalid translation', () => {
  const content = [
    EXTENDED_HEADER,
    `pilot-building,apt-01,1,Example,,${'x'.repeat(161)},,,,,`,
  ].join('\n');
  assert.throws(
    () => parseApartmentCsv(content),
    (error) => error.row === 2
      && error.field === 'addressLabelDe'
      && /row 2/i.test(error.message)
      && /addressLabelDe/i.test(error.message),
  );
});

test('parses newlines inside quoted fields and keeps record line numbers', () => {
  const records = parseCsv('a,b\r\n"line one\nline two",c\r\nd,e');
  assert.deepEqual(records, [
    { rowNumber: 1, fields: ['a', 'b'] },
    { rowNumber: 2, fields: ['line one\nline two', 'c'] },
    { rowNumber: 4, fields: ['d', 'e'] },
  ]);
});

test('ignores blank rows while keeping the following row numbers', () => {
  const parsed = parseApartmentCsv(`${csv(
    row({ apartmentKey: 'apt-01' }),
    '',
    row({ apartmentKey: 'apt-02' }),
  )}\n\n`);
  assert.deepEqual(parsed.rows.map((item) => [item.rowNumber, item.key]), [[2, 'apt-01'], [4, 'apt-02']]);
});

test('rejects a wrong header before reading rows', () => {
  assert.throws(
    () => parseApartmentCsv('buildingKey,apartmentKey,floor,addressLabel\npilot,apt,1,Example\n'),
    (error) => /row 1/i.test(error.message) && /header/i.test(error.message),
  );
});

test('rejects rows with the wrong column count with row and field context', () => {
  assert.throws(
    () => parseApartmentCsv(csv('pilot-building,apt-01,1,Example')),
    (error) => /row 2/i.test(error.message) && /planFileId/i.test(error.message),
  );
});

test('rejects duplicate apartment keys with the duplicate row number', () => {
  assert.throws(
    () => parseApartmentCsv(csv(
      row({ apartmentKey: 'apt-01' }),
      row({ apartmentKey: 'apt-01' }),
    )),
    (error) => /row 3/i.test(error.message) && /apartmentKey/i.test(error.message),
  );
});

test('rejects mixed building keys with row and field context', () => {
  assert.throws(
    () => parseApartmentCsv(csv(
      row({ buildingKey: 'pilot-building', apartmentKey: 'apt-01' }),
      row({ buildingKey: 'other-building', apartmentKey: 'apt-02' }),
    )),
    (error) => /row 3/i.test(error.message) && /buildingKey/i.test(error.message),
  );
});

test('rejects invalid keys and out-of-range fields before task execution', () => {
  assert.throws(
    () => parseApartmentCsv(csv(row({ apartmentKey: 'bad key' }))),
    (error) => /row 2/i.test(error.message) && /apartmentKey/i.test(error.message),
  );
  assert.throws(
    () => parseApartmentCsv(csv(row({ floor: 'f'.repeat(33) }))),
    (error) => /row 2/i.test(error.message) && /floor/i.test(error.message),
  );
  assert.throws(
    () => parseApartmentCsv(csv(row({ addressLabel: 'x'.repeat(161) }))),
    (error) => /row 2/i.test(error.message) && /addressLabel/i.test(error.message),
  );
  assert.throws(
    () => parseApartmentCsv(csv(row({ buildingKey: '' }))),
    (error) => /row 2/i.test(error.message) && /buildingKey/i.test(error.message),
  );
});

test('enforces the 1 to 200 apartment row bounds', () => {
  assert.throws(
    () => parseApartmentCsv(`${HEADER}\n`),
    (error) => /apartment/i.test(error.message),
  );
  assert.throws(
    () => parseApartmentCsv(csv(...Array.from({ length: 201 }, (_, index) => (
      row({ apartmentKey: `apt-${index}` })
    )))),
    (error) => /200/.test(error.message),
  );

  const max = parseApartmentCsv(csv(...Array.from({ length: 200 }, (_, index) => (
    row({ apartmentKey: `apt-${index}` })
  ))));
  assert.equal(max.rows.length, 200);
});

test('builds normalized provisioning input from the CSV row', () => {
  const parsed = parseApartmentCsv(csv(
    ' pilot-building , apt-01 , 1 ,"Example entrance, apartment 01",',
  ));
  assert.deepEqual(parsed.provisionInput, {
    buildingKey: 'pilot-building',
    apartments: [{
      key: 'apt-01',
      floor: '1',
      addressLabel: 'Example entrance, apartment 01',
    }],
  });
});

function fakeRunner({ provisionResult = "{created:{buildings:1,apartments:2},existing:{buildings:0,apartments:0}}", planResults = [] } = {}) {
  const calls = [];
  const queue = [...planResults];
  const runTask = async (task, input) => {
    calls.push({ task, input });
    if (task === 'operatorProvision') return provisionResult;
    if (task === 'operatorPlan') {
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next ?? "{outcome:'stored'}";
    }
    throw new Error(`unexpected task ${task}`);
  };
  return { calls, runTask };
}

test('pre-task validation failures never call the task runner', async () => {
  let calls = 0;
  const runTask = async () => {
    calls += 1;
    return '';
  };
  await assert.rejects(provisionApartmentsFromCsv(csv(
    row({ apartmentKey: 'apt-01' }),
    row({ apartmentKey: 'apt-01' }),
  ), { runTask }), /apartmentKey/);
  assert.equal(calls, 0);
});

test('provisions first, then uploads plans only for non-empty file ids', async () => {
  const { calls, runTask } = fakeRunner({
    planResults: ["{outcome:'stored'}", "{outcome:'replaced'}"],
  });
  const logs = [];
  await provisionApartmentsFromCsv(csv(
    row({ apartmentKey: 'apt-01', planFileId: '  FILE_ID_1  ' }),
    row({ apartmentKey: 'apt-02', planFileId: '' }),
    row({ apartmentKey: 'apt-03', planFileId: '   ' }),
    row({ apartmentKey: 'apt-04', planFileId: 'FILE_ID_4' }),
  ), { runTask, log: (line) => logs.push(line) });

  assert.deepEqual(calls.map((call) => call.task), [
    'operatorProvision',
    'operatorPlan',
    'operatorPlan',
  ]);
  assert.equal(calls[0].input.apartments.length, 4);
  assert.deepEqual(calls[1].input, {
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-01',
    fileId: 'FILE_ID_1',
  });
  assert.deepEqual(calls[2].input, {
    buildingKey: 'pilot-building',
    apartmentKey: 'apt-04',
    fileId: 'FILE_ID_4',
  });
  assert.match(logs[0], /operatorProvision/);
  assert.deepEqual(logs.slice(1), ['apt-01: stored', 'apt-04: replaced']);
});

test('does not upload plans when provisioning fails', async () => {
  const calls = [];
  const runTask = async (task) => {
    calls.push(task);
    throw new Error('operatorProvision failed: PROVISIONING_CONFLICT at apartments[0].floor');
  };
  await assert.rejects(
    provisionApartmentsFromCsv(csv(row({ planFileId: 'FILE_ID_1' })), { runTask, log: () => {} }),
    /PROVISIONING_CONFLICT/,
  );
  assert.deepEqual(calls, ['operatorProvision']);
});

test('reports the CSV row and planFileId field when a plan upload fails', async () => {
  const { calls, runTask } = fakeRunner({
    planResults: ["{outcome:'stored'}", new Error('operatorPlan failed: PLAN_UNAVAILABLE')],
  });
  await assert.rejects(
    provisionApartmentsFromCsv(csv(
      row({ apartmentKey: 'apt-01', planFileId: 'FILE_ID_1' }),
      row({ apartmentKey: 'apt-02', planFileId: 'FILE_ID_2' }),
      row({ apartmentKey: 'apt-03', planFileId: 'FILE_ID_3' }),
    ), { runTask, log: () => {} }),
    (error) => error.row === 3
      && error.field === 'planFileId'
      && /Row 3/.test(error.message)
      && /planFileId/.test(error.message)
      && /apt-02/.test(error.message)
      && /PLAN_UNAVAILABLE/.test(error.message),
  );
  assert.deepEqual(calls.map((call) => call.task), [
    'operatorProvision',
    'operatorPlan',
    'operatorPlan',
  ]);
});

#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import { OperatorError } from '../tgcloud/lib/domain/operator-error.js';
import { validateProvisioningInput } from '../tgcloud/lib/domain/provisioning.js';

const HEADER = ['buildingKey', 'apartmentKey', 'floor', 'addressLabel', 'planFileId'];
const LANGUAGE_COLUMNS = [
  ['addressLabelDe', 'de'],
  ['addressLabelEn', 'en'],
  ['addressLabelRu', 'ru'],
  ['addressLabelUk', 'uk'],
  ['addressLabelTr', 'tr'],
  ['addressLabelAr', 'ar'],
];
const EXTENDED_HEADER = [...HEADER, ...LANGUAGE_COLUMNS.map(([column]) => column)];

function headerMatches(actual, expected) {
  return actual.length === expected.length
    && actual.every((name, index) => name === expected[index]);
}

function csvError(rowNumber, field, message) {
  const error = new Error(`Row ${rowNumber}: ${field ? `${field} ` : ''}${message}`);
  error.row = rowNumber;
  error.field = field || null;
  return error;
}

export function parseCsv(text) {
  const source = text.replace(/^\uFEFF/, '');
  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  let afterQuote = false;
  let line = 1;
  let recordStartLine = 1;

  const finishField = () => {
    record.push(field);
    field = '';
    afterQuote = false;
  };
  const finishRecord = () => {
    finishField();
    records.push({ rowNumber: recordStartLine, fields: record });
    record = [];
  };

  for (let index = 0; index < source.length;) {
    const char = source[index];
    const next = source[index + 1];

    if (inQuotes) {
      if (char === '"') {
        if (next === '"') {
          field += '"';
          index += 2;
        } else {
          inQuotes = false;
          afterQuote = true;
          index += 1;
        }
      } else {
        if (char === '\n') line += 1;
        field += char;
        index += 1;
      }
      continue;
    }

    if (afterQuote) {
      if (char === ',') {
        finishField();
        index += 1;
      } else if (char === '\r' || char === '\n') {
        if (char === '\r' && next === '\n') index += 1;
        finishRecord();
        index += 1;
        line += 1;
        recordStartLine = line;
      } else {
        throw csvError(recordStartLine, null, 'unexpected character after closing quote');
      }
      continue;
    }

    if (char === '"') {
      if (field !== '') {
        throw csvError(recordStartLine, null, 'quote inside an unquoted field');
      }
      inQuotes = true;
      index += 1;
    } else if (char === ',') {
      finishField();
      index += 1;
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && next === '\n') index += 1;
      finishRecord();
      index += 1;
      line += 1;
      recordStartLine = line;
    } else {
      field += char;
      index += 1;
    }
  }

  if (inQuotes) {
    throw csvError(recordStartLine, null, 'unterminated quoted field');
  }
  if (record.length > 0 || field !== '' || afterQuote) {
    finishRecord();
  }
  return records;
}

export function parseApartmentCsv(csvText) {
  const records = parseCsv(csvText);
  if (records.length === 0) {
    throw csvError(1, 'header', `must be ${HEADER.join(',')}`);
  }

  const header = records[0].fields;
  const isExtendedHeader = headerMatches(header, EXTENDED_HEADER);
  if (!headerMatches(header, HEADER) && !isExtendedHeader) {
    throw csvError(
      1,
      'header',
      `must be ${HEADER.join(',')} or ${EXTENDED_HEADER.join(',')}`,
    );
  }
  const expectedHeader = isExtendedHeader ? EXTENDED_HEADER : HEADER;

  const dataRecords = records
    .slice(1)
    .filter(({ fields }) => !(fields.length === 1 && fields[0] === ''));
  if (dataRecords.length < 1 || dataRecords.length > 200) {
    throw csvError(1, 'apartments', `expected 1 to 200 rows, found ${dataRecords.length}`);
  }

  const rows = dataRecords.map(({ rowNumber, fields }) => {
    if (fields.length !== expectedHeader.length) {
      const missingIndex = Math.min(fields.length, expectedHeader.length - 1);
      const field = fields.length < expectedHeader.length
        ? expectedHeader[missingIndex]
        : expectedHeader.at(-1);
      throw csvError(
        rowNumber,
        field,
        `expected ${expectedHeader.length} columns, found ${fields.length}`,
      );
    }
    const item = {
      rowNumber,
      buildingKey: fields[0].trim(),
      key: fields[1].trim(),
      floor: fields[2],
      addressLabel: fields[3],
      planFileId: fields[4].trim(),
    };
    if (isExtendedHeader) {
      const addressLabels = {};
      for (const [offset, [column, language]] of LANGUAGE_COLUMNS.entries()) {
        const value = fields[HEADER.length + offset];
        if (value.trim() !== '') addressLabels[language] = value;
      }
      if (Object.keys(addressLabels).length > 0) item.addressLabels = addressLabels;
    }
    return item;
  });

  const buildingKey = rows[0].buildingKey;
  if (buildingKey === '') {
    throw csvError(rows[0].rowNumber, 'buildingKey', 'is required');
  }
  const seenKeys = new Set();
  for (const item of rows) {
    if (item.buildingKey === '') {
      throw csvError(item.rowNumber, 'buildingKey', 'is required');
    }
    if (item.buildingKey !== buildingKey) {
      throw csvError(item.rowNumber, 'buildingKey', `must match ${buildingKey}`);
    }
    if (seenKeys.has(item.key)) {
      throw csvError(item.rowNumber, 'apartmentKey', `duplicates ${item.key}`);
    }
    seenKeys.add(item.key);
  }

  const provisionInput = {
    buildingKey,
    apartments: rows.map((item) => {
      const apartment = {
        key: item.key,
        floor: item.floor,
        addressLabel: item.addressLabel,
      };
      if (item.addressLabels) apartment.addressLabels = item.addressLabels;
      return apartment;
    }),
  };

  let normalizedInput;
  try {
    normalizedInput = validateProvisioningInput(provisionInput);
  } catch (error) {
    if (!(error instanceof OperatorError)) throw error;
    const field = error.field || '';
    const match = /^apartments\[(\d+)\]\.(key|floor|addressLabel|addressLabels)(?:\.([a-z]{2}))?$/.exec(field);
    if (match) {
      const languageColumn = match[2]
        ? LANGUAGE_COLUMNS.find(([, language]) => language === match[3])?.[0]
        : null;
      const fieldName = match[2] === 'key'
        ? 'apartmentKey'
        : languageColumn ?? match[2];
      throw csvError(rows[Number(match[1])].rowNumber, fieldName, 'is invalid');
    }
    if (field === 'buildingKey') {
      throw csvError(rows[0].rowNumber, 'buildingKey', 'is invalid');
    }
    throw csvError(rows[0].rowNumber, null, 'contains invalid provisioning input');
  }

  return { buildingKey, rows, provisionInput: normalizedInput };
}

function planOutcome(result) {
  const text = String(result).trim();
  const match = /outcome:\s*['"]([a-z_]+)['"]/.exec(text);
  return match ? match[1] : text;
}

function stripAnsi(value) {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

export function runTgcloudTask(taskName, input) {
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawnSync(
    npx,
    ['tgcloud', 'run', `tasks/${taskName}`, JSON.stringify(input)],
    { encoding: 'utf8' },
  );
  if (child.error) {
    throw new Error(`${taskName} failed: ${child.error.message}`);
  }
  if (child.status !== 0) {
    const output = stripAnsi(`${child.stdout || ''}\n${child.stderr || ''}`)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const hint = output.findLast((line) => line.startsWith('✗')) || output.at(-1);
    throw new Error(`${taskName} failed: ${hint || `exit code ${child.status}`}`);
  }
  const lines = stripAnsi(child.stdout || '').split(/\r?\n/);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index].startsWith('< ')) {
      return lines[index].slice(2).replace(/\s{2}\d+ms\s*$/, '').trim();
    }
  }
  return '';
}

export async function provisionApartmentsFromCsv(
  csvText,
  { runTask = runTgcloudTask, log = console.log } = {},
) {
  const { buildingKey, rows, provisionInput } = parseApartmentCsv(csvText);
  const provisionResult = await runTask('operatorProvision', provisionInput);
  log(`operatorProvision: ${provisionResult}`);

  for (const item of rows) {
    if (!item.planFileId) continue;
    let result;
    try {
      result = await runTask('operatorPlan', {
        buildingKey,
        apartmentKey: item.key,
        fileId: item.planFileId,
      });
    } catch (error) {
      const failure = new Error(
        `Row ${item.rowNumber}: planFileId failed for ${item.key}: ${error.message}`,
        { cause: error },
      );
      failure.row = item.rowNumber;
      failure.field = 'planFileId';
      throw failure;
    }
    log(`${item.key}: ${planOutcome(result)}`);
  }
}

const isMain = process.argv[1]
  && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error('Usage: npm run provision:apartments -- <csv>');
    process.exitCode = 1;
  } else {
    try {
      const content = await readFile(csvPath, 'utf8');
      await provisionApartmentsFromCsv(content);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}

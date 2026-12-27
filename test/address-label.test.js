import test from 'node:test';
import assert from 'node:assert/strict';

import { addressLabelFor } from '../tgcloud/lib/domain/address-label.js';

test('uses a translation for the viewer language and falls back to the canonical label', () => {
  const source = {
    addressLabel: 'ground floor, entrance left door',
    addressLabels: {
      de: 'Erdgeschoss, Eingang linke Tür',
      ar: 'الطابق الأرضي، المدخل الباب الأيسر',
    },
  };

  assert.equal(addressLabelFor('en', source), 'ground floor, entrance left door');
  assert.equal(addressLabelFor('de', source), 'Erdgeschoss, Eingang linke Tür');
  assert.equal(addressLabelFor('ar', source), 'الطابق الأرضي، المدخل الباب الأيسر');
  assert.equal(addressLabelFor('tr', source), 'ground floor, entrance left door');
});

test('resolves regional viewer language codes and tolerates plain string labels', () => {
  assert.equal(
    addressLabelFor('de-DE', { addressLabel: 'Canonical', addressLabels: { de: 'Deutsch' } }),
    'Deutsch',
  );
  assert.equal(addressLabelFor('en', 'Flat 1'), 'Flat 1');
  assert.equal(addressLabelFor('en', null), '');
});

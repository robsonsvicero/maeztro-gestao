import test from 'node:test';
import assert from 'node:assert/strict';
import { createPushContent } from '../supabase/functions/_shared/pushContent.js';

test('push content stays generic unless the user opted into identifiers', () => {
  assert.deepEqual(createPushContent('students.churn_risk', false, 'Aluno: Ana'), {
    title: 'Maeztro',
    body: 'Você tem um novo aviso',
    url: '/login?next=%2FAutomations',
  });
});

test('identifier previews use only the explicit safe label and remove line breaks', () => {
  assert.equal(
    createPushContent('students.churn_risk', true, 'Aluno:\n Ana').body,
    'Aluno: Ana',
  );
});

test('identifier mode falls back to a safe rule label when no entity label is available', () => {
  assert.equal(
    createPushContent('finance.payment_received', true, '').body,
    'Financeiro: recebimento',
  );
  assert.equal(
    createPushContent('unknown.rule', true, '').body,
    'Você tem um novo aviso',
  );
});

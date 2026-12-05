// Гибкие цепочки: каталог, пресеты, лимиты состава и валидатор плана /goal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

const TEST_DB = 'data/test-staff-chain.db';
for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { validateStaffSelection, validatePlan, getAccountStaff, setAccountStaff, getClientStaff, setClientStaff, STAFF_LIMITS } = await import('../src/staff.ts');

test('состав: дефолт — SEO-пресет, три проверенных исполнителя', () => {
  const s = getAccountStaff(1);
  assert.equal(s.preset_id, 'seo');
  assert.deepEqual(s.enabled, ['analyze', 'cluster', 'brief']);
});

test('состав: неизвестный и недоступный копирайтер отклоняются', () => {
  assert.equal(validateStaffSelection(['copywriter']).ok, false);
  assert.equal(validateStaffSelection(['brief', 'nope']).ok, false);
  assert.equal(validateStaffSelection(['brief']).ok, true);
});

test('план: выключенный исполнитель отклоняется, дубли схлопываются', () => {
  const r = validatePlan([{ employee: 'brief', arg: 'тема' }, { employee: 'analyze', arg: 'https://example.ru' }], ['brief']);
  assert.equal(r.ok, false);
  assert.deepEqual(r.plan.map((p) => p.employee), ['brief']);
  const full = validatePlan([{ employee: 'analyze', arg: 'https://example.ru' }, { employee: 'cluster', arg: 'ключи' }, { employee: 'brief', arg: 'тема' }, { employee: 'smm', arg: 'посты' }, { employee: 'brief', arg: 'тема' }], ['analyze', 'cluster', 'brief', 'smm']);
  assert.equal(full.ok, true);
  assert.equal(full.plan.length, STAFF_LIMITS.maxChain);
});

test('план: SMM проходит в цепочке, оценка времени и токенов считается', () => {
  const r = validatePlan([{ employee: 'smm', arg: 'контент-план' }, { employee: 'brief', arg: 'тема' }], ['smm', 'brief']);
  assert.equal(r.ok, true);
  assert.ok(r.estimate.seconds > 0);
  assert.ok(r.estimate.tokens > 0);
});

test('настройки: состав клиента наследует аккаунт и изолирован между аккаунтами', () => {
  setAccountStaff(1, 'social', ['smm', 'brief']);
  setAccountStaff(2, 'seo', ['analyze', 'cluster', 'brief']);
  assert.deepEqual(getClientStaff(1, 10).enabled, ['smm', 'brief']);
  setClientStaff(1, 10, 'content', ['brief', 'smm']);
  assert.deepEqual(getClientStaff(1, 10).enabled, ['brief', 'smm']);
  assert.deepEqual(getClientStaff(2, 10).enabled, ['analyze', 'cluster', 'brief']);
});

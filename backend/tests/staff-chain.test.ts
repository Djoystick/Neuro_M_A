// Гибкие цепочки: каталог, пресеты, лимиты состава и валидатор плана /goal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

const TEST_DB = 'data/test-staff-chain.db';
for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
const { validateStaffSelection, validatePlan, getAccountStaff, setAccountStaff, getClientStaff, setClientStaff, STAFF_LIMITS, STAFF_PRESETS, applyPresetChain } = await import('../src/staff.ts');

test('состав: дефолт — SEO-пресет, три проверенных исполнителя', () => {
  const s = getAccountStaff(1);
  assert.equal(s.preset_id, 'seo');
  assert.deepEqual(s.enabled, ['analyze', 'cluster', 'brief']);
});

test('состав: копирайтер доступен как платный сотрудник, неизвестные отклоняются', () => {
  assert.equal(validateStaffSelection(['copywriter']).ok, true);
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

test('план: копирайтер встаёт после брифёра, зависимость вставляется кодом', () => {
  const r = validatePlan([{ employee: 'copywriter', arg: 'текст страницы' }], ['brief', 'copywriter']);
  assert.equal(r.ok, true);
  assert.deepEqual(r.plan.map((p) => p.employee), ['brief', 'copywriter']);
  assert.ok(r.estimate.seconds >= 210);
});

test('план: SMM проходит в цепочке, оценка времени и токенов считается', () => {
  const r = validatePlan([{ employee: 'smm', arg: 'контент-план' }, { employee: 'brief', arg: 'тема' }], ['smm', 'brief']);
  assert.equal(r.ok, true);
  assert.ok(r.estimate.seconds > 0);
  assert.ok(r.estimate.tokens > 0);
});

test('пресеты v2: нет двух пресетов с одинаковым набором и цепочкой', () => {
  const seen = new Set<string>();
  for (const p of STAFF_PRESETS) {
    const key = [...p.enabled].sort().join('+') + '|' + p.chain.join('>');
    assert.equal(seen.has(key), false, `пресет ${p.id} дублирует другой пресет`);
    seen.add(key);
    assert.ok(p.deliverable.length > 10 && p.manager_hint.length > 20 && p.goal_example.length > 5, `пресет ${p.id}: воркфлоу описан полностью`);
    assert.deepEqual([...p.chain].sort(), [...p.enabled].sort(), `пресет ${p.id}: цепочка покрывает ровно включённых`);
  }
  assert.equal(STAFF_PRESETS.length, 14, 'пул пресетов под доступные роли — 14 воркфлоу');
  const chains = new Set(STAFF_PRESETS.map((p) => p.chain.join('>')));
  for (const c of ['analyze', 'cluster', 'brief', 'smm', 'analyze>cluster', 'brief>smm', 'cluster>smm', 'brief>copywriter', 'analyze>cluster>brief>copywriter']) assert.ok(chains.has(c), `нет цепочки ${c}`);
  const social = STAFF_PRESETS.find((p) => p.id === 'social')!;
  const content = STAFF_PRESETS.find((p) => p.id === 'content')!;
  assert.deepEqual(social.enabled, ['smm']);
  assert.notDeepEqual(social.enabled, content.enabled);
});

test('пресет: план переупорядочивается под шаблон и режется по воркфлоу', () => {
  const plan = [{ employee: 'smm', arg: 'посты' }, { employee: 'brief', arg: 'тз' }, { employee: 'cluster', arg: 'ключи' }];
  assert.deepEqual(applyPresetChain(plan, 'content').map((s) => s.employee), ['cluster', 'brief', 'smm']);
  assert.deepEqual(applyPresetChain(plan, 'social').map((s) => s.employee), ['smm']);
  assert.deepEqual(applyPresetChain(plan, 'topics-social').map((s) => s.employee), ['cluster', 'smm']);
  assert.deepEqual(applyPresetChain(plan, 'article').map((s) => s.employee), ['brief', 'smm']);
  assert.deepEqual(applyPresetChain(plan, 'express').map((s) => s.employee), []);
  assert.deepEqual(applyPresetChain(plan, 'unknown-preset'), plan);
});

test('настройки: состав клиента наследует аккаунт и изолирован между аккаунтами', () => {
  setAccountStaff(1, 'social', ['smm', 'brief']);
  setAccountStaff(2, 'seo', ['analyze', 'cluster', 'brief']);
  assert.deepEqual(getClientStaff(1, 10).enabled, ['smm', 'brief']);
  setClientStaff(1, 10, 'content', ['brief', 'smm']);
  assert.deepEqual(getClientStaff(1, 10).enabled, ['brief', 'smm']);
  assert.deepEqual(getClientStaff(2, 10).enabled, ['analyze', 'cluster', 'brief']);
});

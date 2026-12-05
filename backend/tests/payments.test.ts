// Оплата Stars 0.9.9: каталог, payload, entitlement и автопоявление в составе.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

const TEST_DB = 'data/test-payments.db';
for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
process.env.LEAD_BOT_TOKEN = 'test-token';
const { shopProduct, shopPayload, parseShopPayload, activateShopPayment, createShopInvoiceLink, SHOP_STARS } = await import('../src/payments.ts');
const { hasEntitlement, listEntitlements } = await import('../src/access.ts');
const { getAccountStaff } = await import('../src/staff.ts');

test('каталог: цены Stars фиксированы', () => {
  assert.equal(SHOP_STARS.employee, 950);
  assert.equal(SHOP_STARS.team, 2450);
  assert.equal(shopProduct('copywriter')?.stars, 950);
  assert.equal(shopProduct('team')?.stars, 2450);
  assert.equal(shopProduct('analyze'), null);
  assert.equal(shopProduct('nope'), null);
});

test('payload: roundtrip team и сотрудника', () => {
  const p = shopPayload(7, 123, 'employee', 'cluster');
  assert.deepEqual(parseShopPayload(p), { accountId: 7, userId: 123, kind: 'employee', employeeId: 'cluster' });
  assert.equal(parseShopPayload('shop:bad'), null);
});

test('оплата сотрудника: entitlement и автопоявление в Штате', async () => {
  assert.equal(hasEntitlement(1, 555, 'cluster'), false);
  const res = await activateShopPayment(shopPayload(1, 555, 'employee', 'cluster'), 'charge-1');
  assert.equal(res.title, 'Кластеризатор');
  assert.ok(res.expires_at > Date.now());
  assert.equal(hasEntitlement(1, 555, 'cluster'), true);
  assert.equal(hasEntitlement(1, 555, 'smm'), false);
  assert.ok(getAccountStaff(1).enabled.includes('cluster'));
  assert.equal(listEntitlements(1).length, 1);
});

test('оплата Команды: все paid в составе', async () => {
  const res = await activateShopPayment(shopPayload(2, 777, 'team', null), 'charge-2');
  assert.equal(res.title, 'Команда');
  const enabled = getAccountStaff(2).enabled;
  assert.ok(enabled.includes('copywriter'));
  assert.ok(enabled.includes('cluster'));
  assert.ok(enabled.includes('smm'));
  assert.equal(hasEntitlement(2, 777, 'copywriter'), true);
});

test('invoice: ссылка создаётся через createInvoiceLink', async () => {
  const origFetch = globalThis.fetch;
  (globalThis as any).fetch = async () => ({ json: async () => ({ ok: true, result: 'https://t.me/$invoice-link' }) });
  try {
    const inv = await createShopInvoiceLink(1, 555, 'smm');
    assert.equal(inv.invoice_link, 'https://t.me/$invoice-link');
    assert.equal(inv.stars, 950);
  } finally { (globalThis as any).fetch = origFetch; }
});

// Оплата Stars 0.9.9: каталог, payload, entitlement и автопоявление в составе.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';

const TEST_DB = 'data/test-payments.db';
for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(TEST_DB + suffix, { force: true });
process.env.APP_DB_PATH = TEST_DB;
process.env.LEAD_BOT_TOKEN = 'test-token';
const { shopProduct, shopPayload, parseShopPayload, activateShopPayment, createShopInvoiceLink, SHOP_STARS, shopStarsFor, validateShopPayment, revokeShopPayment } = await import('../src/payments.ts');
const { ownerId } = await import('../src/access.ts');
const { hasEntitlement, listEntitlements, grantTrial, hasUsedTrial } = await import('../src/access.ts');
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

test('тестовая цена 1 Star: только владельцу и только при OWNER_TEST_BUY=1', () => {
  const owner = ownerId();
  delete process.env.OWNER_TEST_BUY;
  assert.equal(shopStarsFor(SHOP_STARS.employee, owner), SHOP_STARS.employee);
  process.env.OWNER_TEST_BUY = '1';
  try {
    assert.equal(shopStarsFor(SHOP_STARS.employee, owner), 1);
    assert.equal(shopStarsFor(SHOP_STARS.team, owner), 1);
    assert.equal(shopStarsFor(SHOP_STARS.employee, owner + 1), SHOP_STARS.employee, 'чужим тестовая цена не достаётся');
    const p = shopPayload(1, owner, 'employee', 'smm');
    assert.equal(validateShopPayment(p, 1, 'XTR', owner).stars, 1, 'оплата 1 Star владельцем принимается');
    assert.equal(validateShopPayment(p, SHOP_STARS.employee, 'XTR', owner).stars, SHOP_STARS.employee, 'полная цена тоже принимается');
    assert.throws(() => validateShopPayment(p, 5, 'XTR', owner), /Сумма оплаты/, 'произвольная сумма отклоняется');
  } finally {
    delete process.env.OWNER_TEST_BUY;
  }
});

test('validateShopPayment: отклоняет чужую сумму, валюту и плательщика', () => {
  const p = shopPayload(3, 111, 'employee', 'cluster');
  assert.throws(() => validateShopPayment(p, 900, 'XTR', 111), /Сумма оплаты/);
  assert.throws(() => validateShopPayment(p, 950, 'RUB', 111), /Валюта оплаты/);
  assert.throws(() => validateShopPayment(p, 950, 'XTR', 999), /Плательщик/);
  assert.equal(validateShopPayment(p, 950, 'XTR', 111).stars, 950);
});

test('повторная доставка successful_payment: тот же charge_id — один entitlement', async () => {
  const payload = shopPayload(4, 222, 'employee', 'cluster');
  const pay = { amount: 950, currency: 'XTR', payerId: 222 };
  const r1 = await activateShopPayment(payload, 'charge-dup', pay);
  const r2 = await activateShopPayment(payload, 'charge-dup', pay);
  assert.equal(r1.expires_at, r2.expires_at);
  assert.equal(listEntitlements(4).filter((e) => e.telegram_payment_charge_id === 'charge-dup').length, 1);
  assert.equal(hasEntitlement(4, 222, 'cluster'), true);
});

test('продление: вторая оплата другим charge_id продлевает, а не дублирует', async () => {
  const payload = shopPayload(5, 333, 'employee', 'smm');
  const r1 = await activateShopPayment(payload, 'charge-ext-1', { amount: 950, currency: 'XTR', payerId: 333 });
  const r2 = await activateShopPayment(payload, 'charge-ext-2', { amount: 950, currency: 'XTR', payerId: 333 });
  assert.ok(r2.expires_at > r1.expires_at);
  assert.equal(listEntitlements(5).filter((e) => e.status === 'active').length, 1);
});

test('возврат: revoke отзывает entitlement и убирает платного из состава', async () => {
  const payload = shopPayload(6, 444, 'employee', 'cluster');
  await activateShopPayment(payload, 'charge-ref-1', { amount: 950, currency: 'XTR', payerId: 444 });
  assert.equal(hasEntitlement(6, 444, 'cluster'), true);
  assert.ok(getAccountStaff(6).enabled.includes('cluster'));
  const revoked = revokeShopPayment('charge-ref-1');
  assert.equal(revoked?.title, 'Кластеризатор');
  assert.equal(hasEntitlement(6, 444, 'cluster'), false);
  assert.ok(!getAccountStaff(6).enabled.includes('cluster'));
  assert.equal(revokeShopPayment('charge-unknown'), null);
});

test('пробный период: 7 дней, один раз на аккаунт, открывает paid', () => {
  assert.equal(hasUsedTrial(7), false);
  const t = grantTrial(7, 555);
  assert.ok(t);
  assert.ok((t?.expires_at ?? 0) - (t?.starts_at ?? 0) === 7 * 24 * 60 * 60 * 1000);
  assert.equal(hasEntitlement(7, 555, 'cluster'), true);
  assert.equal(hasEntitlement(7, 555, 'copywriter'), true);
  assert.equal(grantTrial(7, 555), null);
  assert.equal(hasUsedTrial(7), true);
});

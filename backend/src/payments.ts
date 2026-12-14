// Оплата Stars (0.9.9): invoice XTR → pre_checkout → successful_payment → entitlement + состав.
// Цены Stars: $19 = 950, $49 = 2450 (1 Star ≈ $0.02). USD — только для витрины.
import { grantEntitlement, recordPayment, revokeEntitlementByChargeId, listEntitlements, ownerId } from "./access.ts";
import { getAccountStaff, setAccountStaff, STAFF_CATALOG } from "./staff.ts";

export const SHOP_STARS = { employee: 950, team: 2450 } as const;

export interface ShopInvoice { kind: "team" | "employee"; employee_id: string | null; title: string; price_usd: number; stars: number; invoice_link: string; }

export function shopProduct(productId: string): { kind: "team" | "employee"; employee_id: string | null; title: string; price_usd: number; stars: number } | null {
  if (productId === "team") return { kind: "team", employee_id: null, title: "Команда", price_usd: 49, stars: SHOP_STARS.team };
  const role = STAFF_CATALOG.find((r) => r.id === productId && r.tier === "paid" && r.available);
  if (!role) return null;
  return { kind: "employee", employee_id: role.id, title: role.title, price_usd: 19, stars: SHOP_STARS.employee };
}

/**
 * Цена в Stars для конкретного плательщика. Тестовая цена 1 Star действует только
 * на владельца и только при OWNER_TEST_BUY=1 — чтобы проверить оплату, не тратя 950 Stars.
 */
export function shopStarsFor(productStars: number, userId: number): number {
  return process.env.OWNER_TEST_BUY === "1" && userId === ownerId() ? 1 : productStars;
}

export function shopPayload(accountId: number, userId: number, kind: "team" | "employee", employeeId: string | null): string {
  return `shop:${accountId}:${userId}:${kind}:${employeeId ?? ""}`;
}

export function parseShopPayload(payload: string): { accountId: number; userId: number; kind: "team" | "employee"; employeeId: string | null } | null {
  const parts = payload.split(":");
  if (parts.length !== 5 || parts[0] !== "shop") return null;
  const accountId = Number(parts[1]);
  const userId = Number(parts[2]);
  const kind = parts[3] as "team" | "employee";
  if (!Number.isFinite(accountId) || !Number.isFinite(userId) || (kind !== "team" && kind !== "employee")) return null;
  return { accountId, userId, kind, employeeId: parts[4] || null };
}

export async function createShopInvoiceLink(accountId: number, userId: number, productId: string): Promise<ShopInvoice> {
  const product = shopProduct(productId);
  if (!product) throw new Error("Товар не найден");
  const token = process.env.LEAD_BOT_TOKEN ?? "";
  if (!token) throw new Error("LEAD_BOT_TOKEN не задан");
  const stars = shopStarsFor(product.stars, userId);
  const title = product.kind === "team" ? "Подписка «Команда» — 1 месяц" : `Сотрудник «${product.title}» — 1 месяц`;
  const description = product.kind === "team" ? "Все платные сотрудники: Копирайтер, Кластеризатор, SMM-контент. На месяц." : `${product.title}: подписка на месяц. После оплаты сотрудник появится в Штате.`;
  const res = await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, description, payload: shopPayload(accountId, userId, product.kind, product.employee_id), provider_token: "", currency: "XTR", prices: [{ label: title, amount: stars }] }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json() as { ok?: boolean; result?: string; description?: string };
  if (!data.ok || !data.result) throw new Error(`createInvoiceLink: ${data.description ?? "неизвестная ошибка"}`);
  return { ...product, stars, invoice_link: data.result };
}

export interface ShopPaymentInfo { amount: number; currency: string; payerId: number; providerChargeId?: string | null; }

export function validateShopPayment(payload: string, amount: number, currency: string, payerId: number): { accountId: number; userId: number; kind: "team" | "employee"; employeeId: string | null; stars: number } {
  const parsed = parseShopPayload(payload);
  if (!parsed) throw new Error("Неизвестный payload оплаты");
  if (parsed.userId !== payerId) throw new Error("Плательщик не совпадает с получателем подписки");
  if (currency !== "XTR") throw new Error(`Валюта оплаты не XTR: ${currency}`);
  const product = shopProduct(parsed.kind === "team" ? "team" : parsed.employeeId ?? "");
  if (!product || product.kind !== parsed.kind) throw new Error("Товар из payload не найден в каталоге");
  const expected = new Set([product.stars, shopStarsFor(product.stars, payerId)]);
  if (!expected.has(amount)) throw new Error(`Сумма оплаты ${amount} не совпадает с ценой ${product.stars} Stars`);
  return { ...parsed, stars: amount };
}

export async function activateShopPayment(payload: string, chargeId: string, payment?: ShopPaymentInfo): Promise<{ title: string; expires_at: number }> {
  const parsed = parseShopPayload(payload);
  if (!parsed) throw new Error("Неизвестный payload оплаты");
  if (payment) {
    validateShopPayment(payload, payment.amount, payment.currency, payment.payerId);
    const fresh = recordPayment({ accountId: parsed.accountId, userId: parsed.userId, kind: parsed.kind, employeeId: parsed.employeeId, amount: payment.amount, currency: payment.currency, telegramChargeId: chargeId, providerChargeId: payment.providerChargeId ?? null, payload });
    if (!fresh) {
      const existing = listEntitlements(parsed.accountId).find((e) => e.telegram_payment_charge_id === chargeId);
      if (existing) { const title = parsed.kind === "team" ? "Команда" : STAFF_CATALOG.find((r) => r.id === parsed.employeeId)?.title ?? "Сотрудник"; return { title, expires_at: existing.expires_at }; }
      throw new Error("Платёж уже обработан, entitlement не найден");
    }
  }
  const ent = grantEntitlement(parsed.accountId, parsed.userId, parsed.kind, parsed.employeeId, 1, chargeId);
  const current = getAccountStaff(parsed.accountId);
  const toAdd = parsed.kind === "team" ? STAFF_CATALOG.filter((r) => r.tier === "paid" && r.available).map((r) => r.id) : parsed.employeeId ? [parsed.employeeId] : [];
  const enabled = [...current.enabled];
  for (const id of toAdd) if (!enabled.includes(id)) enabled.push(id);
  if (enabled.length !== current.enabled.length) setAccountStaff(parsed.accountId, current.preset_id, enabled);
  const title = parsed.kind === "team" ? "Команда" : STAFF_CATALOG.find((r) => r.id === parsed.employeeId)?.title ?? "Сотрудник";
  return { title, expires_at: ent.expires_at };
}

export function revokeShopPayment(chargeId: string): { title: string; accountId: number } | null {
  const ent = revokeEntitlementByChargeId(chargeId);
  if (!ent) return null;
  const current = getAccountStaff(ent.account_id);
  const paidIds = STAFF_CATALOG.filter((r) => r.tier === "paid" && r.available).map((r) => r.id);
  const stillEntitled = listEntitlements(ent.account_id).some((e) => e.status === "active" && e.expires_at > Date.now());
  if (!stillEntitled) {
    const enabled = current.enabled.filter((id) => !paidIds.includes(id));
    if (enabled.length !== current.enabled.length) { try { setAccountStaff(ent.account_id, current.preset_id, enabled.length ? enabled : ["analyze", "brief"]); } catch {} }
  }
  const title = ent.kind === "team" ? "Команда" : STAFF_CATALOG.find((r) => r.id === ent.employee_id)?.title ?? "Сотрудник";
  return { title, accountId: ent.account_id };
}

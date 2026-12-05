// Оплата Stars (0.9.9): invoice XTR → pre_checkout → successful_payment → entitlement + состав.
// Цены Stars: $19 = 950, $49 = 2450 (1 Star ≈ $0.02). USD — только для витрины.
import { grantEntitlement } from "./access.ts";
import { getAccountStaff, setAccountStaff, STAFF_CATALOG } from "./staff.ts";

export const SHOP_STARS = { employee: 950, team: 2450 } as const;

export interface ShopInvoice { kind: "team" | "employee"; employee_id: string | null; title: string; price_usd: number; stars: number; invoice_link: string; }

export function shopProduct(productId: string): { kind: "team" | "employee"; employee_id: string | null; title: string; price_usd: number; stars: number } | null {
  if (productId === "team") return { kind: "team", employee_id: null, title: "Команда", price_usd: 49, stars: SHOP_STARS.team };
  const role = STAFF_CATALOG.find((r) => r.id === productId && r.tier === "paid" && r.available);
  if (!role) return null;
  return { kind: "employee", employee_id: role.id, title: role.title, price_usd: 19, stars: SHOP_STARS.employee };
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
  const title = product.kind === "team" ? "Подписка «Команда» — 1 месяц" : `Сотрудник «${product.title}» — 1 месяц`;
  const description = product.kind === "team" ? "Все платные сотрудники: Копирайтер, Кластеризатор, SMM-контент. На месяц." : `${product.title}: подписка на месяц. После оплаты сотрудник появится в Штате.`;
  const res = await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, description, payload: shopPayload(accountId, userId, product.kind, product.employee_id), provider_token: "", currency: "XTR", prices: [{ label: title, amount: product.stars }] }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json() as { ok?: boolean; result?: string; description?: string };
  if (!data.ok || !data.result) throw new Error(`createInvoiceLink: ${data.description ?? "неизвестная ошибка"}`);
  return { ...product, invoice_link: data.result };
}

export async function activateShopPayment(payload: string, chargeId: string): Promise<{ title: string; expires_at: number }> {
  const parsed = parseShopPayload(payload);
  if (!parsed) throw new Error("Неизвестный payload оплаты");
  const ent = grantEntitlement(parsed.accountId, parsed.userId, parsed.kind, parsed.employeeId, 1, chargeId);
  const current = getAccountStaff(parsed.accountId);
  const toAdd = parsed.kind === "team" ? STAFF_CATALOG.filter((r) => r.tier === "paid" && r.available).map((r) => r.id) : parsed.employeeId ? [parsed.employeeId] : [];
  const enabled = [...current.enabled];
  for (const id of toAdd) if (!enabled.includes(id)) enabled.push(id);
  if (enabled.length !== current.enabled.length) setAccountStaff(parsed.accountId, current.preset_id, enabled);
  const title = parsed.kind === "team" ? "Команда" : STAFF_CATALOG.find((r) => r.id === parsed.employeeId)?.title ?? "Сотрудник";
  return { title, expires_at: ent.expires_at };
}

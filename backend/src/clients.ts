// Память клиента: досье принадлежит аккаунту и теме внутри конкретного чата.
// Ключ клиента — account_id + chat_id + thread_id: номера тем повторяются в разных группах.
import { getDb } from './db.ts';

export interface ClientDossier {
  id?: number;
  account_id?: number;
  chat_id?: number;
  thread_id?: number;
  name: string;
  business: string;
  region: string;
  site?: string;
  contacts?: string;
  smm_platforms?: string;
  smm_topics?: string;
  smm_frequency?: string;
  tone: string;
  notes?: string;
  /** Явные конкуренты: строки «метка | vk.com/… | комментарий». */
  competitors?: string;
  updated_by?: number;
  updated_at: string;
}

export interface ClientKey {
  accountId: number;
  chatId: number;
  threadId: number;
}

export const DOSSIER_LIMITS = { name: 80, business: 240, region: 120, site: 200, contacts: 120, smm_platforms: 120, smm_topics: 240, smm_frequency: 80, tone: 80, notes: 1000, competitors: 600 } as const;
export const DOSSIER_LABELS: Record<string, string> = { name: 'название', business: 'услуги', region: 'география', site: 'сайт', contacts: 'контакты', smm_platforms: 'площадки', smm_topics: 'рубрики', smm_frequency: 'частота постов', tone: 'тон', notes: 'примечания', competitors: 'конкуренты' } as const;
const DEFAULT_TONE = 'деловой, на «вы»';

type DossierFields = Omit<ClientDossier, 'id' | 'account_id' | 'chat_id' | 'thread_id' | 'updated_by' | 'updated_at'>;

function rowToDossier(r: any): ClientDossier {
  return {
    id: Number(r.id),
    account_id: Number(r.account_id),
    chat_id: Number(r.chat_id),
    thread_id: Number(r.thread_id),
    name: String(r.name ?? ''),
    business: String(r.business ?? ''),
    region: String(r.region ?? ''),
    site: r.site ?? undefined,
    contacts: r.contacts ?? undefined,
    smm_platforms: r.smm_platforms ?? undefined,
    smm_topics: r.smm_topics ?? undefined,
    smm_frequency: r.smm_frequency ?? undefined,
    tone: String(r.tone ?? ''),
    notes: r.notes ?? undefined,
    competitors: r.competitors ?? undefined,
    updated_by: r.updated_by ?? undefined,
    updated_at: String(r.updated_at),
  };
}

export function dossierCompleteness(c: Partial<ClientDossier>): { filled: number; total: number; missing: string[] } {
  const checks: Array<[string, boolean]> = [
    ['name', Boolean(c.name?.trim())],
    ['business', Boolean(c.business?.trim())],
    ['region', Boolean(c.region?.trim() && c.region.trim() !== 'не указана')],
    ['site', Boolean(c.site?.trim())],
    ['contacts', Boolean(c.contacts?.trim())],
    ['tone', Boolean(c.tone?.trim())],
    ['notes', Boolean(c.notes?.trim())],
  ];
  const missing = checks.filter(([, ok]) => !ok).map(([k]) => DOSSIER_LABELS[k] ?? k);
  return { filled: checks.length - missing.length, total: checks.length, missing };
}

export function validateDossier(input: Record<string, unknown>, existing?: ClientDossier, opts: { requireCore?: boolean } = {}): DossierFields {
  const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
  const field = (name: keyof typeof DOSSIER_LIMITS, fallback = ''): string => {
    const raw = has(name) ? String(input[name] ?? '') : String((existing as any)?.[name] ?? fallback);
    const v = raw.trim();
    const limit = DOSSIER_LIMITS[name];
    if (v.length > limit) throw new Error(`Поле «${DOSSIER_LABELS[name]}» длиннее ${limit} символов`);
    return v;
  };
  const name = field('name');
  const business = field('business');
  let region = field('region');
  if (region === 'не указана') region = '';
  const site = field('site');
  if (site && !/^(https?:\/\/)?[^\s]+\.[^\s]{2,}(\/\S*)?$/i.test(site)) throw new Error('Сайт: укажи домен или URL без пробелов');
  const contacts = field('contacts');
  const smm_platforms = field('smm_platforms');
  const smm_topics = field('smm_topics');
  const smm_frequency = field('smm_frequency');
  const competitors = field('competitors');
  let tone = field('tone', DEFAULT_TONE);
  if (!tone) tone = DEFAULT_TONE;
  const notes = field('notes');
  if (opts.requireCore) {
    if (!name) throw new Error('Название обязательно');
    if (!business) throw new Error('Укажи, чем занимается клиент');
  }
  return { name, business, region, site: site || undefined, contacts: contacts || undefined, smm_platforms: smm_platforms || undefined, smm_topics: smm_topics || undefined, smm_frequency: smm_frequency || undefined, tone, notes: notes || undefined, competitors: competitors || undefined };
}

export function listClients(accountId: number): ClientDossier[] {
  const rows = getDb().prepare('SELECT * FROM clients WHERE account_id = ? ORDER BY id').all(accountId) as any[];
  return rows.map(rowToDossier);
}

export function listAllClients(): ClientDossier[] {
  const rows = getDb().prepare('SELECT * FROM clients ORDER BY account_id, id').all() as any[];
  return rows.map(rowToDossier);
}

export function loadClients(accountId?: number): Record<string, ClientDossier> {
  const rows = accountId ? listClients(accountId) : listAllClients();
  const out: Record<string, ClientDossier> = {};
  for (const r of rows) out[`${r.chat_id}:${r.thread_id}`] = r;
  return out;
}

export function getClientByKey(key: ClientKey): ClientDossier | undefined {
  const row = getDb().prepare('SELECT * FROM clients WHERE account_id = ? AND chat_id = ? AND thread_id = ?').get(key.accountId, key.chatId, key.threadId) as any;
  return row ? rowToDossier(row) : undefined;
}

export function getClientById(accountId: number, id: number): ClientDossier | undefined {
  const row = getDb().prepare('SELECT * FROM clients WHERE account_id = ? AND id = ?').get(accountId, id) as any;
  return row ? rowToDossier(row) : undefined;
}

/** Активный клиент чата/темы: явный выбор перекрывает досье темы; без выбора — прежнее поведение. */
export function getActiveClientId(key: ClientKey): number | undefined {
  const db = getDb();
  const row = db.prepare('SELECT client_id FROM active_client WHERE account_id = ? AND chat_id = ? AND thread_id = ?').get(key.accountId, key.chatId, key.threadId) as { client_id: number } | undefined;
  if (row) return Number(row.client_id);
  if (key.threadId !== 0) {
    const dm = db.prepare('SELECT client_id FROM active_client WHERE account_id = ? AND chat_id = ? AND thread_id = 0').get(key.accountId, key.chatId) as { client_id: number } | undefined;
    if (dm) return Number(dm.client_id);
  }
  return undefined;
}

export function setActiveClient(key: ClientKey, clientId: number): void {
  const db = getDb();
  const client = db.prepare('SELECT id FROM clients WHERE id = ? AND account_id = ?').get(clientId, key.accountId) as { id: number } | undefined;
  if (!client) throw new Error('Клиент не найден в этом аккаунте');
  db.prepare('INSERT INTO active_client (account_id, chat_id, thread_id, client_id, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(account_id, chat_id, thread_id) DO UPDATE SET client_id = excluded.client_id, updated_at = excluded.updated_at').run(key.accountId, key.chatId, key.threadId, clientId, Date.now());
}

/** Контекстный клиент: явный выбор активного, иначе досье текущей темы. */
export function resolveActiveClient(key: ClientKey): ClientDossier | undefined {
  const activeId = getActiveClientId(key);
  if (activeId !== undefined) return getClientById(key.accountId, activeId);
  return getClientByKey(key);
}

export function upsertClient(key: ClientKey, dossier: DossierFields, updatedBy?: number): ClientDossier {
  const db = getDb();
  const updated_at = new Date().toISOString();
  const existing = getClientByKey(key);
  if (existing?.id) {
    db.prepare('UPDATE clients SET name = ?, business = ?, region = ?, site = ?, contacts = ?, smm_platforms = ?, smm_topics = ?, smm_frequency = ?, tone = ?, notes = ?, competitors = ?, updated_by = ?, updated_at = ? WHERE id = ?').run(dossier.name, dossier.business, dossier.region, dossier.site ?? null, dossier.contacts ?? null, dossier.smm_platforms ?? null, dossier.smm_topics ?? null, dossier.smm_frequency ?? null, dossier.tone, dossier.notes ?? null, dossier.competitors ?? null, updatedBy ?? null, updated_at, existing.id);
    return getClientById(key.accountId, existing.id)!;
  }
  const conflict = db.prepare('SELECT account_id FROM clients WHERE chat_id = ? AND thread_id = ?').get(key.chatId, key.threadId) as { account_id: number } | undefined;
  if (conflict) throw new Error('Эта тема уже привязана к другому аккаунту');
  db.prepare('INSERT INTO clients (account_id, chat_id, thread_id, name, business, region, site, contacts, smm_platforms, smm_topics, smm_frequency, tone, notes, competitors, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(key.accountId, key.chatId, key.threadId, dossier.name, dossier.business, dossier.region ?? "", dossier.site ?? "", dossier.contacts ?? "", dossier.smm_platforms ?? "", dossier.smm_topics ?? "", dossier.smm_frequency ?? "", dossier.tone, dossier.notes ?? "", dossier.competitors ?? "", updatedBy ?? null, updated_at);
  return getClientByKey(key)!;
}

export function setClient(key: ClientKey, dossier: DossierFields, updatedBy?: number): ClientDossier {
  return upsertClient(key, dossier, updatedBy);
}

export function updateClientById(accountId: number, id: number, patch: Record<string, unknown>, updatedBy?: number): ClientDossier {
  const existing = getClientById(accountId, id);
  if (!existing) throw new Error('Клиент не найден');
  const d = validateDossier(patch, existing, { requireCore: true });
  return upsertClient({ accountId, chatId: existing.chat_id!, threadId: existing.thread_id! }, d, updatedBy);
}

export function ensureDraftClient(key: ClientKey, name = 'Новый клиент', updatedBy?: number): ClientDossier {
  const existing = getClientByKey(key);
  if (existing) return existing;
  return upsertClient(key, { name: (name || 'Новый клиент').trim().slice(0, DOSSIER_LIMITS.name) || 'Новый клиент', business: '', region: '', tone: DEFAULT_TONE }, updatedBy);
}

export function getClientSite(key: ClientKey): string | undefined {
  const site = resolveActiveClient(key)?.site?.trim();
  if (!site) return undefined;
  return /^https?:\/\//i.test(site) ? site : `https://${site}`;
}

/** Строка контекста для подмешивания в user-часть промпта (пусто если досье нет). */
export function getClientContext(key: ClientKey): string {
  const c = resolveActiveClient(key);
  if (!c || (!c.name && !c.business)) return '';
  const lines = ['ДОСЬЕ КЛИЕНТА (обязательный контекст задачи — не выдумывай сверх него):'];
  if (c.name) lines.push('Клиент: ' + c.name);
  if (c.business) lines.push('Бизнес: ' + c.business);
  else lines.push('Бизнес: не указан в досье — не выдумывай услуги, цены и сроки.');
  if (c.region && c.region !== 'не указана') lines.push('География: ' + c.region);
  if (c.site) lines.push('Сайт: ' + c.site);
  if (c.contacts) lines.push('Контакты: ' + c.contacts);
  if (c.smm_platforms) lines.push('Площадки: ' + c.smm_platforms);
  if (c.smm_topics) lines.push('Рубрики: ' + c.smm_topics);
  if (c.smm_frequency) lines.push('Частота постов: ' + c.smm_frequency);
  if (c.tone) lines.push('Тон коммуникации: ' + c.tone);
  if (c.notes) lines.push('Примечания: ' + c.notes);
  if (c.competitors) lines.push('Конкуренты (досье; используйте только для конкурентного анализа, не выдавайте их сведения за факты клиента): ' + c.competitors);
  lines.push('');
  return lines.join(String.fromCharCode(10));
}

export function deleteClientById(accountId: number, id: number): boolean {
  const res = getDb().prepare('DELETE FROM clients WHERE account_id = ? AND id = ?').run(accountId, id) as any;
  return Number(res.changes ?? 0) > 0;
}

export function deleteClientByKey(key: ClientKey): boolean {
  const res = getDb().prepare('DELETE FROM clients WHERE account_id = ? AND chat_id = ? AND thread_id = ?').run(key.accountId, key.chatId, key.threadId) as any;
  return Number(res.changes ?? 0) > 0;
}

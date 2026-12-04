// Память клиента: досье на тему (=клиент). Хранилище — SQLite (A3), раньше config/clients.json + execFile.
// Синхронная запись, без гонок. Интерфейс getClientContext() сохранён.
import { getDb } from './db.ts';

export interface ClientDossier {
  name: string;
  business: string;
  region: string;
  tone: string;
  notes?: string;
  updated_at: string;
}

export function loadClients(_path?: string): Record<string, ClientDossier> {
  const rows = getDb().prepare('SELECT thread_id, name, business, region, tone, notes, updated_at FROM clients').all() as Array<{ thread_id: number; name: string; business: string; region: string; tone: string; notes: string | null; updated_at: string }>;
  const out: Record<string, ClientDossier> = {};
  for (const r of rows) {
    out[String(r.thread_id)] = { name: r.name, business: r.business, region: r.region, tone: r.tone, notes: r.notes ?? undefined, updated_at: r.updated_at };
  }
  return out;
}

export function setClient(threadId: number, dossier: Omit<ClientDossier, 'updated_at'>): void {
  const updated_at = new Date().toISOString();
  getDb().prepare('INSERT INTO clients (thread_id, name, business, region, tone, notes, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(thread_id) DO UPDATE SET name=excluded.name, business=excluded.business, region=excluded.region, tone=excluded.tone, notes=excluded.notes, updated_at=excluded.updated_at').run(threadId, dossier.name, dossier.business, dossier.region, dossier.tone, dossier.notes ?? null, updated_at);
}

export interface OnboardingSession { step: number; data: Partial<ClientDossier>; }

export function getOnboarding(threadId: number): OnboardingSession | null {
  const row = getDb().prepare('SELECT step, data FROM onboarding_sessions WHERE thread_id = ?').get(threadId) as { step: number; data: string } | undefined;
  if (!row) return null;
  try { return { step: row.step, data: JSON.parse(row.data) as Partial<ClientDossier> }; } catch { return null; }
}

export function setOnboarding(threadId: number, session: OnboardingSession | null): void {
  if (!session) { getDb().prepare('DELETE FROM onboarding_sessions WHERE thread_id = ?').run(threadId); return; }
  getDb().prepare('INSERT INTO onboarding_sessions (thread_id, step, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(thread_id) DO UPDATE SET step=excluded.step, data=excluded.data, updated_at=excluded.updated_at').run(threadId, session.step, JSON.stringify(session.data), Date.now());
}

export function getClient(threadId: number): ClientDossier | undefined {
  const row = getDb().prepare('SELECT name, business, region, tone, notes, updated_at FROM clients WHERE thread_id = ?').get(threadId) as ClientDossier | undefined;
  return row ?? undefined;
}

/** Строка контекста для подмешивания в user-часть промпта (пусто если досье нет). */
export function getClientContext(threadId: number): string {
  const c = getClient(threadId);
  if (!c) return '';
  return [
    'ДОСЬЕ КЛИЕНТА (обязательный контекст задачи — не выдумывай сверх него):',
    'Клиент: ' + c.name,
    'Бизнес: ' + c.business,
    'География: ' + c.region,
    'Тон коммуникации: ' + c.tone,
    c.notes ? 'Примечания: ' + c.notes : '',
    '',
  ].filter(Boolean).join(String.fromCharCode(10));
}

/** Удаление досье темы (из пульта). */
export function deleteClient(threadId: number): boolean {
  const res = getDb().prepare('DELETE FROM clients WHERE thread_id = ?').run(threadId);
  return Number(res.changes ?? 0) > 0;
}

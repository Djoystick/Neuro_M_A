// VK-парсинг публичных стен конкурентов (0.15.4): wall.get с сервисным токеном приложения.
// Единая точка для SMM: извлекаем ссылки на группы из явных источников, читаем последние посты,
// возвращаем компактный блок с датами и вовлечением. Без токена — пустая строка, работа не падает.
// Нюанс сервисного токена: группы.getById не резолвит vanity-имена, поэтому wall.get зовём с
// owner_id=-123 для числовых целей и domain=<имя> для экранов (проверено на проде).
const VK_API = "https://api.vk.com/method";

const VK_CACHE = new Map<string, { at: number; value: VkWallPost[] }>();
const VK_CACHE_MS = 10 * 60_000;
const VK_MAX_GROUPS = 3;
const VK_MAX_POSTS_PER_GROUP = 12;
const VK_MAX_CHARS_PER_POST = 700;

export interface VkWallPost {
  /** Цель запроса: -123 или domain:<имя>. */
  group: string;
  /** Ссылка на пост в формате vk.com/wall-123_456 — для блока источников. */
  link: string;
  /** Дата публикации (ISO-дата). */
  date: string;
  text: string;
  likes: number;
  views: number | null;
}

interface VkWallResponse {
  response?: { items?: VkWallItem[] };
  error?: { error_code: number; error_msg: string };
}

interface VkWallItem {
  id: number;
  owner_id: number;
  date: number;
  text?: string;
  marked_as_ads?: number;
  likes?: { count?: number };
  views?: { count?: number };
}

/**
 * Нормализация адреса группы: "-123" сразу; club/public123 → -123; vanity-имя → domain:<имя>.
 */
export function parseVkTarget(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^-\d+$/.test(s)) return s;
  if (/^\d+$/.test(s)) return null; // положительные id — пользователи, не конкуренты
  const m = s.match(/(?:https?:\/\/)?(?:m\.)?vk\.(?:com|ru)\/([A-Za-z0-9_.]+)|^([A-Za-z][A-Za-z0-9_.]{2,})$/i);
  if (!m) return null;
  const screen = m[1] ?? m[2];
  const id = screen.match(/^(?:club|public)(\d+)$/i);
  return id ? `-${id[1]}` : `domain:${screen}`;
}

function vkToken(): string {
  return process.env.VK_SERVICE_TOKEN?.trim() ?? "";
}

/** Последние посты публичной стены: по owner_id (-123) или domain:<имя>. */
export async function fetchVkWall(target: string, posts = VK_MAX_POSTS_PER_GROUP): Promise<VkWallPost[]> {
  const token = vkToken();
  if (!token || posts <= 0) return [];
  const key = `${target}:${posts}`;
  const hit = VK_CACHE.get(key);
  if (hit && Date.now() - hit.at < VK_CACHE_MS) return hit.value;
  const params: Record<string, string> = { access_token: token, v: process.env.VK_API_VERSION?.trim() || "5.199", count: String(posts), filter: "owner" };
  if (target.startsWith("domain:")) params.domain = target.slice("domain:".length);
  else params.owner_id = target;
  const res = await fetch(`${VK_API}/wall.get`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as VkWallResponse;
  if (data.error) {
    console.log(`[vk] wall.get ${target}: ${data.error.error_code} ${data.error.error_msg}`);
    return [];
  }
  const out: VkWallPost[] = [];
  for (const it of data.response?.items ?? []) {
    const text = (it.text ?? "").replace(/\s+/g, " ").trim();
    if (!text || it.marked_as_ads) continue;
    out.push({ group: target, link: `https://vk.com/wall${it.owner_id}_${it.id}`, date: new Date(it.date * 1000).toISOString().slice(0, 10), text: text.slice(0, VK_MAX_CHARS_PER_POST), likes: it.likes?.count ?? 0, views: it.views?.count ?? null });
  }
  VK_CACHE.set(key, { at: Date.now(), value: out });
  return out;
}

/** До VK_MAX_GROUPS источников; последовательные запросы с паузой ограничивают rate. */
export async function fetchVkCompetitors(targets: string[]): Promise<VkWallPost[]> {
  const normalized = [...new Set(targets.map(parseVkTarget).filter((t): t is string => !!t))].slice(0, VK_MAX_GROUPS);
  const result: VkWallPost[] = [];
  for (let i = 0; i < normalized.length; i++) {
    const target = normalized[i];
    try { result.push(...await fetchVkWall(target)); }
    catch (e) { console.log(`[vk] ${target}: ${(e as Error).message}`); }
    if (i + 1 < normalized.length) {
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 350);
      await promise;
    }
  }
  return result;
}

/** Компактный блок ВК-КОНКУРЕНТЫ для промпта SMM. */
export function formatVkCompetitors(posts: VkWallPost[]): string {
  if (!posts.length) return "";
  const lines = ["ВК-КОНКУРЕНТЫ (публичные посты реальных сообществ; изучи темы, форматы и вовлечение, не копируй формулировки; отметь даты/источники в анализе):"];
  for (const p of posts) {
    const stats = [`👍 ${p.likes}`, p.views ? `👁 ${p.views}` : "", p.date].filter(Boolean).join(" · ");
    lines.push(`- [${p.link}] (${stats}): ${p.text}`);
  }
  return lines.join("\n");
}

/** VK-ссылки из текста: vk.com/<имя>, club123, public123. */
export function extractVkTargets(texts: Array<string | undefined | null>): string[] {
  const out: string[] = [];
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(/(?:https?:\/\/)?(?:m\.)?vk\.com\/([A-Za-z0-9_.]+)|\b(club\d+|public\d+)\b/gi)) {
      const v = (m[1] ?? m[2] ?? "").replace(/[,;]+$/, "");
      if (v && !out.includes(v)) out.push(v);
    }
  }
  return out;
}

/**
 * Явные конкуренты: ссылки из аргумента задачи + из структурированного поля «Конкуренты» досье
 * (строки «метка | vk.com/группа | комментарий») + fallback на старый блок «Конкуренты:» в notes.
 */
export function extractCompetitorVkTargets(arg: string, dossier?: { competitors?: string; notes?: string }): string[] {
  const targets = extractVkTargets([arg, dossier?.competitors]);
  if (dossier?.notes) {
    const block = dossier.notes.match(/(?:конкуренты|группы конкурентов|конкурентные сообщества)\s*[:：]([^\n]*(?:\n(?!\S+\s*:)[^\n]*)*)/i)?.[1];
    if (block) targets.push(...extractVkTargets([block]));
  }
  return [...new Set(targets)];
}

/** Человекочитаемый список конкурентов из поля досье — для контекста моделей. */
export function formatCompetitorList(dossier?: { competitors?: string }): string {
  const rows = (dossier?.competitors ?? "").split("\n").map((r) => r.trim()).filter(Boolean);
  if (!rows.length) return "";
  return "Конкуренты (явно указаны в досье): " + rows.map((r) => r.split("|")[0].trim() || r).join("; ");
}

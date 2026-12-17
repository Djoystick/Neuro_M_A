// Задачи стенда качества: каждая механика один раз, с фиксированным клиентом.
// Проверки структурные (формат/полнота/факты): они не зависят от настроения модели,
// поэтому дают основной вес балла. Оценка языка — отдельно у судьи.
import { setClient } from "../clients.ts";
import { ensureOwnedAccount } from "../accounts.ts";
import { setAccountStaff } from "../staff.ts";
import { runAnalyze } from "../tools/analyze.ts";
import { runCluster, findMissingKeys } from "../tools/cluster.ts";
import { runBrief } from "../tools/brief.ts";
import { runGoal } from "../tools/goal.ts";
import { runSmm } from "../tools/smm.ts";
import { runWrite } from "../tools/write.ts";
import { runCompare } from "../tools/compare.ts";

export interface Check {
  criterion: "format" | "completeness" | "facts" | "language";
  label: string;
  ok: boolean;
  detail?: string;
}

export interface QTask {
  id: string;
  mechanic: string;
  title: string;
  minChars: number;
  run: (ctx: RunCtx) => Promise<unknown>;
  checks: (text: string) => Check[];
}

export interface RunCtx {
  accountId: number;
  chatId: number;
  threadId: number;
  userId: number;
}

export const FIXTURE_ACCOUNT = { id: 6208918931, first_name: "Владелец" };
export const FIXTURE_CHAT = { chatId: -1006060760534, threadId: 990601, userId: 6208918931 };

const CLUSTER_INPUT = "ремонт генератора, замена стартера, ремонт проводки автомобиля, автоэлектрик с выездом, компьютерная диагностика двигателя, запуск автомобиля зимой";

/** Штампы, по которым видно «нейрослоп» — считаются в детерминированной проверке языка. */
export const BANNED = [
  "в современном мире",
  "представьте себе",
  "важно отметить",
  "играет ключевую роль",
  "комплексный подход",
  "индивидуальный подход",
  "это не просто",
];

/** Строки, где штамп только назван как запрещённый (раздел «Тон и стиль»), не нарушение. */
export function bannedIn(text: string): string[] {
  const lines: string[] = [];
  let inBan = false;
  for (const l of text.split("\n")) {
    if (/запрещ|стоп-слов|ai-штамп|не используем/i.test(l)) {
      inBan = true;
      continue;
    }
    if (inBan && (!l.trim() || /^\s*(#|\*\*[^*]+\*\*)/.test(l))) inBan = false;
    if (!inBan) lines.push(l);
  }
  const low = lines.join("\n").toLowerCase();
  return BANNED.filter((b) => low.includes(b));
}

/** Строки с цифрами, которые читателю предстоит проверять (служебные номера разделов отброшены). */
export function digitLines(text: string): string[] {
  return text
    .split("\n")
    .filter((l) => /\d/.test(l) && !l.includes("подтвердить"))
    .filter((l) => !/^\s*#{1,4}\s/.test(l) && !/^\*\*H\d/.test(l.trim()) && !/^- H\d:/.test(l.trim()))
    .slice(0, 12);
}

export function setupFixture(): { account: { id: number } } {
  const account = ensureOwnedAccount(FIXTURE_ACCOUNT);
  const ctx: RunCtx = { accountId: account.id, ...FIXTURE_CHAT };
  setClient(ctx as never, {
    name: "Чек-Горит",
    business: "выездной автоэлектрик (диагностика, генераторы, стартеры, проводка)",
    region: "Алчевск и пригород до 35 км (Перевальск, Брянка, Стаханов)",
    tone: "спокойный деловой, на «вы», конкретика и цены",
    site: "https://чекгорит.рф",
    smm_platforms: "Telegram, ВК",
    smm_topics: "советы, кейсы, разборы ошибок",
    smm_frequency: "3 раза в неделю",
    contacts: "+7 (959) 299-31-30",
    notes: "Выезд по Алчевску и 35 км. Диагностика 2 500 ₽, выезд бесплатный при ремонте.",
  } as never);
  return { account };
}

const has = (t: string, ...needles: string[]) => needles.every((n) => t.includes(n));

export const TASKS: QTask[] = [
  {
    id: "analyze",
    mechanic: "/analyze",
    title: "разбор сайта чекгорит.рф",
    minChars: 1200,
    run: (c) => runAnalyze(c as never, "https://чекгорит.рф"),
    checks: (t) => [
      { criterion: "format", label: "интент", ok: /интент/i.test(t) },
      { criterion: "format", label: "что работает", ok: t.includes("Что работает") },
      { criterion: "format", label: "что теряет", ok: t.includes("Что теряет") },
      { criterion: "format", label: "приоритетные действия", ok: t.includes("Приоритетные действия") },
      { criterion: "completeness", label: "цитаты с сайта ≥3", ok: (t.match(/«/g) ?? []).length >= 3, detail: `${(t.match(/«/g) ?? []).length} цитат` },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
  {
    id: "cluster",
    mechanic: "/cluster",
    title: "кластер по 6 ключам автоэлектрика",
    minChars: 900,
    run: (c) => runCluster(c as never, CLUSTER_INPUT),
    checks: (t) => {
      const missing = findMissingKeys(CLUSTER_INPUT, t);
      return [
        { criterion: "facts", label: "ни один ключ не потерян", ok: missing.length === 0, detail: missing.join(", ") },
        { criterion: "format", label: "колонка каннибализации", ok: t.includes("Каннибализация") },
        { criterion: "completeness", label: "новые ключи ≥3", ok: (t.match(/\+/g) ?? []).length >= 3 },
        { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
      ];
    },
  },
  {
    id: "brief",
    mechanic: "/brief",
    title: "ТЗ на страницу выездного автоэлектрика",
    minChars: 1800,
    run: (c) => runBrief(c as never, "выездная диагностика и ремонт автоэлектрика в Алчевске"),
    checks: (t) => [
      ...([1, 2, 3, 4, 5, 6] as const).map((i) => ({ criterion: "format" as const, label: `раздел ${i}`, ok: t.includes(`### ${i}`) })),
      { criterion: "facts", label: "цифры помечены на сверку", ok: digitLines(t).length === 0 || t.includes("подтвердить"), detail: `${digitLines(t).length} строк` },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
  {
    id: "smm",
    mechanic: "/smm",
    title: "контент-план на 2 недели",
    minChars: 700,
    run: (c) => runSmm(c as never, "контент-план на 2 недели"),
    checks: (t) => [
      { criterion: "format", label: "календарь публикаций", ok: /Контент-план/i.test(t) },
      { criterion: "format", label: "готовые посты", ok: t.includes("Готовые посты") },
      { criterion: "completeness", label: "площадки из досье", ok: /Telegram|ВК/i.test(t) },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
  {
    id: "write",
    mechanic: "/write",
    title: "лендинг выездной диагностики",
    minChars: 2500,
    run: (c) => runWrite(c as never, "страница выездной диагностики автоэлектрика в Алчевске"),
    checks: (t) => [
      { criterion: "format", label: "H1", ok: /^#\s+\S/m.test(t) || /H1/.test(t) },
      { criterion: "format", label: "подзаголовки H2", ok: /^##\s+\S/m.test(t) || /H2/.test(t) },
      { criterion: "facts", label: "цена из досье", ok: t.includes("2 500") },
      { criterion: "facts", label: "телефон из досье", ok: t.includes("+7 (959) 299-31-30") },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
  {
    id: "compare",
    mechanic: "/compare",
    title: "сравнение с конкурентами",
    minChars: 400,
    run: (c) => runCompare(c as never, ""),
    checks: (t) => [
      { criterion: "format", label: "что забрать", ok: /забрать|внедрить|перенять/i.test(t) },
      { criterion: "format", label: "разрыв виден", ok: /разрыв|слабее|сильнее|чаще|реже/i.test(t) },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
  {
    id: "goal",
    mechanic: "/goal",
    title: "цепочка: удвоить звонки с сайта",
    minChars: 1500,
    run: (c) => runGoal(c as never, "увеличить количество звонков с сайта чекгорит.рф в 2 раза за 2 месяца"),
    checks: (t) => [
      { criterion: "format", label: "план", ok: t.includes("План:") },
      { criterion: "format", label: "резюме менеджера", ok: t.includes("Резюме менеджера") },
      { criterion: "completeness", label: "что показал анализ", ok: t.includes("Что показал анализ") },
      { criterion: "completeness", label: "план действий", ok: t.includes("План действий") },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
  {
    id: "goal-social",
    mechanic: "/goal (пресет Соцсети)",
    title: "цепочка: план и посты на 2 недели",
    minChars: 900,
    run: async (c) => {
      setAccountStaff(c.accountId, "social", ["smm"]);
      return runGoal(c as never, "вести Telegram и ВК: план и посты на 2 недели");
    },
    checks: (t) => [
      { criterion: "format", label: "контент-план", ok: /Контент-план/i.test(t) },
      { criterion: "format", label: "готовые посты", ok: t.includes("Готовые посты") },
      { criterion: "facts", label: "без лишних шагов", ok: !/Кластеризатор|Брифёр/.test(t) },
      { criterion: "language", label: "без AI-штампов", ok: bannedIn(t).length === 0, detail: bannedIn(t).join(", ") },
    ],
  },
];

export function taskById(id: string): QTask | undefined {
  return TASKS.find((t) => t.id === id);
}

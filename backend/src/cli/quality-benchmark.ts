// Внутренний бенчмарк качества B1–B6 (testing/quality-benchmark.md).
// Изолированная БД через APP_DB_PATH и TTL кэша 0: прогон не трогает прод-данные
// и не повторяет старые ответы из кэша. Запуск из backend/:
//   APP_DB_PATH=data/qbench-<label>.db node --env-file=.env src/cli/quality-benchmark.ts <label>
import "../net.ts";

const label = (process.argv[2] ?? "run").replace(/[^a-zA-Z0-9_-]/g, "-");
process.env.APP_DB_PATH = process.env.APP_DB_PATH ?? `data/qbench-${label}.db`;

const fs: any = await import("node:fs");
const { setClient }: any = await import("../clients.ts");
const { updateSettings }: any = await import("../settings.ts");
const { runAnalyze }: any = await import("../tools/analyze.ts");
const { runCluster, findMissingKeys }: any = await import("../tools/cluster.ts");
const { runBrief }: any = await import("../tools/brief.ts");
const { runGoal }: any = await import("../tools/goal.ts");
const { runSmm }: any = await import("../tools/smm.ts");
const { runWrite }: any = await import("../tools/write.ts");
const { setAccountStaff }: any = await import("../staff.ts");
const { getDb }: any = await import("../db.ts");
const { ensureOwnedAccount }: any = await import("../accounts.ts");
const { withUsageContext }: any = await import("../llm.ts");

updateSettings({ cache: { ttl_hours: 0 } });

const account = ensureOwnedAccount({ id: 6208918931, first_name: "Владелец" });
const CTX = { accountId: account.id, chatId: -1006060760534, threadId: 990601, userId: 6208918931 };
setClient(CTX, {
  name: "Чек-Горит",
  business: "выездной автоэлектрик (диагностика, генераторы, стартеры, проводка)",
  region: "Алчевск и пригород до 35 км (Перевальск, Брянка, Стаханов)",
  tone: "спокойный деловой, на «вы», конкретика и цены",
  site: "https://чекгорит.рф",
  smm_platforms: "Telegram, ВК",
  smm_topics: "советы, кейсы, разборы ошибок",
  smm_frequency: "3 раза в неделю",
});

const BANNED = ["в современном мире", "представьте себе", "важно отметить", "играет ключевую роль", "комплексный подход", "индивидуальный подход", "это не просто"];
const CLUSTER_INPUT = "ремонт генератора, замена стартера, ремонт проводки автомобиля, автоэлектрик с выездом, компьютерная диагностика двигателя, запуск автомобиля зимой";

function textOf(out: any): string { return typeof out === "string" ? out : String(out?.text ?? ""); }
function bannedIn(text: string): string[] {
  // Строки, где штамп только НАЗВАН как запрещённый (раздел «Тон и стиль», список запретов), — не нарушение.
  // Блок после заголовка «Запрещено:» / «Стоп-слова» до пустой строки или следующего заголовка — это список запретов, а не употребление.
  const lines: string[] = [];
  let inBan = false;
  for (const l of text.split("\n")) {
    if (/запрещ|стоп-слов|ai-штамп|не используем/i.test(l)) { inBan = true; continue; }
    if (inBan && (!l.trim() || /^\s*(#|\*\*[^*]+\*\*)/.test(l))) inBan = false;
    if (!inBan) lines.push(l);
  }
  const low = lines.join("\n").toLowerCase();
  return BANNED.filter((b) => low.includes(b));
}
function digitLines(text: string): string[] {
  // Служебные цифры не являются фактами о клиенте: номера разделов (### 1.), уровни заголовков (H1/H2),
  // нумерация списков и заголовки бенчмарка. Их ручная сверка не нужна.
  return text.split("\n")
    .filter((l) => /\d/.test(l) && !l.includes("подтвердить"))
    .filter((l) => !/^\s*#{1,4}\s/.test(l) && !/^\*\*H\d/.test(l.trim()) && !/^- H\d:/.test(l.trim()) && !/^## B\d/.test(l))
    .slice(0, 12);
}

const tasks: Array<{ id: string; title: string; run: () => Promise<any>; check: (t: string) => string[] }> = [
  {
    id: "B1", title: "/analyze https://чекгорит.рф", run: () => runAnalyze(CTX, "https://чекгорит.рф"),
    check: (t) => [
      `интент: ${/интент/i.test(t) ? "есть" : "НЕТ"}`,
      `что работает: ${t.includes("Что работает") ? "есть" : "НЕТ"}`,
      `что теряет: ${t.includes("Что теряет") ? "есть" : "НЕТ"}`,
      `действия: ${t.includes("Приоритетные действия") ? "есть" : "НЕТ"}`,
      `цитат «…»: ${(t.match(/«/g) ?? []).length}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
  {
    id: "B2", title: `/cluster ${CLUSTER_INPUT}`, run: () => runCluster(CTX, CLUSTER_INPUT),
    check: (t) => {
      const missing = findMissingKeys(CLUSTER_INPUT, t);
      return [
        `потеряно ключей: ${missing.length}${missing.length ? " (" + missing.join(", ") + ")" : ""}`,
        `колонка каннибализации: ${t.includes("Каннибализация") ? "есть" : "НЕТ"}`,
        `новых ключей с «+»: ${(t.match(/\+/g) ?? []).length}`,
        `штампы: ${bannedIn(t).join(", ") || "нет"}`,
      ];
    },
  },
  {
    id: "B3", title: "/brief выездная диагностика и ремонт автоэлектрика в Алчевске", run: () => runBrief(CTX, "выездная диагностика и ремонт автоэлектрика в Алчевске"),
    check: (t) => {
      const sections = [1, 2, 3, 4, 5, 6].map((i) => (t.includes(`### ${i}`) ? String(i) : `-${i}`)).join(" ");
      return [
        `разделы ###1-6: ${sections}`,
        `строк с цифрами для ручной сверки: ${digitLines(t).length} (непокрытые источники код уже пометил ⚠)`,
        `штампы: ${bannedIn(t).join(", ") || "нет"}`,
      ];
    },
  },
  {
    id: "B4", title: "/goal увеличить количество звонков с сайта чекгорит.рф в 2 раза за 2 месяца", run: () => runGoal(CTX, "увеличить количество звонков с сайта чекгорит.рф в 2 раза за 2 месяца"),
    check: (t) => [
      `план: ${t.includes("План:") ? "есть" : "НЕТ"}`,
      `резюме менеджера: ${t.includes("Резюме менеджера") ? "есть" : "НЕТ"}`,
      `что показал анализ: ${t.includes("Что показал анализ") ? "есть" : "НЕТ"}`,
      `план действий: ${t.includes("План действий") ? "есть" : "НЕТ"}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
  {
    id: "B5", title: "/smm контент-план на 2 недели", run: () => runSmm(CTX, "контент-план на 2 недели"),
    check: (t) => [
      `контент-план: ${t.includes("Контент-план") ? "есть" : "НЕТ"}`,
      `готовые посты: ${t.includes("Готовые посты") ? "есть" : "НЕТ"}`,
      `площадки из досье: ${/Telegram|ВК/.test(t) ? "есть" : "НЕТ"}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
  {
    id: "B6", title: "/smm 3 поста про зимний запуск автомобиля", run: () => runSmm(CTX, "3 поста про зимний запуск автомобиля"),
    check: (t) => [
      `готовые посты: ${t.includes("Готовые посты") ? "есть" : "НЕТ"}`,
      `зимний запуск: ${/зим/i.test(t) ? "есть" : "НЕТ"}`,
      `CTA: ${/CTA|позвонить|написать|сайт/i.test(t) ? "есть" : "НЕТ"}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
  {
    id: "B7", title: "/goal (пресет Соцсети) вести Telegram и ВК: план и посты на 2 недели", run: async () => { setAccountStaff(account.id, "social", ["smm"]); return runGoal(CTX, "вести Telegram и ВК: план и посты на 2 недели"); },
    check: (t) => [
      `контент-план: ${t.includes("Контент-план") ? "есть" : "НЕТ"}`,
      `готовые посты: ${t.includes("Готовые посты") ? "есть" : "НЕТ"}`,
      `без SEO-шагов: ${/Кластеризатор|Брифёр/.test(t) ? "ЕСТЬ (дефект пресета)" : "нет"}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
  {
    id: "B8", title: "/goal (пресет Контент-завод) запустить рубрику советов: тема, ТЗ на статью и посты-анонсы", run: async () => { setAccountStaff(account.id, "content", ["cluster", "brief", "smm"]); return runGoal(CTX, "запустить рубрику советов: тема, ТЗ на статью и посты-анонсы"); },
    check: (t) => [
      `кластер: ${/Кластер/i.test(t) ? "есть" : "НЕТ"}`,
      `тз: ${/ТЗ/i.test(t) ? "есть" : "НЕТ"}`,
      `посты: ${/Готовые посты|Контент-план/i.test(t) ? "есть" : "НЕТ"}`,
      `без analyze: ${/Разбор сайта/i.test(t) ? "ЕСТЬ (дефект пресета)" : "нет"}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
  {
    id: "B9", title: "/write страница выездной диагностики автоэлектрика в Алчевске", run: () => runWrite(CTX, "страница выездной диагностики автоэлектрика в Алчевске"),
    check: (t) => [
      `текст: ${/^#\s+\S/m.test(t) || /H1/.test(t) ? "есть" : "НЕТ"}`,
      `цена из досье: ${t.includes("2 500") ? "есть" : "НЕТ"}`,
      `телефон из досье: ${t.includes("+7 (959) 299-31-30") ? "есть" : "НЕТ"}`,
      `обрывки: ${/—\s*\./.test(t) ? "ЕСТЬ" : "нет"}`,
      `штампы: ${bannedIn(t).join(", ") || "нет"}`,
    ],
  },
];

const parts: string[] = [`# Бенчмарк B1–B6 — ${label}`, "", `Дата: ${new Date().toISOString()}`, `БД: ${process.env.APP_DB_PATH} (изолированная, TTL кэша 0)`, ""];
// Отладка: `--only B5,B6` прогоняет выбранные задачи и не пишет полный отчёт.
const only = (process.argv[3] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const picked = only.length ? tasks.filter((t) => only.includes(t.id)) : tasks;
for (const task of picked) {
  const t0 = Date.now();
  let text = "";
  let err = "";
  try { text = textOf(await withUsageContext(CTX, () => task.run())); } catch (e: any) { err = String(e?.message ?? e); }
  const sec = Math.round((Date.now() - t0) / 1000);
  const checks = err ? [`ОШИБКА: ${err}`] : task.check(text);
  console.log(`${task.id} ${sec}с :: ${checks.join(" | ")}`);
  parts.push(`## ${task.id}. ${task.title} — ${sec} с`, "", `Проверки: ${checks.join("; ")}`, "", "Строки с цифрами без пометки (для ручной сверки фактов):", ...digitLines(text).map((l) => `- ${l.slice(0, 200)}`), "", text, "", "---", "");
}
const usage = getDb().prepare("SELECT slot, model, COUNT(*) AS calls, SUM(total_tokens) AS total FROM usage_log GROUP BY slot, model ORDER BY total DESC").all();
parts.push("## Расход прогона", "", ...usage.map((u: any) => `- ${u.slot} / ${u.model}: ${u.calls} вызовов, ${u.total} токенов`));
fs.mkdirSync("../testing", { recursive: true });
const path = `../testing/qbench-${label}.md`;
fs.writeFileSync(path, parts.join("\n"), "utf8");
console.log(`QBENCH_DONE ${path}`);

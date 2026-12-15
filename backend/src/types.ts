// Типы ядра «нейро-армии»

export interface BotDef {
  id: string;
  username: string;
  role: string; // роль-сотрудник, см. STAFF_CATALOG в staff.ts
  token_env: string; // имя переменной в .env
  commands: string[];
}

export interface ArmyConfig {
  group_id: number;
  bots: BotDef[];
}

export interface Employee {
  id: string;
  role: string;
  persona: string;
  slot: string; // слот способностей (маска модели), см. models.yaml
  tools: string[];
  permissions: string[];
  budget: { tokens_per_month: number };
  memory: string[];
  // Гибкие цепочки: исполнитель из COMMANDS, зависимости и конфликты проверяются кодом (staff.ts)
  command?: string;
  requires?: string[];
  conflicts?: string[];
  chain_cost?: { seconds: number; tokens: number };
  available?: boolean;
  tier?: "free" | "paid";
}

export interface ModelEntry {
  model: string;
  base_url: string;
  api_key_env?: string;
  provider?: string;
  priority: number;
  max_cost_per_1k?: number;
  /** Предел размера промпта (символов): на длинных запросах модель деградирует
   *  (deepseek на reformboss: 2,5 с до 8k и таймаут 120 с на 16k). Превысили — сразу следующая. */
  max_prompt_chars?: number;
  /** Выключить «размышления» у reasoning-модели: без этого gemini/deepseek тратят весь
   *  бюджет на reasoning_content и возвращают пустой content на длинных промптах. */
  no_thinking?: boolean;
  // рантайм-состояние health-check
  down?: boolean;
  downUntil?: number;
}

export interface ModelsConfig {
  slots: Record<string, ModelEntry[]>;
}

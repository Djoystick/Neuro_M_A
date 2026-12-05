// Формы ответов API пульта. Держим их в одном месте: экраны не выдумывают поля.
export interface PersonalUsage {
  used_today: number;
  limit: number;
  left: number;
  goal_limit: number;
  brief_limit: number;
  tokens_today?: number;
  tokens_month?: number;
  tokens_daily_limit?: number;
  tokens_monthly_limit?: number;
}

export interface AccountInfo { id: number; name: string; plan: string; role: string; }
export interface AccountMember { tg_user_id: number; role: string; status: string; first_name?: string | null; username?: string | null; }
export interface OnboardingStep { id: string; title: string; done: boolean; hint: string; }
export interface Onboarding { done: number; total: number; steps: OnboardingStep[]; }

export interface Dashboard {
  scope: "owner" | "user";
  personal: PersonalUsage | null;
  version: string;
  commit: string;
  started_at: string;
  bots: Array<{ id: string; username: string; role: string; commands: string[] }>;
  clients: ClientRow[];
  recent_tasks: Array<{ thread_id: number; client: string | null; text: string; at: string }>;
  limits: { global_used: number; global_limit: number; free_user_daily: number; goal_per_day: number };
  usage_today: { calls: number; total: number; cache_hits: number };
  models: string[];
}

export interface ClientRow {
  id?: number;
  account_id?: number;
  account_name?: string;
  chat_id?: number;
  thread_id: number;
  name: string;
  business: string;
  region: string;
  site?: string;
  contacts?: string;
  smm_platforms?: string;
  smm_topics?: string;
  smm_frequency?: string;
  updated_at: string;
  tone?: string;
  notes?: string;
  completeness?: { filled: number; total: number; missing: string[] };
}

export interface StaffRole { id: string; title: string; does: string; command: string; slot: string; requires: string[]; conflicts: string[]; chain_cost: { seconds: number; tokens: number }; available: boolean; tier: "free" | "paid"; }
export interface StaffPreset { id: string; title: string; hint: string; enabled: string[]; chain: string[]; deliverable: string; requires_dossier: string[]; manager_hint: string; goal_example: string; }
export interface StaffSettings { preset_id: string; enabled: string[]; }
export interface StaffData { catalog: StaffRole[]; presets: StaffPreset[]; limits: { maxActive: number; maxChain: number }; settings: StaffSettings; }

export interface Employee {
  id: string;
  username: string;
  title: string;
  does: string;
  command: string;
  slot: string;
  tier: "free" | "paid";
  price_usd: number;
  available: boolean;
}

export interface UsageRow {
  slot: string;
  model: string;
  calls: number;
  total: number;
  cache_hits: number;
}

export interface Usage {
  days: number;
  rows: UsageRow[];
  totals: { calls: number; total: number; cache_hits: number };
  series?: Array<{ day: string; calls: number; total: number }>;
  byProvider?: Array<{ provider: string | null; calls: number; total: number }>;
  bySlot?: Array<{ slot: string; calls: number; total: number; cache_hits: number }>;
}

export interface StaffEmployee {
  id: string;
  role: string;
  slot: string;
  tools: string[];
  permissions: string[];
  budget_tokens_per_month: number;
  calls30: number;
  total30: number;
  persona: string;
}

export interface Limits {
  free_user_daily: number;
  global_daily_limit: number;
  goal_per_day: number;
  brief_per_day: number;
  user_tokens_daily: number;
  user_tokens_monthly: number;
  global_tokens_daily: number;
  global_tokens_monthly: number;
}

export interface SettingsState {
  limits: Limits;
  access: { mode: "open" | "allowlist"; allowed_chats: number[]; admin_count?: number; admin_users?: number[]; beta_message: string };
  cache: { ttl_hours: number };
  notify: { daily_report: boolean; time: string };
  models: { overrides: Record<string, string> };
}

export interface SlotMeta {
  slot: string;
  current: string | null;
  models: Array<{ model: string; provider: string }>;
}

export interface UserSettings {
  display_name: string;
  appearance: "system" | "light" | "dark";
  language: "ru" | "en";
  compact_mode: boolean;
}

export interface UserSettingsResponse {
  settings: UserSettings;
  is_owner: boolean;
}

export interface PersonalActivityDay {
  day: string;
  clients: number;
  messages: number;
}

export interface PersonalActivity {
  days: number;
  series: PersonalActivityDay[];
  total_messages: number;
  active_days: number;
}

export interface SettingsResponse {
  settings: SettingsState;
  meta: { models: SlotMeta[]; cache_entries: number; owner_id: number; is_owner: boolean };
}
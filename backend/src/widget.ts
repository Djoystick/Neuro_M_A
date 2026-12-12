// Структурированные данные отчёта сотрудника. Бот показывает их Rich-блоками
// в чате (bot.ts); sendWidget сервер отклоняет, поэтому HTML-билдеров здесь нет.

export interface WidgetData {
  kind?: string;
  title: string;
  subtitle?: string;
  plan?: string[];
  sections: { label: string; text: string }[];
  stats?: { label: string; value: number }[];
}

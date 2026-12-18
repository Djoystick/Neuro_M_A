// Подписи слотов штата. Один источник для админки и пульта: иначе «Тексты» и «writing»
// расходятся в отчётах, и цифры перестают сходиться между экранами.
export const SLOT_LABELS: Record<string, string> = {
  orchestration: 'Управление',
  research: 'Исследование',
  writing: 'Тексты',
  editing: 'Редактирование',
  reporting: 'Отчёты',
};

export function slotLabel(slot: string): string {
  return SLOT_LABELS[slot] ?? slot;
}

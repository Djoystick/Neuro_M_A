// Изоляция контекста: тема (message_thread_id) = клиент.
// Каждая тема держит свою короткую историю, ничего не пересекается.
const MAX_MSGS = 12;
const store = new Map<number, { role: "user" | "bot"; text: string }[]>();

export function addMsg(threadId: number, role: "user" | "bot", text: string): void {
  const list = store.get(threadId) ?? [];
  list.push({ role, text });
  if (list.length > MAX_MSGS) list.shift();
  store.set(threadId, list);
}

export function getThread(threadId: number): { role: "user" | "bot"; text: string }[] {
  return store.get(threadId) ?? [];
}

// Контекст одного запроса/команды: аккаунт, чат, тема и пользователь.
// Нужен учёту токенов, кэшу и изоляции данных без проброса лишних параметров через все слои.
import { AsyncLocalStorage } from "node:async_hooks";

export interface RequestContext {
  userId?: number;
  accountId?: number;
  chatId?: number;
  threadId?: number;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function withRequestContext<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}

export function currentRequestContext(): RequestContext {
  return storage.getStore() ?? {};
}

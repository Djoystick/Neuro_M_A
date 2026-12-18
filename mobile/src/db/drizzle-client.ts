type RawResult = {
  rawRows?: unknown[][];
  rows?: unknown;
};

/**
 * op-sqlite 19 returns RawQueryResult objects and plain row arrays from
 * execute()/executeRawAsync(), while drizzle-orm 0.45.4 still expects raw row
 * arrays from executeRawAsync() and legacy `.rows._array` from execute().
 * Without this adapter typed .get()/.all() queries silently return no rows.
 */
export function adaptClientForDrizzle<T extends object>(client: T): T {
  const original = client as T & {
    executeRawAsync: (query: string, params?: unknown[]) => Promise<unknown>;
    execute: (query: string, params?: unknown[]) => Promise<unknown>;
  };

  return {
    ...client,
    executeRawAsync: async (query: string, params?: unknown[]) => {
      const result = (await original.executeRawAsync(query, params)) as
        | RawResult
        | unknown[][];
      if (Array.isArray(result)) return result;
      return result?.rawRows ?? [];
    },
    execute: async (query: string, params?: unknown[]) => {
      const result = (await original.execute(query, params)) as RawResult & {
        [key: string]: unknown;
      };
      const rows = result?.rows;
      const rowArray = Array.isArray(rows)
        ? rows
        : Array.isArray((rows as { _array?: unknown[] } | undefined)?._array)
          ? (rows as { _array: unknown[] })._array
          : [];
      return {
        ...result,
        rows: { _array: rowArray },
      };
    },
  } as unknown as T;
}

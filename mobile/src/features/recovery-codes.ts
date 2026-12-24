export type PendingRecoveryCodes = {
  version: 1;
  userId: number;
  codes: string[];
  savedAt: number;
};

export function normalizePendingRecoveryCodes(
  raw: unknown,
): PendingRecoveryCodes | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== 1) return null;
  if (
    typeof record.userId !== "number" ||
    !Number.isInteger(record.userId) ||
    record.userId <= 0
  ) {
    return null;
  }
  if (!Array.isArray(record.codes)) return null;
  const codes = record.codes.filter(
    (item): item is string =>
      typeof item === "string" && item.trim().length > 0,
  );
  if (codes.length === 0) return null;
  if (typeof record.savedAt !== "number" || !Number.isFinite(record.savedAt)) {
    return null;
  }
  return {
    version: 1,
    userId: record.userId,
    codes,
    savedAt: record.savedAt,
  };
}

export function pendingRecoveryCodesForUser(
  raw: unknown,
  userId: number,
): string[] | null {
  const pending = normalizePendingRecoveryCodes(raw);
  if (!pending || pending.userId !== userId) return null;
  return [...pending.codes];
}

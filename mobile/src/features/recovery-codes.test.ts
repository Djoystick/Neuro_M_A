import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizePendingRecoveryCodes,
  pendingRecoveryCodesForUser,
} from "./recovery-codes";

test("pending recovery codes keep only valid non-empty codes", () => {
  const pending = normalizePendingRecoveryCodes({
    version: 1,
    userId: 7,
    codes: ["ABCD-1234", "  ", 42, "EFGH-5678"],
    savedAt: 100,
  });
  assert.deepEqual(pending, {
    version: 1,
    userId: 7,
    codes: ["ABCD-1234", "EFGH-5678"],
    savedAt: 100,
  });
  assert.equal(
    normalizePendingRecoveryCodes({
      version: 1,
      userId: 7,
      codes: [],
      savedAt: 100,
    }),
    null,
  );
  assert.equal(
    normalizePendingRecoveryCodes({ version: 2, userId: 7, codes: ["A"], savedAt: 1 }),
    null,
  );
});

test("pending recovery codes are visible only to the matching user", () => {
  const raw = {
    version: 1,
    userId: 7,
    codes: ["ABCD-1234"],
    savedAt: 100,
  };
  assert.deepEqual(pendingRecoveryCodesForUser(raw, 7), ["ABCD-1234"]);
  assert.equal(pendingRecoveryCodesForUser(raw, 8), null);
  assert.equal(pendingRecoveryCodesForUser(null, 7), null);
});

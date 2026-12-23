import assert from "node:assert/strict";
import test from "node:test";

import { runPreviewText } from "./runs";

test("runPreviewText removes markdown table syntax and emphasis for run cards", () => {
  const preview = runPreviewText({
    fullText: "",
    resultText:
      "📱 **Контент-план на 2 недели**\n\n| Кластер | Ключи |\n|---|---|\n| Сеть кофеен | + кофейня |\n\n_CTA: @qa_coffee_",
  });

  assert.match(preview, /📱 Контент-план на 2 недели/);
  assert.match(preview, /Кластер · Ключи/);
  assert.match(preview, /Сеть кофеен · \+ кофейня/);
  assert.match(preview, /CTA: @qa_coffee/);
  assert.doesNotMatch(preview, /\*\*|\||---|_CTA|coffee_/);
});

test("runPreviewText returns empty for empty runs and truncates long text", () => {
  assert.equal(runPreviewText({ fullText: "", resultText: "" }), "");

  const long = runPreviewText({ fullText: "", resultText: "Слово ".repeat(200) }, 40);
  assert.ok(long.length <= 41);
  assert.ok(long.endsWith("…"));
});

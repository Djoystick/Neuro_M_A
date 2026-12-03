// Вспомогательный: атомарная запись файла (tmp + rename). Вызывается из ESM-кода через execFile.
import { writeFileSync, renameSync } from "node:fs";
const [path, content] = process.argv.slice(2);
writeFileSync(path + ".tmp", content, "utf8");
renameSync(path + ".tmp", path);

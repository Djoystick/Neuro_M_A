// CLI-тест enrich: сайт или название -> черновик досье. Запуск с прода/ПК:
// cd backend && node --env-file=.env src/cli/test-enrich.ts https://www.viantur.com/
// или: node --env-file=.env src/cli/test-enrich.ts "Виантур" Алчевск
import { enrichDossier } from "../enrich.ts";
const arg = process.argv[2] ?? "https://www.viantur.com/";
const input = /^https?:\/\//.test(arg) || /\.[a-z]{2,}/i.test(arg) ? { site: arg } : { name: arg, city: process.argv[3] };
const t0 = Date.now();
const res = await enrichDossier(input);
console.log(`ELAPSED_SEC=${((Date.now() - t0) / 1000).toFixed(1)}`);
console.log(JSON.stringify(res, null, 2));

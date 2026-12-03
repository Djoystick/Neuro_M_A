// Сетевой bootstrap.
// 1) HTTPS_PROXY/HTTP_PROXY в .env — весь трафик через прокси (undici ProxyAgent).
// 2) Иначе: api.telegram.org резолвится напрямую на IP Telegram DC4 (149.154.167.220,
//    149.154.175.50) — они доступны из RU-сетей без блокировок. Механизм позаимствован
//    из рабочего проекта Site_Slepa4ok (H:\Work\Site_Slepa4ok\api\index.js).
//    Отключение: TG_DNS_OVERRIDE=0. Свои IP: TG_DIRECT_IPS="ip1,ip2".
import dns from "node:dns";
import { setGlobalDispatcher, ProxyAgent } from "undici";

const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.https_proxy || process.env.http_proxy;

if (proxy) {
  setGlobalDispatcher(new ProxyAgent(proxy));
  console.log(`[net] трафик через прокси: ${proxy}`);
} else if (process.env.TG_DNS_OVERRIDE !== "0") {
  const ips = (process.env.TG_DIRECT_IPS || "149.154.167.220,149.154.175.50")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const origLookup = dns.lookup;
  (dns as { lookup: unknown }).lookup = function (
    hostname: string,
    options?: unknown,
    callback?: unknown,
  ): void {
    let opts = options as { all?: boolean };
    let cb = callback as (...a: unknown[]) => void;
    if (typeof options === "function") {
      cb = options as (...a: unknown[]) => void;
      opts = {};
    }
    if (hostname === "api.telegram.org") {
      if (opts?.all) {
        cb(null, ips.map((address) => ({ address, family: 4 })));
        return;
      }
      cb(null, ips[0], 4);
      return;
    }
    (origLookup as (...a: unknown[]) => void)(hostname, opts, cb);
  };
  console.log(`[net] api.telegram.org → DC4 напрямую: ${ips.join(", ")}`);
}

export async function probeTelegram(token: string): Promise<string> {
  try {
    const r = await fetch("https://api.telegram.org/bot" + token + "/getMe", {
      signal: AbortSignal.timeout(12_000),
    });
    const d = (await r.json()) as { ok?: boolean; result?: { username?: string } };
    return d.ok
      ? `✅ Bot API доступен (@${d.result?.username})`
      : `⚠️ Bot API ответил ошибкой: ${JSON.stringify(d).slice(0, 120)}`;
  } catch (e) {
    return `🔴 api.telegram.org недоступен (${(e as Error).message}). Проверь TG_DIRECT_IPS в backend/.env или включи прокси (HTTPS_PROXY=...).`;
  }
}

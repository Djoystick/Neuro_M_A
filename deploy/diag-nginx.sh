#!/usr/bin/env bash
set -u
echo "=== nginx error (last 30) ==="
tail -30 /var/log/nginx/error.log 2>/dev/null
echo "=== staff vhost ==="
grep -rn -e proxy_pass -e proxy_cache -e 'server_name' /etc/nginx/sites-enabled/ 2>/dev/null | head -30
echo "=== ufw ==="
ufw status 2>/dev/null | head -5
echo "=== fail2ban ==="
fail2ban-client status 2>/dev/null | head -5
echo "=== http2 test with telegram-like UA ==="
curl -s -o /dev/null -w "root=%{http_code} size=%{size_download}\n" --max-time 10 -A "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36" https://staff.xn--c1adkgvmp7a.xn--p1ai/
curl -s -o /dev/null -w "admin=%{http_code} size=%{size_download}\n" --max-time 10 -A "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36" https://staff.xn--c1adkgvmp7a.xn--p1ai/admin
echo "=== page tail after deploy ==="
curl -s --max-time 10 https://staff.xn--c1adkgvmp7a.xn--p1ai/ | grep -c "__bootErrors"

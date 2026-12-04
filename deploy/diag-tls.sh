#!/usr/bin/env bash
set -u
HOST="staff.xn--c1adkgvmp7a.xn--p1ai"
echo "=== chain ==="
echo | timeout 15 openssl s_client -connect "$HOST:443" -servername "$HOST" -showcerts 2>/dev/null | grep -E "^(depth|verify|s:|i:)" | head -20
echo "=== cert count ==="
echo | timeout 15 openssl s_client -connect "$HOST:443" -servername "$HOST" -showcerts 2>/dev/null | grep -c "BEGIN CERTIFICATE"
echo "=== verify result ==="
echo | timeout 15 openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | grep -E "Verify return code|Verification"
echo "=== tls versions ==="
for v in tls1_2 tls1_3; do echo -n "$v: "; echo | timeout 10 openssl s_client -connect "$HOST:443" -servername "$HOST" -"$v" 2>&1 | grep -c "BEGIN CERTIFICATE"; done
echo "=== certificate dates ==="
echo | timeout 15 openssl s_client -connect "$HOST:443" -servername "$HOST" 2>/dev/null | openssl x509 -noout -subject -issuer -dates 2>/dev/null
echo "=== nginx ssl config ==="
grep -rn -e ssl_certificate -e ssl_protocols -e add_header /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 2>/dev/null | head -20

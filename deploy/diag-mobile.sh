#!/usr/bin/env bash
set -u
echo "=== requests 01:50-02:10 (all) ==="
grep -hE '05/Dec/2026:0(1:5[0-9]|2:0[0-9])' /var/log/nginx/access.log | tail -40
echo "=== mobile UAs today ==="
grep -hiE 'android|iphone|mobile' /var/log/nginx/access.log | tail -20
echo "=== count by status today ==="
grep -h '05/Dec/2026' /var/log/nginx/access.log | sed -E 's/.*" ([0-9]{3}) .*/\1/' | sort | uniq -c | sort -rn | head
echo "=== errors ==="
tail -10 /var/log/nginx/error.log 2>/dev/null

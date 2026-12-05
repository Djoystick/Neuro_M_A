#!/usr/bin/env bash
set -u
H="staff.xn--c1adkgvmp7a.xn--p1ai"
echo "=== A ==="
getent ahostsv4 "$H" | head -5
echo "=== AAAA ==="
getent ahostsv6 "$H" | head -5 || echo "нет AAAA"
echo "=== dig A ==="
dig +short A "$H" @1.1.1.1 2>/dev/null || true
echo "=== dig AAAA ==="
dig +short AAAA "$H" @1.1.1.1 2>/dev/null || true
echo "=== dig A via google ==="
dig +short A "$H" @8.8.8.8 2>/dev/null || true
echo "=== dig AAAA via google ==="
dig +short AAAA "$H" @8.8.8.8 2>/dev/null || true
echo "=== server ipv6 ==="
ip -6 addr show scope global 2>/dev/null | head -10 || echo "нет глобального IPv6"
echo "=== listen ==="
ss -lntp | grep -E ':443|:80' | head -5

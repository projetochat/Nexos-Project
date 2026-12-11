#!/bin/sh
# Daemon and signature dates use UTC. Health requires capability, freshness and a clean stream.
set -eu
max_hours=${TRIXUS_ATTACHMENT_SIGNATURE_MAX_AGE_HOURS:-72}
case "$max_hours" in ''|*[!0-9]*) exit 1 ;; esac
[ "$max_hours" -ge 1 ] && [ "$max_hours" -le 168 ] || exit 1
version=$(printf 'zVERSIONCOMMANDS\000' | nc -w 2 127.0.0.1 3310) || exit 1
printf '%s' "$version" | grep -Eq '^ClamAV [^/]+/[0-9]+/' || exit 1
printf '%s' "$version" | grep -Eq '(^|[ |])INSTREAM([ |]|$)' || exit 1
signature_date=$(printf '%s' "$version" | cut -d / -f 3 | sed 's/[[:space:]]*|.*$//')
signature_epoch=$(date -u -D '%a %b %d %H:%M:%S %Y' -d "$signature_date" +%s 2>/dev/null) ||
  signature_epoch=$(date -u -d "$signature_date UTC" +%s 2>/dev/null) || exit 1
canonical=$(date -u -d "@$signature_epoch" '+%a %b %d %H:%M:%S %Y') || exit 1
expected=$(printf '%s' "$signature_date" | awk '{printf "%s %s %02d %s %s", $1, $2, $3, $4, $5}')
[ "$canonical" = "$expected" ] || exit 1
now=$(date -u +%s)
[ "$signature_epoch" -le "$((now + 300))" ] || exit 1
[ "$((now - signature_epoch))" -le "$((max_hours * 3600))" ] || exit 1
response=$(printf 'zINSTREAM\000\000\000\000\001x\000\000\000\000' | nc -w 2 127.0.0.1 3310) || exit 1
[ "$response" = 'stream: OK' ]

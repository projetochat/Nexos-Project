#!/bin/sh
# The runtime daemon listens on IPv4. Do not resolve localhost to IPv6.
# Require the protocol response; a process existing is not sufficient health.
response=$(printf 'zPING\000' | nc -w 2 127.0.0.1 3310) || exit 1
[ "$response" = PONG ]

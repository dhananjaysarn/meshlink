#!/usr/bin/env sh
# Host your own free internet relay:  sh relay.sh [port]
cd "$(dirname "$0")"
exec node src/relay.js "$@"

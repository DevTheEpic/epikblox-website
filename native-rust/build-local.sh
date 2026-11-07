#!/usr/bin/env bash
set -eu
cargo build --locked --manifest-path "$(dirname "$0")/Cargo.toml" "$@"

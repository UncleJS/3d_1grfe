#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 UncleJS
# scripts/build.sh: build (or rebuild) the engine1gr image from the Containerfile.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

usage() {
  cat <<USAGE
Usage: [JOB=<slug>] [PORT_OFFSET=<n>] scripts/build.sh

Build ${APP_IMAGE} from the repo's Containerfile (no layer cache is kept).
The tests in test/ run during the build; a failing test fails the build.
Run scripts/restart.sh afterwards to use the new image.

  -h, --help  show this help
USAGE
}
case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  "") ;;
  *) error "Unknown argument: $1"; usage >&2; exit 2 ;;
esac

check_config
describe_instance
info "Building ${APP_IMAGE} ..."
podman build --layers=false --pull=missing \
  --label "${APP_LABEL}" --label "${INSTANCE_LABEL}" \
  --build-arg "INSTANCE=${INSTANCE}" \
  -t "${APP_IMAGE}" -f Containerfile .
# Drop the previous untagged image of this instance, if any.
podman image prune -f --filter "label=${INSTANCE_LABEL}" >/dev/null || true
success "Built ${APP_IMAGE}"

#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 UncleJS
# scripts/install.sh: check prerequisites, build the image, render the repo's
# Quadlet units into ~/.config/containers/systemd/ and reload systemd.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

usage() {
  cat <<USAGE
Usage: [JOB=<slug>] [PORT_OFFSET=<n>] scripts/install.sh

Install instance '${INSTANCE}': build ${APP_IMAGE}, copy quadlet/* to
${QUADLET_DEST}/ (names suffixed with -<JOB>, port ${PORT_BASE}+PORT_OFFSET),
then daemon-reload. Does not start anything; run scripts/start.sh next.
The main instance (no JOB) starts at login; job instances do not.

  -h, --help  show this help
USAGE
}
case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  "") ;;
  *) error "Unknown argument: $1"; usage >&2; exit 2 ;;
esac

check_config
require_job_offset
describe_instance

# ---- prerequisites -----------------------------------------------------------
command -v podman >/dev/null || { error "podman is not installed."; exit 1; }
if [[ "$(podman info --format '{{.Host.Security.Rootless}}')" != "true" ]]; then
  error "podman must run rootless (as your user, without sudo)."; exit 1
fi
PODMAN_MAJOR="$(podman version --format '{{.Client.Version}}' 2>/dev/null | cut -d. -f1 || true)"
if [[ ! "${PODMAN_MAJOR}" =~ ^[0-9]+$ ]] || (( PODMAN_MAJOR < 5 )); then
  error "podman >= 5 is required (Quadlet .pod units); found '${PODMAN_MAJOR:-unknown}'."; exit 1
fi
systemctl --user show-environment >/dev/null 2>&1 || {
  error "No systemd user session (systemctl --user) is available."; exit 1; }
if ss -Hltn "sport = :${HOST_PORT}" 2>/dev/null | grep . >/dev/null \
   && ! systemctl --user is-active --quiet "${POD_SERVICE}"; then
  warn "Port ${HOST_PORT} is already in use; ${INSTANCE} will fail to start until it is free."
fi

# ---- image -------------------------------------------------------------------
"${REPO_ROOT}/scripts/build.sh"

# ---- units -------------------------------------------------------------------
mkdir -p "${QUADLET_DEST}"
render() { # <source unit> -> stdout, with this instance's names and port
  sed -e "s|^PodName=engine1gr\$|PodName=${POD_NAME}|" \
      -e "s|^Pod=engine1gr\.pod\$|Pod=engine1gr${SUFFIX}.pod|" \
      -e "s|^ContainerName=engine1gr-app\$|ContainerName=${APP_CONTAINER}|" \
      -e "s|^Image=localhost/engine1gr:latest\$|Image=${APP_IMAGE}|" \
      -e "s|^Label=engine1gr\.instance=engine1gr\$|Label=${INSTANCE_LABEL}|" \
      -e "s|^PublishPort=127\.0\.0\.1:${PORT_BASE}:${CONTAINER_PORT}\$|PublishPort=127.0.0.1:${HOST_PORT}:${CONTAINER_PORT}|" \
      "$1"
}
for f in "${QUADLET_FILES[@]}"; do
  dest="${QUADLET_DEST}/$(installed_unit_name "${f}")"
  if [[ -n "${JOB}" ]]; then
    # Job instances never start at login: drop the [Install] section.
    render "${QUADLET_SRC}/${f}" | sed '/^\[Install\]$/,$d' > "${dest}"
  else
    render "${QUADLET_SRC}/${f}" > "${dest}"
  fi
  info "Installed ${dest}"
done
systemctl --user daemon-reload
success "Installed ${INSTANCE}. Start it with: ${JOB:+JOB=${JOB} PORT_OFFSET=${PORT_OFFSET} }scripts/start.sh"

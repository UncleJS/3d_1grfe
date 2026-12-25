#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Copyright (C) 2026 UncleJS
# scripts/uninstall.sh: remove what engine1gr created to build and run.
#
# Default: stop the services, reset-failed, remove the container, the pod
# (with its infra container), the built image and any untagged layers, and the
# pulled base images unless something else still uses them. The installed
# Quadlet units are KEPT unless --remove-quadlets is given.
#   --purge            also remove volumes (this app has none)
#   --remove-quadlets  also remove the installed units, then daemon-reload
# Ends with a leftover check and exits 1 if anything of this instance remains.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

usage() {
  cat <<USAGE
Usage: [JOB=<slug>] [PORT_OFFSET=<n>] scripts/uninstall.sh [--purge] [--remove-quadlets]

Remove instance '${INSTANCE}' without prompting. With JOB set, only that
job's objects are touched; the main instance is left alone.

  --purge            also delete volumes (none: this app keeps no data)
  --remove-quadlets  also delete the installed units from ${QUADLET_DEST}/
  -h, --help         show this help

'--purge --remove-quadlets' leaves no trace of the instance on the host.
USAGE
}

PURGE=0; REMOVE_QUADLETS=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --purge) PURGE=1 ;;
    --remove-quadlets) REMOVE_QUADLETS=1 ;;
    -h|--help) usage; exit 0 ;;
    *) error "Unknown argument: $1"; usage >&2; exit 2 ;;
  esac
  shift
done

check_config
describe_instance
(( PURGE && ${#VOLUMES[@]} == 0 )) && info "--purge: ${INSTANCE} has no volumes; nothing to delete."

# ---- 1. stop services, clear failed state ------------------------------------
info "Stopping services ..."
systemctl --user stop "${ALL_SERVICES[@]}" 2>/dev/null || true
systemctl --user reset-failed "${ALL_SERVICES[@]}" 2>/dev/null || true

# ---- 2. containers and pod ---------------------------------------------------
label_containers() { podman ps -a --external --filter "label=${INSTANCE_LABEL}" --format '{{.Names}}'; }
mapfile -t ids < <(label_containers)
podman container exists "${APP_CONTAINER}" && ids+=("${APP_CONTAINER}")
if (( ${#ids[@]} )); then
  info "Removing containers ..."
  podman rm -f -t 10 "${ids[@]}" >/dev/null 2>&1 || true
fi
mapfile -t pods < <(podman pod ps --filter "label=${INSTANCE_LABEL}" --format '{{.Name}}')
podman pod exists "${POD_NAME}" && pods+=("${POD_NAME}")
if (( ${#pods[@]} )); then
  info "Removing pod (incl. infra container) ..."
  podman pod rm -f -t 10 "${pods[@]}" >/dev/null 2>&1 || true
fi

# ---- 3. built image and its layers -------------------------------------------
if podman image exists "${APP_IMAGE}"; then
  podman rmi -f "${APP_IMAGE}" >/dev/null && info "Removed image ${APP_IMAGE}"
fi
mapfile -t layers < <(podman images -a --filter "label=${INSTANCE_LABEL}" --format '{{.ID}}' | sort -u)
if (( ${#layers[@]} )); then podman rmi -f "${layers[@]}" >/dev/null 2>&1 || true; fi
podman image prune -f --filter "label=${INSTANCE_LABEL}" >/dev/null 2>&1 || true

# ---- 4. pulled base images, unless something else still uses them ------------
# Kept when another engine1gr instance's image exists, when a container runs
# from the base image, or when another local image is built on its layers
# (podman rmi would silently untag such a base).
layers_of() { podman image inspect --format '{{range .RootFS.Layers}}{{.}} {{end}}' "$1" 2>/dev/null || true; }
# One batched inspect: per-image calls take minutes on a host with many images.
images_built_on() { # <base image> -> ids of other images sharing its layers
  local base_id base_layers
  base_id="$(podman image inspect --format '{{.Id}}' "$1")"
  base_layers="$(layers_of "$1")"
  [[ -n "${base_layers}" ]] || return 0
  podman images -a -q --no-trunc | sed 's/^sha256://' | sort -u \
    | xargs -r podman image inspect --format '{{.Id}} {{range .RootFS.Layers}}{{.}} {{end}}' \
    | awk -v self="${base_id}" -v base="${base_layers}" \
        '{ id = $1; sub(/^[^ ]* /, "") } id != self && index($0, base) == 1 { print substr(id, 1, 12) }'
}
KEPT_BASES=()
for base in "${BASE_IMAGES[@]}"; do
  podman image exists "${base}" || continue
  others="$(podman images --filter "label=${APP_LABEL}" --format '{{.Repository}}:{{.Tag}}' | paste -sd, -)"
  users="$(podman ps -a --external --filter "ancestor=${base}" --format '{{.Names}}' | paste -sd, -)"
  children="$(images_built_on "${base}" | paste -sd, -)" || children="(check failed, keeping it to be safe)"
  if [[ -n "${others}" ]]; then
    reason="other engine1gr image(s) exist: ${others}"
  elif [[ -n "${users}" ]]; then
    reason="still used by container(s) ${users}"
  elif [[ -n "${children}" ]]; then
    reason="other image(s) are built on it: ${children}"
  elif podman rmi "${base}" >/dev/null 2>&1; then
    info "Removed base image ${base}"
    continue
  else
    reason="podman could not remove it"
  fi
  KEPT_BASES+=("${base}")
  warn "Kept base image ${base}: ${reason}"
done

# ---- 5. networks and secrets (none are created today) -------------------------
for n in "${NETWORKS[@]}"; do podman network exists "${n}" && podman network rm -f "${n}" >/dev/null; done
for s in "${SECRETS[@]}"; do podman secret exists "${s}" && podman secret rm "${s}" >/dev/null; done

# ---- 6. volumes (--purge) ----------------------------------------------------
if (( PURGE )); then
  for v in "${VOLUMES[@]}"; do podman volume exists "${v}" && podman volume rm -f "${v}" >/dev/null; done
fi

# ---- 7. Quadlet units (--remove-quadlets) ---------------------------------------
if (( REMOVE_QUADLETS )); then
  rm -f -- "${INSTALLED_UNITS[@]:?}"
  systemctl --user daemon-reload
  systemctl --user reset-failed "${ALL_SERVICES[@]}" 2>/dev/null || true
  info "Removed Quadlet units and reloaded systemd."
else
  info "Kept Quadlet units in ${QUADLET_DEST}/ (use --remove-quadlets to delete them)."
  info "Their image is gone, so systemd cannot start the app at the next login until you run scripts/install.sh again."
fi

# ---- 8. leftover check -------------------------------------------------------
LEFT=()
add_left() { [[ -n "$2" ]] && LEFT+=("$1: $2"); return 0; }
join() { paste -sd' ' -; }
present() { if "$@" >/dev/null 2>&1; then echo "${@: -1}"; fi; return 0; }

add_left containers "$( { label_containers; present podman container exists "${APP_CONTAINER}"; } | sort -u | join)"
add_left pods "$( { podman pod ps --filter "label=${INSTANCE_LABEL}" --format '{{.Name}}'; present podman pod exists "${POD_NAME}"; } | sort -u | join)"
add_left images "$( { podman images -a --filter "label=${INSTANCE_LABEL}" --format '{{.ID}}'; present podman image exists "${APP_IMAGE}"; } | sort -u | join)"
for base in "${BASE_IMAGES[@]}"; do
  [[ " ${KEPT_BASES[*]} " == *" ${base} "* ]] && continue
  add_left "base image" "$(present podman image exists "${base}")"
done
add_left networks "$(for n in "${NETWORKS[@]}"; do present podman network exists "${n}"; done | join)"
add_left secrets "$(for s in "${SECRETS[@]}"; do present podman secret exists "${s}"; done | join)"
if (( PURGE )); then
  add_left volumes "$( { podman volume ls --filter "label=${INSTANCE_LABEL}" --format '{{.Name}}'
    for v in "${VOLUMES[@]}"; do present podman volume exists "${v}"; done; } | sort -u | join)"
fi
if (( REMOVE_QUADLETS )); then
  add_left units "$(for u in "${INSTALLED_UNITS[@]}"; do present test -e "${u}"; done | join)"
  add_left "systemd units" "$(for s in "${ALL_SERVICES[@]}"; do
    state="$(systemctl --user show -p LoadState --value "${s}" 2>/dev/null || true)"
    if [[ -n "${state}" && "${state}" != "not-found" ]]; then echo "${s}(${state})"; fi
  done | join)"
fi

echo ""
if (( ${#LEFT[@]} )); then
  error "Leftovers of ${INSTANCE} remain:"
  for l in "${LEFT[@]}"; do error "  ${l}"; done
  exit 1
fi
success "Uninstalled ${INSTANCE}; no leftovers found."

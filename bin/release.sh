#!/usr/bin/env bash
# Release helpers used by .github/workflows/release.yaml
#
#   release.sh detect-dry-run <tag>      prints "true" if the tag ends in -dry-run, else "false"
#   release.sh verify-tag-version <tag>  fails unless the tag matches backend/package.json's version
#   release.sh publish <tag>             builds the API image and pushes it to the Zot registry
#
# Env for publish: REGISTRY (host[:port]), NPMRC_FILE (private npm registry config)
set -euo pipefail

ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." &>/dev/null && pwd)
DRY_RUN_SUFFIX="-dry-run"

strip_tag() {
  local tag="${1:?tag required}"
  tag="${tag#refs/tags/}"
  tag="${tag%"$DRY_RUN_SUFFIX"}"
  echo "${tag#v}"
}

detect_dry_run() {
  local tag="${1:?tag required}"
  [[ "$tag" == *"$DRY_RUN_SUFFIX" ]] && echo true || echo false
}

verify_tag_version() {
  local tag_version pkg_version
  tag_version=$(strip_tag "${1:?tag required}")
  pkg_version=$(node -p "require('$ROOT_DIR/backend/package.json').version")
  if [[ "$tag_version" != "$pkg_version" ]]; then
    echo "Tag version '$tag_version' does not match backend/package.json version '$pkg_version'" >&2
    exit 1
  fi
  echo "Tag matches package.json version $pkg_version"
}

publish() {
  local tag="${1:?tag required}"
  : "${REGISTRY:?REGISTRY must be set}"
  if [[ -z "${NPMRC_FILE:-}" || ! -f "$NPMRC_FILE" ]]; then
    echo "NPMRC_FILE must point to an .npmrc with the private registry config" >&2
    exit 1
  fi

  local version image
  version=$(strip_tag "$tag")
  image="$REGISTRY/ffmpeg-api:$version"

  cd "$ROOT_DIR"
  DOCKER_BUILDKIT=1 docker build \
    --secret id=npmrc,src="$NPMRC_FILE" \
    -f backend/Dockerfile \
    -t "$image" \
    --build-arg "COMMIT=$(git rev-parse HEAD)" \
    --build-arg "BRANCH=$tag" \
    .
  docker push "$image"
}

case "${1:-}" in
  detect-dry-run) detect_dry_run "${2:-}" ;;
  verify-tag-version) verify_tag_version "${2:-}" ;;
  publish) publish "${2:-}" ;;
  *) echo "Usage: $0 {detect-dry-run|verify-tag-version|publish} <tag>" >&2; exit 2 ;;
esac

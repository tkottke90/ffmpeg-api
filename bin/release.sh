#!/usr/bin/env bash
# Mechanical release steps shared by the /release skill (local) and
# .github/workflows/release.yaml (CI). One phase per deterministic unit of work,
# so a failure always lands on a clearly-named step. The changelog prose is NOT
# written here (needs judgment) - `changelog-range` only gathers the raw material.
#
# Local phases (used by the skill):
#   preflight                      clean tree, gh authenticated, on main
#   pkg-info                       prints NAME= and CURRENT_VERSION=
#   build-guard                    builds the UI + API; fails before anything permanent happens
#   bump-version <bump> [--dry-run]  bump = major|minor|patch|x.y.z; prints NEW_TAG= / NEW_VERSION=
#   changelog-range <tag>          prints previous tag and commits since
#   publish <tag> <changelog>      pushes branch + tag (triggers CI); creates the GitHub Release
#
# CI phases (used by release.yaml):
#   detect-dry-run <tag>           prints "true"/"false"
#   verify-tag-version <tag>       fails unless the tag matches backend/package.json
#   build-ui                       builds the frontend and copies it into backend/public
#   docker-publish <tag>           builds the API image and pushes <version> and latest to the Zot registry
#   docker-save <tag> <outfile>    saves the image as a tarball
#   upload-asset <tag> <file>      attaches a file to the GitHub Release (retries while it propagates)
#
# Env for docker-publish: REGISTRY (host[:port]), NPMRC_FILE (private npm registry config)
set -euo pipefail

ROOT_DIR=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." &>/dev/null && pwd)
cd "$ROOT_DIR"

IMAGE_NAME="ffmpeg-api"

# Anchored with a required trailing digit run so it never matches a real
# prerelease tag such as v1.2.0-rc.1. Dry-run tags look like v1.2.0-dry-run-1700000000
is_dry_run_tag() {
  [[ "$1" =~ -dry-run-[0-9]+$ ]]
}

# v1.2.3 / refs/tags/v1.2.3 / v1.2.3-dry-run-123 -> 1.2.3
tag_version() {
  local tag="${1:?tag required}"
  tag="${tag#refs/tags/}"
  tag="${tag%%-dry-run-*}"
  echo "${tag#v}"
}

pkg_version() {
  node -p "require('./backend/package.json').version"
}

# Image references must not include a URL scheme, so tolerate REGISTRY being
# set as https://host[:port]/ and reduce it to host[:port]
registry_host() {
  : "${REGISTRY:?REGISTRY must be set}"
  local host="${REGISTRY#*://}"
  echo "${host%/}"
}

# image_ref <tag> [image-tag]  - image-tag defaults to the version from <tag>
image_ref() {
  echo "$(registry_host)/$IMAGE_NAME:${2:-$(tag_version "$1")}"
}

phase="${1:-}"
shift || true

case "$phase" in

preflight)
  fail=0
  if [ -n "$(git status --porcelain)" ]; then
    echo "FAIL: working tree is not clean - commit or stash changes first" >&2
    fail=1
  fi
  if ! gh auth status >/dev/null 2>&1; then
    echo "FAIL: gh CLI is not authenticated - run 'gh auth login'" >&2
    fail=1
  fi
  branch=$(git rev-parse --abbrev-ref HEAD)
  echo "BRANCH=$branch"
  if [ "$branch" != "main" ]; then
    echo "FAIL: releases must be cut from main (current branch: $branch)" >&2
    fail=1
  fi
  [ "$fail" = "0" ] || exit 1
  echo "OK: preflight checks passed"
  ;;

pkg-info)
  echo "NAME=$IMAGE_NAME"
  echo "CURRENT_VERSION=$(pkg_version)"
  ;;

build-ui)
  npm run build -w frontend
  rm -rf backend/public
  cp -R frontend/dist backend/public
  echo "OK: frontend copied to backend/public"
  ;;

build-guard)
  "$0" build-ui
  npm run build -w backend
  echo "OK: build guard passed (frontend + backend built)"
  ;;

bump-version)
  bump="${1:?usage: bump-version <major|minor|patch|x.y.z> [--dry-run]}"
  dry="${2:-}"
  new_version=$(node -e '
    const bump = process.argv[1];
    const [maj, min, pat] = require("./backend/package.json").version.split(".").map(Number);
    const table = { major: `${maj + 1}.0.0`, minor: `${maj}.${min + 1}.0`, patch: `${maj}.${min}.${pat + 1}` };
    if (/^v?\d+\.\d+\.\d+$/.test(bump)) console.log(bump.replace(/^v/, ""));
    else if (table[bump]) console.log(table[bump]);
    else { console.error(`unknown bump type: ${bump}`); process.exit(1); }
  ' "$bump")
  if [ "$dry" = "--dry-run" ]; then
    new_tag="v${new_version}-dry-run-$(date +%s)"
    git tag "$new_tag"
  else
    # backend and frontend share one version; the workspace root has none.
    npm version "$new_version" --no-git-tag-version -w backend -w frontend >/dev/null
    git add package-lock.json backend/package.json frontend/package.json
    git commit -m "chore: release v${new_version}" >/dev/null
    new_tag="v${new_version}"
    git tag -a "$new_tag" -m "$new_tag"
  fi
  echo "NEW_TAG=$new_tag"
  echo "NEW_VERSION=$new_version"
  ;;

changelog-range)
  tag="${1:?usage: changelog-range <tag>}"
  prev=$(git describe --tags --abbrev=0 --exclude '*-dry-run-*' "${tag}^" 2>/dev/null || true)
  if [ -n "$prev" ]; then
    echo "PREVIOUS_TAG=$prev"
    git log --no-merges --pretty='format:%h %s' "$prev..$tag"
  else
    echo "PREVIOUS_TAG=none (first release)"
    git log --no-merges --pretty='format:%h %s' "$tag"
  fi
  echo
  ;;

publish)
  tag="${1:?usage: publish <tag> <changelog-file>}"
  notes="${2:?usage: publish <tag> <changelog-file>}"
  branch=$(git rev-parse --abbrev-ref HEAD)
  echo "==> git push origin $branch"
  git push origin "$branch"
  echo "==> git push origin $tag"
  git push origin "$tag"
  if is_dry_run_tag "$tag"; then
    echo "SKIP: $tag is a dry-run tag - no GitHub Release created"
  else
    echo "==> gh release create $tag"
    gh release create "$tag" --title "$tag" --notes-file "$notes"
  fi
  ;;

detect-dry-run)
  is_dry_run_tag "${1:?usage: detect-dry-run <tag>}" && echo true || echo false
  ;;

verify-tag-version)
  tag="${1:?usage: verify-tag-version <tag>}"
  if is_dry_run_tag "$tag"; then
    echo "SKIP: $tag is a dry-run tag - package.json is never bumped for these"
  else
    version=$(pkg_version)
    if [ "$(tag_version "$tag")" != "$version" ]; then
      echo "FAIL: tag $tag does not match backend/package.json version $version" >&2
      exit 1
    fi
    echo "OK: tag $tag matches backend/package.json version $version"
  fi
  ;;

docker-publish)
  tag="${1:?usage: docker-publish <tag>}"
  if [[ -z "${NPMRC_FILE:-}" || ! -f "$NPMRC_FILE" ]]; then
    echo "NPMRC_FILE must point to an .npmrc with the private registry config" >&2
    exit 1
  fi
  [ -d backend/public ] || { echo "backend/public missing - run 'build-ui' first" >&2; exit 1; }
  image=$(image_ref "$tag")
  latest=$(image_ref "$tag" latest)
  DOCKER_BUILDKIT=1 docker build \
    --secret id=npmrc,src="$NPMRC_FILE" \
    -f backend/Dockerfile \
    -t "$image" \
    -t "$latest" \
    --build-arg "COMMIT=$(git rev-parse HEAD)" \
    --build-arg "BRANCH=$tag" \
    .
  docker push "$image"
  docker push "$latest"
  ;;

docker-save)
  tag="${1:?usage: docker-save <tag> <outfile>}"
  outfile="${2:?usage: docker-save <tag> <outfile>}"
  docker save "$(image_ref "$tag")" -o "$outfile"
  ;;

upload-asset)
  tag="${1:?usage: upload-asset <tag> <file>}"
  file="${2:?usage: upload-asset <tag> <file>}"
  # The release is created locally right after the tag push, so CI can get here first
  for attempt in 1 2 3 4 5 6; do
    if gh release upload "$tag" "$file" --clobber; then
      exit 0
    fi
    echo "Release $tag not ready (attempt $attempt/6), retrying in 10s..." >&2
    sleep 10
  done
  echo "FAIL: could not upload $file to release $tag" >&2
  exit 1
  ;;

*)
  echo "Usage: $0 <phase> [args] (see header for phases)" >&2
  exit 2
  ;;
esac

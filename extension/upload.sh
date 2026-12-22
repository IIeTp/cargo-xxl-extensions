#!/usr/bin/env bash
# Upload only the explicit files below. Never replace a package already in use.
set -euo pipefail
tag=$1
[[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ "$GITHUB_REPOSITORY" == "IIeTp/cargo-xxl-extensions" ]]
release_id=$(gh release view "$tag" --json databaseId -q .databaseId)
[[ "$release_id" =~ ^[0-9]+$ ]]
upload() {
  local asset=$1 type=$2
  curl --silent --show-error --fail --output /dev/null \
    -H "Authorization: Bearer $GH_TOKEN" -H "Content-Type: $type" \
    --data-binary "@$asset" \
    "https://uploads.github.com/repos/$GITHUB_REPOSITORY/releases/$release_id/assets?name=$asset"
}
case "$2" in
  chrome)
    sha256sum CargoXXL-Chrome-Linux.crx updates.xml > SHA256SUMS-Linux
    upload CargoXXL-Chrome-Linux.crx application/x-chrome-extension
    upload SHA256SUMS-Linux text/plain
    # Advertise the new version only after the package is downloadable.
    upload updates.xml application/xml
    ;;
  firefox)
    sha256sum CargoXXL-Firefox.xpi > CargoXXL-Firefox.xpi.sha256
    upload CargoXXL-Firefox.xpi application/x-xpinstall
    upload CargoXXL-Firefox.xpi.sha256 text/plain
    ;;
  *) exit 2 ;;
esac

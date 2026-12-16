#!/usr/bin/env bash
# Build the two installable zips into dist/. Usage: ./build.sh
# Re-export the catalogue first if the seed data changed: (cd ../scenefinder && node scripts/export-wp.mjs)
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
(cd plugin && zip -qr ../dist/scenefinder-core.zip scenefinder-core -x '*.DS_Store')
(cd theme && zip -qr ../dist/scenefinder-theme.zip scenefinder -x '*.DS_Store')
(cd brand && zip -qr ../dist/scenefinder-brand.zip svg png)
DOCS='SETUP.md CHANGELOG.md SEO-AUDIT.md PERFORMANCE-REPORT.md CONTENT-AUDIT.md TEST-REPORT.md'
cp $DOCS dist/
(cd dist && zip -q scenefinder-setup-all.zip scenefinder-core.zip scenefinder-theme.zip scenefinder-brand.zip $DOCS)
ls -l dist | awk 'NR>1 {print $5, $9}'

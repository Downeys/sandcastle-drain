#!/usr/bin/env bash
# Runs both candidates against the fixture and scores them against expected.json.
# package.json pins typescript@7.1.1-rc; README.md says how to rerun the 7.0.2 and swc cases.
set -u
cd "$(dirname "$0")"
mkdir -p out
echo "node $(node --version), typescript $(npx tsc --version), $(uname -s)"
npx tsc -p tsconfig.json && echo "fixture typechecks"

npx depcruise --config .dependency-cruiser.mjs src test > out/depcruise.txt 2>&1
echo "depcruise exit code: $? ($(tail -n 2 out/depcruise.txt | head -n 1))"
npx depcruise --config .dependency-cruiser.mjs -T json src test > out/depcruise.raw.json 2>/dev/null
node depcruise-adapter.mjs out/depcruise.raw.json out/depcruise.json > /dev/null
node score.mjs "dependency-cruiser" out/depcruise.json

npx oxlint -c .oxlintrc.json -f json src test > out/oxlint.raw.json 2>/dev/null
echo "oxlint exit code: $?"
node oxlint-adapter.mjs out/oxlint.raw.json out/oxlint.json > /dev/null
node score.mjs "oxlint no-restricted-imports" out/oxlint.json

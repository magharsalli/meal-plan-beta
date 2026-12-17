#!/usr/bin/env bash
# The same gate as GitHub Actions (.github/workflows/ci.yml), run locally.
set -e
python tools/recipes_build.py --check-all
node tests/engine.test.mjs
node tests/cooking.test.mjs
node tests/v2.test.mjs
node tests/slots.test.mjs
cp data/recipes.json /tmp/before.json
python tools/recipes_build.py --build
node tools/check_deterministic.mjs /tmp/before.json data/recipes.json
echo "CI ok"

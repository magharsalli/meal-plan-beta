#!/usr/bin/env bash
# The same gate as GitHub Actions (.github/workflows/ci.yml), run locally.
set -e
python tools/recipes_build.py --check-all
node tests/engine.test.mjs
node tests/cooking.test.mjs
node tests/v2.test.mjs
node tests/slots.test.mjs
SCRATCH="$LOCALAPPDATA/hermes/cache/scratch"
mkdir -p "$SCRATCH"
cp data/recipes.json "$SCRATCH/before.json"
python tools/recipes_build.py --build
python tools/supabase_sync.py --snapshot
node tools/check_deterministic.mjs "$SCRATCH/before.json" data/recipes.json
echo "CI ok"

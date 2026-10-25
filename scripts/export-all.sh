#!/usr/bin/env bash
# Exports every Spine skeleton found below the given roots with the bonework CLI and prints a report.
#
#   scripts/export-all.sh "<root1;root2;...>" <outDir>
#
# Each skeleton goes to <outDir>/<parent folder>_<file stem> (sanitised; a number is appended on a clash).
# Exit code: 0 when the report was produced (even if some exports failed), 2 on a wrong command line.
set -u

if [ "$#" -ne 2 ] || [ -z "$1" ] || [ -z "$2" ]; then
  echo 'Usage: scripts/export-all.sh "<root1;root2;...>" <outDir>' >&2
  exit 2
fi
roots_arg=$1
out_dir=$2

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
mkdir -p "$out_dir" || exit 2
out_dir=$(cd "$out_dir" && pwd)
cd "$repo" || exit 2

# Split the roots on ';' (a ':' would clash with Windows drive letters).
IFS=';' read -r -a roots <<< "$roots_arg"
clean_roots=()
for r in "${roots[@]}"; do [ -n "$r" ] && clean_roots+=("$r"); done
if [ "${#clean_roots[@]}" -eq 0 ]; then
  echo 'No root folders given.' >&2
  exit 2
fi

list=$(npx --no-install tsx scripts/list-skeletons.ts "${clean_roots[@]}") || { echo 'Could not list skeletons.' >&2; exit 2; }
if [ -z "$list" ]; then
  echo 'No Spine skeleton files found.'
  exit 0
fi

sanitize() { printf '%s' "$1" | sed 's/[^A-Za-z0-9._-]/_/g'; }
lower() { printf '%s' "$1" | tr 'A-Z' 'a-z'; }

used=$'\n'
sources=''
ok=0
failed=0
report=''
while IFS= read -r file; do
  file=${file%$'\r'}
  [ -z "$file" ] && continue
  stem=$(basename "$file"); stem=${stem%.[jJ][sS][oO][nN]}
  parent=$(basename "$(dirname "$file")")
  if [ "$(lower "$parent")" = "$(lower "$stem")" ]; then base=$(sanitize "$stem"); else base="$(sanitize "$parent")_$(sanitize "$stem")"; fi
  base=${base:-skeleton}
  folder=$base
  n=2
  while [[ "$used" == *$'\n'"$(lower "$folder")"$'\n'* ]]; do folder="${base}-$n"; n=$((n + 1)); done
  used="$used$(lower "$folder")"$'\n'

  output=$(npm run --silent bonework -- export "$file" "$out_dir/$folder" 2>&1)
  code=$?
  if [ "$code" -eq 0 ]; then
    ok=$((ok + 1))
    report="$report$(printf '%-48s | ok' "$folder")"$'\n'
  else
    failed=$((failed + 1))
    first=$(printf '%s\n' "$output" | tr -d '\r' | grep -m1 -i 'error' || true)
    [ -z "$first" ] && first=$(printf '%s\n' "$output" | tr -d '\r' | grep -m1 . || true)
    report="$report$(printf '%-48s | error: %s' "$folder" "${first#error: }")"$'\n'
    sources="$sources$folder <- $file"$'\n'
  fi
done <<< "$list"

printf '%-48s | %s\n' 'name' 'result'
printf '%s\n' "$report"
if [ -n "$sources" ]; then
  echo 'Failed sources:'
  printf '%s' "$sources"
  echo
fi
echo "$ok ok, $failed failed (output in $out_dir)"
exit 0

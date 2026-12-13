#!/usr/bin/env bash
# Drafts live in a private repository, not in this one.
#
# This repository is public, and `draft: true` only keeps a post off the built
# site: a committed draft can still be read on GitHub. So draft content is
# kept out of this repository and saved, with its history, to a private one:
# nadzinski/nadiawadzinski.github.io-drafts.
#
# Both repositories use this folder. The private one's git directory is
# .git/drafts, inside this repository's .git, so neither this repository nor
# the dev server ever sees it. It tracks only draft content:
#
#   - every post in src/content/writing/ whose front matter has draft: true
#   - that post's figures, src/figures/<post>/
#   - figure-drafts/, the figure staging area
#
# This repository ignores the same paths (a block this script writes in
# .git/info/exclude, which is local and never committed), and its hooks
# (scripts/git-hooks) refuse to commit or push them. See "Drafts" in README.md.
#
# Usage: scripts/drafts.sh <command>
#   setup [url]   once per clone: connect to the private repository, or restore
#                 the drafts from it; install the hooks; write the ignore list
#   status        draft changes since the last save
#   save [msg]    commit every draft change to the private repository and push
#   log           the private repository's history
#   paths         the draft paths, one per line
#   check-staged  for the pre-commit hook: fail if draft content is staged here
#   check-push    for the pre-push hook: fail if a commit being pushed has draft content
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"
GD="$ROOT/.git/drafts"
DEFAULT_URL=git@github.com:nadzinski/nadiawadzinski.github.io-drafts.git
d() { git --git-dir="$GD" --work-tree="$ROOT" "$@"; }
need_repo() { [ -d "$GD" ] || { echo "No drafts repository here yet: run scripts/drafts.sh setup" >&2; exit 1; }; }

# Succeeds if the Markdown on stdin has draft: true in its front matter.
is_draft() { awk 'NR == 1 { if ($0 != "---") exit; next } $0 == "---" { exit } /^draft:[ \t]*true[ \t]*(#.*)?$/ { found = 1; exit } END { exit !found }'; }

# The post a file under src/figures/ belongs to, as its path in src/content/writing (without extension).
slug_of_post() { local s=${1#src/content/writing/}; echo "${s%.*}"; }
post_of_figure() { local s=${1#src/figures/}; echo "src/content/writing/${s%/*}"; }

draft_posts() {
  find src/content/writing -type f \( -name '*.md' -o -name '*.mdx' \) 2>/dev/null | sort | while read -r f; do
    if is_draft < "$f"; then echo "$f"; fi
  done
}

paths() {
  echo figure-drafts/
  draft_posts | while read -r f; do echo "$f"; echo "src/figures/$(slug_of_post "$f")/"; done
}

# The draft paths that exist, as an array in LIST.
existing() {
  LIST=()
  local p
  while read -r p; do if [ -e "$p" ]; then LIST+=("$p"); fi; done < <(paths)
}

write_exclude() {
  local ex="$ROOT/.git/info/exclude" tmp
  mkdir -p "$ROOT/.git/info"; touch "$ex"
  tmp=$(mktemp)
  awk '/^# >>> drafts/ { skip = 1 } !skip { print } /^# <<< drafts/ { skip = 0 }' "$ex" > "$tmp"
  {
    echo '# >>> drafts: written by scripts/drafts.sh; this content lives in the private drafts repository'
    paths | sed 's|^|/|'
    echo '# <<< drafts'
  } >> "$tmp"
  mv "$tmp" "$ex"
}

setup() {
  local url=${1:-}
  if [ ! -d "$GD" ]; then
    url=${url:-$DEFAULT_URL}
    if [ -n "$(git ls-remote "$url" 2>/dev/null)" ]; then
      git clone --quiet --bare "$url" "$GD"
      d read-tree HEAD
      # Put back the saved drafts that aren't here; never overwrite a file that is.
      d checkout-index --all 2>/dev/null || true
      echo "Restored the drafts from $url."
    else
      git init --quiet --bare -b main "$GD"
      d remote add origin "$url"
      echo "Connected an empty drafts repository to $url; scripts/drafts.sh save makes the first commit."
    fi
  elif [ -n "$url" ]; then
    d remote set-url origin "$url"
  fi
  d config status.showUntrackedFiles no
  git config core.hooksPath scripts/git-hooks
  write_exclude
  echo "Hooks installed; draft paths ignored by this repository:"
  paths | sed 's/^/  /'
}

status() {
  need_repo; write_exclude
  local p; local -a all=()
  while read -r p; do all+=("$p"); done < <(paths)
  local out; out=$(d status --short --untracked-files=all -- "${all[@]}" 2>/dev/null; d status --short --untracked-files=no)
  if [ -z "$out" ]; then echo "Drafts: nothing changed since the last save."; else echo "$out" | sort -u; fi
}

save() {
  need_repo; write_exclude
  existing
  if [ ${#LIST[@]} -gt 0 ]; then d add -A -- "${LIST[@]}"; fi
  # Changes to anything saved before, such as a post that has since been published.
  d add -u
  if d diff --cached --quiet; then
    echo "Drafts: no changes to save."
  else
    d commit --quiet -m "${1:-Save drafts $(date '+%Y-%m-%d %H:%M')}"
    d log -1 --format='Saved %h %s' --shortstat
  fi
  d push --quiet origin HEAD:main && echo "Pushed to $(d remote get-url origin)."
}

# Files committed (or staged) that are draft content. Reads "path<TAB>source" lines on stdin,
# where source is ":" for the index or a commit id; prints the offending paths.
offending() {
  local f at post
  while IFS=$'\t' read -r f at; do
    case "$f" in
      figure-drafts/*) echo "$f" ;;
      src/content/writing/*.md | src/content/writing/*.mdx)
        if git show "$at$f" 2>/dev/null | is_draft; then echo "$f"; fi ;;
      src/figures/*/*)
        post=$(post_of_figure "$f")
        for ext in md mdx; do
          if git show "$at$post.$ext" 2>/dev/null | is_draft || { [ "$at" = ":" ] && [ -f "$post.$ext" ] && is_draft < "$post.$ext"; }; then echo "$f"; break; fi
        done ;;
    esac
  done
}

refuse() {
  echo "Refusing: this is draft content, and this repository is public." >&2
  sed 's/^/  /' >&2
  echo "Save drafts to the private repository with scripts/drafts.sh save. To publish a post, set draft: false first. (See \"Drafts\" in README.md.)" >&2
  exit 1
}

check_staged() {
  local bad
  bad=$(git diff --cached --name-only --diff-filter=ACMR | sed 's/$/	:/' | offending)
  if [ -n "$bad" ]; then echo "$bad" | refuse; fi
}

check_push() {
  local remote=${1:-origin} lref lsha rref rsha range c bad=""
  while read -r lref lsha rref rsha; do
    case "$lsha" in 0000000000000000000000000000000000000000) continue ;; esac
    case "$rsha" in 0000000000000000000000000000000000000000) range="$lsha --not --remotes=$remote" ;; *) range="$rsha..$lsha" ;; esac
    for c in $(git rev-list $range); do
      bad+=$(git diff-tree -r --no-commit-id --name-only --diff-filter=ACMR --root "$c" | sed "s/\$/	$c:/" | offending | sed "s/\$/  (in $(git rev-parse --short "$c"))/")
    done
  done
  if [ -n "$bad" ]; then echo "$bad" | refuse; fi
}

case "${1:-status}" in
  setup) shift; setup "${1:-}" ;;
  status) status ;;
  save) shift; save "${1:-}" ;;
  log) need_repo; d log --format='%h %ad %s' --date=format:'%Y-%m-%d %H:%M' ;;
  paths) paths ;;
  check-staged) check_staged ;;
  check-push) shift; check_push "$@" ;;
  *) sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//'; exit 1 ;;
esac

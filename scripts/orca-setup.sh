#!/usr/bin/env bash
# Universal Orca.dev Worktree Setup Script
# Safe & fast: reuses main worktree .venv/node_modules when possible and links gitignored .env files without printing secrets.
set -euo pipefail

WORKTREE_DIR="$(pwd)"
MAIN_REPO="$(git worktree list --porcelain 2>/dev/null | awk '/^worktree /{print $2; exit}' || echo "$WORKTREE_DIR")"

echo "[orca-setup] Worktree: $WORKTREE_DIR"
echo "[orca-setup] Main repo: $MAIN_REPO"

# 1. Link gitignored local env & credentials from main worktree (if absent in new worktree)
if [[ "$WORKTREE_DIR" != "$MAIN_REPO" ]]; then
  for env_file in .env .env.local .env.test; do
    if [[ ! -e "$WORKTREE_DIR/$env_file" && -e "$MAIN_REPO/$env_file" ]]; then
      ln -s "$MAIN_REPO/$env_file" "$WORKTREE_DIR/$env_file"
      echo "[orca-setup] Linked $env_file from main repo"
    fi
  done

  if [[ ! -e "$WORKTREE_DIR/credentials" && -d "$MAIN_REPO/credentials" ]]; then
    ln -s "$MAIN_REPO/credentials" "$WORKTREE_DIR/credentials"
    echo "[orca-setup] Linked credentials/ from main repo"
  fi
fi

# 2. Python project setup (salon-voice-ai-receptionist & Python microservices)
if [[ -f "$WORKTREE_DIR/requirements.txt" || -f "$WORKTREE_DIR/pyproject.toml" ]]; then
  if [[ ! -d "$WORKTREE_DIR/.venv" ]]; then
    if [[ "$WORKTREE_DIR" != "$MAIN_REPO" && -d "$MAIN_REPO/.venv" ]]; then
      ln -s "$MAIN_REPO/.venv" "$WORKTREE_DIR/.venv"
      echo "[orca-setup] Reused .venv from main repo"
    else
      python3 -m venv "$WORKTREE_DIR/.venv"
      "$WORKTREE_DIR/.venv/bin/python" -m pip install -q --upgrade pip
      if [[ -f "$WORKTREE_DIR/requirements.txt" ]]; then
        "$WORKTREE_DIR/.venv/bin/python" -m pip install -q -r "$WORKTREE_DIR/requirements.txt"
      fi
      echo "[orca-setup] Created fresh .venv and installed dependencies"
    fi
  fi
fi

# 3. Node.js / Next.js project setup (for your frontend / SaaS repos)
if [[ -f "$WORKTREE_DIR/package.json" ]]; then
  if [[ ! -d "$WORKTREE_DIR/node_modules" ]]; then
    if [[ "$WORKTREE_DIR" != "$MAIN_REPO" && -d "$MAIN_REPO/node_modules" ]]; then
      ln -s "$MAIN_REPO/node_modules" "$WORKTREE_DIR/node_modules"
      echo "[orca-setup] Reused node_modules from main repo"
    elif command -v pnpm >/dev/null 2>&1 && [[ -f "$WORKTREE_DIR/pnpm-lock.yaml" ]]; then
      pnpm install --frozen-lockfile
    elif command -v npm >/dev/null 2>&1; then
      npm install --no-audit --no-fund
    fi
  fi
fi

echo "[orca-setup] Ready."

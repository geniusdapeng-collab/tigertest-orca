#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../governance"
pnpm setup
printf '%s\n' '已完成数据库迁移。配置首位管理员后，以 pnpm preview:all 启动 TigerTest ORCA。'

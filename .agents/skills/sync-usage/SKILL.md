---
name: sync-usage
description: 扫描当前电脑的 Antigravity、Codex、Claude Code 本地会话日志，更新本机 Token 统计并同步到 Git 仓库与 GitHub Pages 看板数据。当用户要求“更新用量”、“同步 token”、“统计本机 token”时使用。
---

# Sync AI Token Usage

1. 检查 `~/.ai-token-tracker/config.json` 是否已保存本机设备名（`host`）。首次在新电脑运行可传入 `--host <电脑名称>` 持久化保存。
2. 运行 `node scripts/sync.mjs`（若未配置 Git 远程则依次运行 `node scripts/collect.mjs` 和 `node scripts/build-all.mjs`）。
   - 注意：读取 `~/.gemini/antigravity*/brain` 等跨会话目录在沙箱下可能遇到 `EPERM`，若受限请在沙箱外执行该命令。
3. 向用户汇报本次更新后的设备名、活跃天数及各平台/模型的 Token 汇总。

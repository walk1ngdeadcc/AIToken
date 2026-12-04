# AI-Token Tracker

跨设备汇总并可视化 **Antigravity**、**Codex**、**Claude Code** 的本地会话 Token 用量（零第三方依赖、纯脱敏统计数字、可直接部署 GitHub Pages）。

## 特性

- **四端自动解析与口径对齐**：
  - **Antigravity**：扫描 `~/.gemini/antigravity*/brain/*/.system_generated/logs/transcript.jsonl`
  - **Codex**：扫描 `~/.codex/sessions/` 与 `~/.codex/archived_sessions/`（自动解压 `.jsonl.zst` 归档，兼容新旧 `token_usage_record` 与 `token_count` 格式，并自动拆分 `uncached_input` 防双倍计数）
  - **Claude Code**：扫描 `~/.claude/projects/` 与 `~/.config/claude/projects/`（自动对流式多块 `message.id` 去重，记录缓存读取与缓存写入）
  - **DeepSeek API 账单导入**：通过 `node scripts/import-deepseek.mjs <导出的账单目录...>` 一键导入开放平台月度 CSV，自动剔除 `user_id` / `api_key` 等敏感字段，按日期幂等合并到 `data/imports/deepseek.json`（同时本地扫描器会自动跳过本地客户端中的 `deepseek-*` 模型，防止与云端账单重复累计）
- **防冲突多电脑架构**：每台电脑仅维护 `data/hosts/<电脑名>.json`，汇总脚本自动生成 `docs/data/all.json` 与离线可用的 `docs/data/all.js`。
- **防清理本地账本**：在本机 `~/.ai-token-tracker/` 记录已扫描会话摘要（不上传 Git），即便客户端后续清理旧日志，历史日期统计也不会丢失。
- **多维可视化看板 (`docs/index.html`)**：
  - GitHub 风格年度每日热力图（支持切换年份与日期下钻）
  - **日 / 周 / 月 / 年** 趋势堆叠柱状图（支持按 **模型 / 电脑 / 来源工具** 切换分组）
  - 支持切换 **总 Token（含缓存）**、**实际净消耗（不含缓存读取）**、**调用次数** 口径
  - 双击本地 `docs/index.html` 即可直接离线预览，推送到 GitHub 后自动支持 GitHub Pages 在线访问

---

## 日常使用（主动让 AI 跑）

在任意电脑打开本仓库（无论是用 Antigravity、Codex 还是 Claude Code），直接对 AI 说：

> **“帮我同步一下本机 token 用量”**

或者手动在终端执行：

```bash
# 首次在一台新电脑运行，绑定这台电脑在图表中的显示名称（只需指定一次，会自动记住）
node scripts/sync.mjs --host MacBookPro

# 之后每次同步只需运行
node scripts/sync.mjs
```

> **运行环境要求**：Node.js `>= 22.15`（推荐，原生支持解压 Codex 的 `.jsonl.zst` 归档；若 Node 版本较低，系统安装 `zstd` 命令行或 Python `zstandard` 库亦可自动回退解压）。

---

## 开启 GitHub Pages

1. 在 GitHub 创建一个公开仓库（仓库中仅含日期、设备名、模型名与纯数字统计，无任何隐私内容），绑定并推送：
   ```bash
   git remote add origin <你的仓库地址>
   git push -u origin main
   ```
2. 进入 GitHub 仓库 **Settings → Pages**：
   - **Source** 选择 `Deploy from a branch`
   - **Branch** 选择 `main`，目录选择 **`/docs`**，点击 **Save** 即可在线访问。

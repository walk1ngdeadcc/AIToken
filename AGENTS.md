# AI-Token — Agent Instructions

本仓库用于汇总并可视化多台电脑上的 **Antigravity**、**Codex**、**Claude Code** 本地会话及 **DeepSeek 开放平台** 导出账单的 Token 用量。

## 当用户提供 DeepSeek 导出的账单目录/CSV 时

运行脱敏导入命令（会自动剥离 `user_id` 和 `api_key`，按日期幂等覆盖合并到 `data/imports/deepseek.json` 并重新构建看板数据）：
```bash
node scripts/import-deepseek.mjs <导出的目录或CSV路径...>
```
然后通过 `node scripts/sync.mjs`（或 `git add data docs/data && git commit && git push`）提交。

## 当用户要求“更新/同步 Token 用量”时

请按以下步骤执行（全程使用 Node.js 内置模块，零第三方依赖）：

1. **检查本机是否已绑定设备名称**：
   检查 `~/.ai-token-tracker/config.json` 是否存在。
   - 若不存在且用户指定了名字（如 `MacMini`），运行：
     ```bash
     node scripts/collect.mjs --host <设备名>
     ```
   - 若不存在且用户未指定名字，先询问用户希望在图表中如何命名当前电脑（例如 `MacBookPro`、`WinDesktop`），或告知将默认使用系统主机名。

2. **执行一键采集、合并与 Git 同步**：
   - 如果仓库已配置远程 `origin`：
     ```bash
     node scripts/sync.mjs
     ```
     （该命令会自动执行：`git pull --rebase --autostash` → 扫描本机三端日志更新 `data/hosts/<host>.json` → 重新聚合生成 `docs/data/all.json` 与 `docs/data/all.js` → `git commit` → `git push`）
   - 如果尚未绑定远程仓库或仅需本地更新：
     ```bash
     node scripts/collect.mjs
     node scripts/build-all.mjs
     ```

3. **汇报结果**：
   将脚本输出的本机各平台（Antigravity / Codex / Claude）最新累计 Token 摘要告知用户。

## 注意事项（沙箱权限）
- 采集脚本需要读取用户主目录下的 `~/.gemini/antigravity*/brain/`、`~/.codex/`、`~/.claude/` 以及读写 `~/.ai-token-tracker/`。
- 如果在沙箱内运行报 `EPERM` / `Operation not permitted`，请请求非沙箱权限重新执行 `node scripts/collect.mjs` 或 `node scripts/sync.mjs`。
- 仓库 `data/` 与 `docs/data/` 中**仅允许存放脱敏聚合数字**（日期、设备名、工具来源、模型名、Token 计数），严禁写入任何对话文本、项目路径或密钥。

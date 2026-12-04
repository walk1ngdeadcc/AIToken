# AI-Token Tracker

跨设备汇总并可视化 **Antigravity**、**Codex**、**Claude Code** 本地会话与 **DeepSeek API** 账单的 Token 用量看板（零第三方依赖、纯脱敏统计数字、支持离线直开与 GitHub Pages 在线访问）。

---

## 一、首次发布到 GitHub（在当前第一台电脑执行一次）

1. 在 GitHub 新建一个公开仓库（例如 `AI-Token`，仓库内仅存日期、设备名、模型名与纯数字统计，不含任何对话内容或 Key）。
2. 绑定远程地址并推送：
   ```bash
   cd ~/Desktop/project/AI-Token
   git remote add origin https://github.com/walk1ngdeadcc/AIToken.git
   git push -u origin main
   ```
3. 开启在线看板：进入 GitHub 仓库 **Settings → Pages**，**Source** 选 `Deploy from a branch`，分支选 `main`、目录选 **`/docs`**，点击 **Save**。部署完成后即可通过 `https://walk1ngdeadcc.github.io/AIToken/` 访问。

---

## 二、换到另一台电脑怎么执行？

### 1. 新电脑首次接入（每台新电脑只需做一次）

确保新电脑已安装 **Git** 和 **Node.js**（推荐 `>= 22.15`，Windows / macOS / Linux 均通用）：

1. **克隆仓库到本地**：
   ```bash
   git clone https://github.com/walk1ngdeadcc/AIToken.git
   cd AIToken
   ```
2. **命名本机并完成首次采集推送（二选一）**：
   * **方式 A：直接让 AI 跑（推荐）**
     用 Antigravity、Codex 或 Claude Code 打开 `AI-Token` 目录，直接发一句话（仓库内已内置 `AGENTS.md`、`CLAUDE.md` 与技能说明，AI 会自动识别）：
     > **“把这台电脑命名为 `公司电脑` 并帮我同步 token 用量”**
     *(把 `公司电脑` 换成你想在图表里显示的名字，如 `WinDesktop`、`MacMini` 等；若 AI 提示需要沙箱外权限读取日志，点允许即可)*
   * **方式 B：手动在终端敲一行命令**
     ```bash
     node scripts/sync.mjs --host 公司电脑
     ```
     > `--host` 参数**只需在首次运行时传一次**，脚本会自动把名字记在这台电脑本机的 `~/.ai-token-tracker/config.json` 中，以后不用再传。

---

### 2. 日常在多台电脑之间切换更新

以后无论你在哪台已接入的电脑上用完了 AI，想更新总表时：

* **让 AI 跑**：打开本仓库目录，对任意 AI 说：
  > **“帮我同步一下 token 用量”**
* **或手动敲命令**：
  ```bash
  node scripts/sync.mjs
  ```

`sync.mjs` 会自动按顺序完成以下全部操作，无需手动干预 Git：
1. `git pull --rebase --autostash` 拉取其他电脑之前推送的最新数据；
2. 增量扫描当前电脑上的 Antigravity / Codex / Claude Code 本地日志，更新 `data/hosts/<本机名>.json`；
3. 自动合并所有电脑数据与 DeepSeek 账单，生成最新的 `docs/data/all.json` 和 `docs/data/all.js`；
4. 自动 `git commit` 并 `git push` 到 GitHub，几秒后在线热力图看板自动刷新。

---

### 3. 导入新的 DeepSeek 月度账单（在任意一台电脑操作均可）

去 [DeepSeek 开放平台](https://platform.deepseek.com/) 导出新月份的账单压缩包并解压后：

* **让 AI 跑**：把解压后的文件夹拖进对话框（或 `@` 引用），对 AI 说：
  > **“帮我把这个 DeepSeek 账单导入并同步”**
* **或手动敲命令**：
  ```bash
  node scripts/import-deepseek.mjs ~/Downloads/usage_data_2026-12*
  node scripts/sync.mjs
  ```
  > 导入脚本会自动剔除 CSV 中的 `user_id` 和 `api_key`，并按日期幂等覆盖合并到 `data/imports/deepseek.json`（即使重复导入同月份也不会翻倍）。

---

## 三、常见问题与注意事项

- **离线预览看板**：无需启动任何服务器，在任意电脑直接双击打开 `docs/index.html` 即可查看完整热力图与趋势图。
- **Codex 压缩归档解压**：Codex 会将旧会话压缩为 `.jsonl.zst`。Node.js `>= 22.15` 原生内置解压支持；如果某台电脑的 Node 版本较旧，安装命令行 `zstd`（如 `brew install zstd` / `winget install Facebook.zstd`）或 `pip install zstandard` 也会自动兼容。
- **客户端清理旧日志 / 重装系统会丢数据吗？**
  - 日常使用时，本机 `~/.ai-token-tracker/ledger-<电脑名>.json` 会持久保留所有已扫过的会话摘要，客户端清理旧日志不影响历史统计。
  - 如果某台电脑**重装了系统**，重新 `git clone` 后请使用**和原来相同的 `--host <电脑名>`** 初始化，脚本检测到本机无账本缓存时会自动继承 Git 仓库里该电脑已有的历史日期数据，不会冲掉旧记录。
- **DeepSeek 防重复计数**：当仓库中存在 `data/imports/deepseek.json` 云端总账时，本地扫描器会自动跳过 Claude Code / Codex 本地的 `deepseek-*` 模型调用记录，防止与云端账单重复相加。

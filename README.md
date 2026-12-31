## 本仓库由于版权原因, 不再维护

![pic](image.png)

![alt text](sticker.webp)

---

## 本 fork 自维护说明（腾讯云 SCF 自用部署）

上游停止维护，此 fork 仅用于自建 API 服务（腾讯云 SCF Web 函数）。

### 2026-12-31 更新

| 项 | 说明 |
|---|---|
| 解灰语音提示过滤 | 替代音源（酷我/波点等）拿不到整曲时下发的 11s 提示音（"酷我音乐"/"未登录"），按 URL rid + size/br 判定丢弃并换源；`util/index.js` 的 `matchByUnmProviders` 两阶段换源 + `normalizeUnblockResult` Range 体积探测 |
| `ENABLE_FLAC` | 设为 `false`：替代音源禁用 FLAC，其接口常回落成带语音提示的短音频 |
| 格式 | 全量 `pnpm lint-fix`，`pnpm lint` 0 错误 |

### 打包（控制台手动上传 zip）

```bash
bash scripts/make-scf-zip.sh ~/Work/安装/api-enhanced-v2-deploy.zip
```

脚本从 **git HEAD** 导出源码（`git archive`）、装 prod 依赖，并打两处 UNM 补丁（统一 5s 超时、并列码率按 size 取大），输出含 `node_modules` 的 zip。**改完代码必须先 commit 再打包**，否则导出的是旧代码。

旧包按约定归档到 `~/Work/安装/backups/`，命名 `api-enhanced-v2-deploy-YYYYMMDD-HHMM-prev.zip`。

### SCF 函数配置

| 项 | 值 |
|---|---|
| 函数类型 / 运行环境 | Web 函数 / Node.js 18 |
| 入口 / 端口 | `scf_bootstrap` → `node app.js` / 9000 |
| 部署方式 | 控制台手动上传 zip |
| 执行超时 | 建议 ≥ 30s（解灰需遍历多音源） |
| VPC / 网络服务协议 | 关闭 / 需勾选 |
| 环境变量 | `ENABLE_GENERAL_UNBLOCK=true`、`ENABLE_FLAC=false`、`ENABLE_PROXY` / `PROXY_URL`（按需） |

环境变量在「创建函数」表单里写入才可靠；对已运行实例做在线编辑可能不进入运行实例。

### 相关

- 部署与改动记录：`~/Work/安装/api-enhanced-解灰修复改动记录.md`
- 反代（剥离 SCF 网关 attachment 下载头）：`scripts/cf-reverse-proxy-worker.js`


---

## 本 fork 自维护说明（腾讯云 SCF 自用部署）

上游停止维护，此 fork 仅用于自建 API 服务（腾讯云 SCF Web 函数）。

### 2026-12-31 更新

| 项 | 说明 |
|---|---|
| 解灰语音提示过滤 | 替代音源（酷我/波点等）拿不到整曲时下发的 11s 提示音（"酷我音乐"/"未登录"），按 URL rid + size/br 判定丢弃并换源；`util/index.js` 的 `matchByUnmProviders` 两阶段换源 + `normalizeUnblockResult` Range 体积探测 |
| `ENABLE_FLAC` | 设为 `false`：替代音源禁用 FLAC，其接口常回落成带语音提示的短音频 |
| 格式 | 全量 `pnpm lint-fix`，`pnpm lint` 0 错误 |

### 打包（控制台手动上传 zip）

```bash
bash scripts/make-scf-zip.sh ~/Work/安装/api-enhanced-v2-deploy.zip
```

脚本从 **git HEAD** 导出源码（`git archive`）、装 prod 依赖，并打两处 UNM 补丁（统一 5s 超时、并列码率按 size 取大），输出含 `node_modules` 的 zip。**改完代码必须先 commit 再打包**，否则导出的是旧代码。

旧包按约定归档到 `~/Work/安装/backups/`，命名 `api-enhanced-v2-deploy-YYYYMMDD-HHMM-prev.zip`。

### SCF 函数配置

| 项 | 值 |
|---|---|
| 函数类型 / 运行环境 | Web 函数 / Node.js 18 |
| 入口 / 端口 | `scf_bootstrap` → `node app.js` / 9000 |
| 部署方式 | 控制台手动上传 zip |
| 执行超时 | 建议 ≥ 30s（解灰需遍历多音源） |
| VPC / 网络服务协议 | 关闭 / 需勾选 |
| 环境变量 | `ENABLE_GENERAL_UNBLOCK=true`、`ENABLE_FLAC=false`、`ENABLE_PROXY` / `PROXY_URL`（按需） |

环境变量在「创建函数」表单里写入才可靠；对已运行实例做在线编辑可能不进入运行实例。

### 相关

- 部署与改动记录：`~/Work/安装/api-enhanced-解灰修复改动记录.md`
- 反代（剥离 SCF 网关 attachment 下载头）：`scripts/cf-reverse-proxy-worker.js`

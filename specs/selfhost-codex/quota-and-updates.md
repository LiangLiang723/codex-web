# SSH 主机的 Codex 额度与版本

工作区账号菜单打开当前主机的「Codex 额度与更新」。SSH 工作区卡片提供同一入口，可在原对话上查看其他已登记主机。连接沿用已有主机验证和 MFA。打开、重试和检查只读，关闭不切换项目或 Thread。Web 登录账号与各 SSH 用户的 Codex 登录相互独立。

## 归属和接口

- 桌面和手机 Web 共用一个按登录连接、主机登记身份和端点隔离的面板。通过 `IPlatformService.sshWorkspace` 的可选打开操作和自托管工作台访问。只在打开时或用户要求时读取，额度和版本分别加载、失败和刷新。关闭时丢弃读数，重开重新查，不落库。界面不得把之前的可用额度当成实时授权。
- `POST /api/selfhost/codex` 接受正整数 `hostId` 和 `operation`。Gateway 在当前认证账号下核对主机，沿用共享 RPC、SSH 租约与已核验的主机指纹。服务端不接收用户提供的脚本、版本、包名、地址或 SSH 参数。
- `quota` 从该主机的默认账号请求 `account/rateLimits/read`，优先使用多组额度，兼容单组并去重。按实际时长显示各窗口剩余百分比和本地重置时间，保留套餐、积分、个人支出限额及可用重置次数，缺值不猜测。无额度时区分未登录、API Key、未提供数据及查询失败。只投影展示字段，不返回账号标识、登录文件、凭据、原始诊断或重置凭证。不购买、重置或消耗积分。
- `check` 通过同一个 `CODEX_BIN` 的 `app-server daemon version` 读取 CLI、运行中的 App Server 版本和管理方式。检查官方 `@openai/codex` 的 npm 稳定版，仓库不可访问时再查 OpenAI 的 GitHub 正式发布。两者均不可用仍展示本机版本。预览版本不做自动比较。仅可更新时签发一次性、短期、绑定本次用户、主机、连接世代、动作和版本的确认标识。
- `update` 仅额外接受 `confirmation`。用户看到主机、目标和可能中断任务的说明，再确认执行。Gateway 和连接准备共用按 SSH 账户串行的升级协调器。锁内复核版本、确认标识和已加载 Thread，拒绝运行中、状态未知或连接已替换的操作。更新期间阻止该远端在 Gateway 新开轮次。外部原生客户端仍由 Codex 管理。命令提交后断开浏览器不触发重复执行。
- CLI 落后时调用官方 `codex update`，由原生程序识别安装方式，可能同步更新服务。CLI 已就绪但受管服务仍落后时，另行确认 `codex app-server daemon update --from-cli --yes`，提示会固定到该 CLI 版本并重启。外部服务不接管，不主动降级。命令完成后重新读取两者版本，区分已更新、未生效、失败及无法核实。保持原有自动安装策略，安装 Web 新版本不会自动更新任一主机。

```mermaid
sequenceDiagram
  participant W as 桌面或手机 Web
  participant G as 已认证 Gateway
  participant C as 所选 SSH 账号的 Codex
  W->>G: 打开主机面板
  par 额度
    G->>C: 共享 App Server RPC 读取额度
    C-->>W: 经 Gateway 返回脱敏窗口与余额
  and 版本
    G->>C: 只读 CLI 和服务版本
    G-->>W: 当前版本、稳定版与可确认操作
  end
  W->>G: 显式确认一次更新
  G->>G: 消费标识，按目标串行并复核身份与版本
  G->>C: 查空闲状态，通过原 SSH 租约提交固定命令
  C-->>G: 官方更新器退出
  G->>C: 再读 CLI 和服务版本
  opt 运行版本已改变且旧 RPC 仍绑定
    G->>G: 按旧世代释放别名的 RPC，保留 SSH 与订阅归属
    G->>C: 下次读取或后台恢复使用新连接
  end
  G-->>W: 已核实结果或重查提示
```

## 验收场景

| 编号 | 操作及预期 |
| --- | --- |
| SH-QUOTA | 单组、多组、不同周期、零剩余、缺时间、无限额、API Key 和未登录，均不得用上下文用量代替。检查投影没有账号和凭据。 |
| SH-UPDATE | 检查和取消不安装。旧版本只允许官方更新。复读未变不能报成功，受管服务落后可独立同步，外部服务只读。服务重启后立即再查额度，不能复用已失效的代理。 |
| SH-UPDATE-GUARD | 伪造参数、跨主机、重复确认、换连接、版本改变、活动轮次和无法核实时不写入。并发别名串行，失败释放锁。 |
| SH-CODEX-WEB | 亮色桌面、暗色手机从两个入口打开，确认、取消、刷新、网络失败及晚到回包均不串主机，不改路由和草稿。账号菜单释放焦点后再打开面板，立即按 Esc 关闭后可再次操作账号菜单。 |

参考 [CodexBar 的额度来源](https://github.com/steipete/CodexBar/blob/main/docs/codex.md)、[CodexMonitor 版本更新](https://github.com/Dimillian/CodexMonitor/blob/main/src-tauri/src/shared/codex_update_core.rs)、[T3 Code 安装方式问题](https://github.com/pingdotgg/t3code/issues/5629)、[官方 CLI 更新动作](https://github.com/openai/codex/blob/main/codex-rs/tui/src/update_action.rs)、[官方 App Server](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) 和 [daemon 生命周期](https://github.com/openai/codex/blob/main/codex-rs/app-server-daemon/README.md)。

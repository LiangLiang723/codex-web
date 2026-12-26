# Self-hosted SSH Codex

## 多版本 App Server 与网关升级

Web 服务兼容由 SSH 主机自行维护的 Codex 0.170.0 起的已验证版本。更新 Gateway 不自动安装或重启主机上的 CLI。会话、审批、上下文和轮次归远端 Codex 所有。中心校验协议并保存按认证远端隔离的投影。浏览器不根据版本号推测模型或权限。

- 旧版 Turn 可省略 `clientTurnId`，新版可返回字符串或 null。原生 `id` 仍是轮次身份。历史、实时响应和回放校验相同的已消费字段。仅在 `thread/turns/list` 剥离未消费的分页元数据，保留原生游标。对照 [0.180.0 Turn](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/schema/typescript/v2/Turn.ts) 和 [ThreadListTurn](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/schema/typescript/v2/ThreadListTurn.ts)。
- 在 Web 明确选择需要审批的模式时，创建、切换和以该模式发起新轮次都显式要求 `approvalsReviewer=user`。保留已有沙箱限制，沿用远端管理策略。只改模型或计划、排队、引导均不修改审批人，未指定模式时不代选。设置更新只合并本次实际提交的字段，成功通知优先于旧请求回包。
- 自动化发起的受限任务也由用户审批，沿用已登记并重新核对的远端和目录。定时任务不能自行放宽审批。
- `turn/start` 和 `turn/steer` 未带项目引用时省略 `additionalContext`，显式空引用列表才传空对象清除，非空引用先通过 SSH 路径检查。见 [原生 TurnStartParams](https://github.com/openai/codex/blob/rust-v0.180.0/codex-rs/app-server-protocol/schema/typescript/v2/TurnStartParams.ts)。
- 仅在原生删除成功或收到删除通知后，按已认证的远端和原生 Thread 清理快照、重放事件及分页缓存，取消该会话尚未完成的激活和订阅。通知与回包重复到达的效果相同。旧主机回执不能清除新主机的同名会话。保留自托管的删除确认、运行中保护及唯一写入入口，不引入上游另一套删除、压缩或目录写操作。

```mermaid
sequenceDiagram
  participant W as 桌面或手机 Web
  participant G as Gateway
  participant C as SSH 主机的 Codex
  W->>G: 会话命令和显式设置
  G->>C: 校验身份及字段，按原生 Thread 串行提交
  C-->>G: 原生响应或事件
  G-->>W: 当前订阅事件，重连按世代读快照及缺口
  W->>G: 确认删除空闲会话
  G->>C: 核对主机和会话后请求删除
  C-->>G: 删除通知或成功响应
  G->>G: 清理同一远端缓存与对应订阅
  G-->>W: 刷新账号下对应主机目录
```

| 场景 | 验收 |
| --- | --- |
| SH-CLI-MIXED | 将真实 CLI 的开轮、完成、重启读取和历史分页结果送入发布网关的解析器。覆盖省略及包含客户端轮次 ID 的版本，拒绝非法 ID。 |
| SH-EXPLICIT-SETTINGS | 切换审批、模型和计划时其他设置保持不变。普通发送和引导保留外部客户端上下文，显式空引用可清除。 |
| SH-DELETE-CACHE | 同一 Thread 在两个已认证远端有分页和订阅。删除一端时仅该远端失效，重复清理无副作用。 |
| SH-GATEWAY-BUILD | 从锁定 SHA 和内容摘要校验 Gateway，每个上游源文件最多由一份补丁修改。源码目录和归档构建得到相同结果。 |

Codex Web provides the Web interface for desktop and phone. The authenticated central service owns host definitions, trusted SSH host keys, project navigation and browser event fan-out. The selected SSH account owns its Codex process, files, Git work tree, PTYs and persistent native Threads.

```mermaid
sequenceDiagram
    participant W as Codex Web
    participant S as Central service
    participant R as Remote Codex app-server
    W->>S: Authenticated workspace action
    S->>R: SSH with verified server key / native RPC
    R-->>S: Thread, delta, tool or approval
    S-->>W: Account-scoped event
    W->>S: Reconnect from another device
    S->>R: Resume the native Thread
    S-->>W: History and current pending requests
```

Acceptance includes a real model list and reasoning control, native prompt editor with draft retention, original layout at desktop and phone widths, independent browser login, real model/tool/approval events, history after reconnect, remote Git/files/PTY, host key mismatch, and persistent server configuration. Commercial service endpoints are excluded from the self-host build. The external deployment port is 33723.

## 品牌与会话桌宠

见 [Codex Web 品牌与会话桌宠](brand-and-conversation-pet.md)。

## 弱网首屏与工作区初始化

Nitro 在构建时为可压缩资源生成 gzip 和 Brotli 版本。浏览器随请求声明可用编码，网关按 HTTP 协商返回资源。发布构建的内容哈希资源可长期缓存，入口 HTML 每次导航可重新验证，以便切换版本时选中当前入口。账号 API、WebSocket 和远程会话依照各自的认证与同步规则处理。

未登录时先渲染现有账号表单。认证工作台与私有分享分别加载，账号设置与工作区设置打开后加载。文件预览在选中文件时加载渲染器，正文出现公式或 Mermaid 图时加载对应引擎。待加载时保留所属页面和现有加载反馈。源码、公式与图表仍用原渲染和错误回退规则。

工作台、主机表单、账号头像上传和颜色预览不依赖图标搜索目录。首次展开「浏览图标」时才加载并按当前语言构造搜索索引。加载时仍可填写连接参数，收起后迟到的结果不展开面板。失败后可在图标区重试，选择、颜色、搜索词和未提交的连接草稿由当前表单持有。

界面语言由现有 IntlProvider 和设置服务解析。自托管 Web 加载已选词典，日语、韩语和俄语同时获取英文回退词典。已显示的界面在下一语言词典取回期间保持可用，之后应用最新选择。相同词典的并发加载共用一次请求。桌面和非自托管消费者沿用自己的同步词典入口。详见 [界面语言](../../docs/i18n/ui-locales.md)。

确认浏览器持有当前登录令牌后，账号入口同时加载工作台模块和当前词典，并通过同一个 Gateway 开始读取目录、设置和账号资料。WebSocket 同时建立，工作台接手前收到目录变动或断线时废弃已开始的目录结果。未登录入口继续只加载表单，已认证的私有分享按自己的入口加载。HTML 启动动画持续到认证路由的首批资源准备完成。

工作台只接手当前账号的首次读取。直接链接打开工作区或从首页恢复上次项目时，复用同一导航的设置读取。目录仍验证账号主机和工作区归属，手动导航使旧的启动结果失效。首次已就绪的 WebSocket 订阅主机状态，之后每次重连重新订阅并刷新目录。配置变动仍刷新目录。退出或切换账号会取消尚未完成的预取。中心服务拥有持久化设置和目录，浏览器只持有启动请求与当前工作区的投影。

```mermaid
sequenceDiagram
  participant W as 自托管浏览器
  participant G as 中心网关
  participant C as 所选 SSH Codex
  W->>G: GET HTML 与所需静态资源
  G-->>W: 当前入口与协商压缩的哈希文件
  par 认证路由资源
    W->>G: 并行加载工作台模块和所选词典
  and 当前登录的启动读取
    W->>G: 并行读取目录、设置和账号资料，建立 WebSocket
    G-->>W: 目录、设置与连接就绪事件
  end
  W->>W: 验证路由和请求归属，复用设置挂载所选工作区
  W->>G: 订阅主机状态及所选会话
  G->>C: 按工作区和会话身份转发
  G-->>W: 断线恢复或目录变动时更新状态
```

| 验收 | 场景 | 通过条件 |
| --- | --- | --- |
| SH-STARTUP-ASSETS | 正式构建，经 HTTP 冷访问与普通复访 | gzip 客户端收到压缩内容，普通客户端可读取原始文件。哈希资源可直接复用，HTML 可重新验证。记录响应头、传输量和表单可输入时间。 |
| SH-STARTUP-ROUTES | 登录、已有令牌、私有分享，打开设置与预览 | 登录 HTML 的初始依赖不包含工作台、全量词典、分享和丰富预览。桌面及手机宽度可登录、恢复或打开工作区、进入设置。已授权的分享打开自己的只读入口。 |
| SH-STARTUP-LOCALE | 当前中文或英文，切换日语、韩语或俄语 | 初次只取所需词典。缺少文案时按既有英文回退。快速切换取最后一次选择，重新进入仍能读取已保存偏好。 |
| SH-STARTUP-RICH | 普通消息，随后打开文件或显示公式和 Mermaid | 对应资源按需取回，实际渲染出预览、公式和图表。普通会话可先显示文本和输入框。 |
| SH-ICON-ON-DEMAND | 桌面及手机冷启动，打开主机外观，首次浏览图标后收起再展开 | 第一次浏览前没有图标目录请求，之后只取一次。保留搜索词和颜色，能启用目标图标，账号头像仍可保存。 |
| SH-STARTUP-REQUESTS | 已保存的项目，WebSocket 首次就绪及重连 | 工作台模块尚在传输时，已经开始读取当前词典、一组目录和一次设置。启动期间的目录事件使旧响应失效，真实重连刷新目录，切换账号或导航时旧响应不打开错误项目。记录工作区输入框可用时间。 |

基准从同一路径记录冷访问和普通复访，分别计量表单可输入与工作区可交互。HTML 声明的资源字节、浏览器实际传输量和原 Windows 经 Tailscale 的实测分别记录。

## 会话操作与设置兼容性

自托管 Web 的账号偏好、可恢复工作区状态和旧浏览器迁移遵循[账号状态规格](./account-browser-state.md)。

项目列表、置顶、最近更新、未读和分组从同一网关目录读取原生 Thread。重命名走 `thread/name/set`，归档和恢复走 `thread/archive` 与 `thread/unarchive`。置顶、未读和 Web 分组属于中心登录账号。未读标记按账号、已验证主机身份与原生 Thread ID 保存，清除时比较用户实际看到的标记。复制目录及会话 ID 使用 Web 剪贴板兼容路径。原生 `Thread.path` 存在时提供复制会话记录路径。自托管会话菜单移除桌面文件管理器、ZCode 日志与模型轨迹、厂商反馈和 ZCode 运行时重启。

侧栏右键和手机长按菜单提供「永久删除」，打开确认框并显示会话标题。归档管理的单条和批量删除使用同一原生操作。取消不提交写入，运行中的会话不可删除。网关只向选中的 SSH 主机发送 `thread/delete`，Codex 删除目标会话及其派生的子智能体记录。确认文案说明无法恢复。已独立创建的分支、项目文件及发布的私有分享各有自己的生命周期。删除成功后使该原生 ID 的缓存失效，刷新同一账号的列表并退出被删会话。断线后的列表仍以原生结果为准。远端拒绝时保留会话并展示错误。

自托管设置提供界面语言、主题、界面与终端显示、浏览器内快捷键、后续消息默认方式、原生扩展、MCP 运行状态、钩子目录、归档和私有分享。MCP 使用 `mcpServerStatus/list` 并允许刷新。官方 OAuth 登录还需要能访问 SSH 主机回调地址的授权链路，当前网页显示认证状态。钩子目录通过 `hooks/list` 读取当前 SSH 工作目录的原生配置和错误。ZCode 的 MCP 与钩子写入表单、记忆编辑、浏览器控制、子智能体模板、斜杠命令和专用 Agent 运行参数依赖不同的数据格式或运行时。自托管呈现能够从所选 Codex 主机读取或生效的操作。SSH 项目目录支持单目录登记、导航、建对话和网页排序。旧桌面和原生项目的组织元数据继续由来源持有。侧栏和设置不提供未接通的编辑、置顶、移动会话或删除项目操作。设置不呈现仅由 ZCode 桌面执行的终端启动配置、代理、存储目录、首次使用引导和自动归档。

个性化编辑器读取所选 SSH 用户的 `CODEX_HOME`。优先编辑有效的 `AGENTS.override.md`，其余情况编辑 `AGENTS.md`。输入落盘前在同一远端锁内比对已读文件路径和文本，发生外部修改时保留网页草稿并报告冲突。清空覆盖文件后 Codex 读取常规指令。新会话重新加载指令链。见 [Codex 自定义指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)。

```mermaid
sequenceDiagram
    participant W as 桌面或手机 Web
    participant G as 中心网关
    participant C as 所选 SSH 主机上的 Codex
    participant F as SSH 主机上的 Codex 指令文件
    W->>W: 选择永久删除并确认标题
    W->>G: 已认证的 Host 和 Thread ID
    G->>C: thread/read 检查状态，thread/delete
    C-->>G: 删除结果与 thread/deleted
    G-->>W: 失效通知，刷新列表及退出目标会话
    W->>G: 保存指令与已读版本
    G->>F: SSH worker 持锁比对并写入
    F-->>G: 保存结果与文件路径
    G-->>W: 更新指令编辑器
```

| 场景 | 验收 |
| --- | --- |
| SH-TASK-MENU | 桌面右键、移动触屏菜单和分组包含可执行的操作。手机长按菜单绑定按下的会话，普通点击仍打开对话。重命名后置顶标题随原生值更新。标记未读、查看后清除、归档和恢复对同账号的多个客户端生效。 |
| SH-TASK-DELETE | 独立测试会话覆盖取消、删除当前或归档会话、远端拒绝、重复提交和另一个客户端刷新。验证 App Server `thread/read`、`thread/list` 和 Gateway 的热缓存，另一个会话仍可打开。 |
| SH-SETTINGS-COMPAT | 用同一 Web 登录打开桌面和手机设置，检查系统、Agent 能力、归档与私有分享。不可执行的控件不出现在导航及搜索中。保留入口对应账号偏好或真实 SSH 主机服务。 |
| SH-SETTINGS-INSTRUCTIONS | 初次保存常规指令，存在有效覆盖文件，第二个客户端先写入。根据原生文件顺序读写。并发更新有冲突提示。新 Codex 会话加载刚保存的指令。 |

协议基线见 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 与 [Codex 0.170 方法定义](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/app-server-protocol/schema/typescript/ClientRequest.ts)。

## SSH 主机上的应用管理

桌面与手机在工作区侧栏提供同一个「扩展」入口。「插件 / 应用 / 技能」是该页面唯一一层能力分类，默认打开当前 SSH 主机的固定已安装插件视图。浏览市场、打开具体插件和添加来源直接到原有 ZCode 商店对应视图，返回后继续管理已安装插件。已安装目录先可操作，搜索、详情和就绪状态取自当前远端；可用条目的「使用」在同一项目创建带引用的可编辑草稿。MCP 继续从设置进入，普通插件设置沿用已有分类标签。

导航依据是 [DeepSeek Harness 的插件页](https://github.com/deepseek-ai/deepseek-harness/blob/4b399c39a6d1479cd84ca591b4d7c88e24d38a96/packages/client/ui-plugin-manager/src/client/PluginManagerPage.tsx) 与[按 Host 返回的账号操作](https://github.com/deepseek-ai/deepseek-harness/blob/4b399c39a6d1479cd84ca591b4d7c88e24d38a96/packages/client/ui-connector-account/README.zh.md)。已安装项优先、进入聊天再选取的交互也参考了 [goose 的侧栏与会话扩展](https://goose-docs.ai/docs/getting-started/using-extensions/)，技能来源可查参考了 [OpenCode 的项目与个人技能](https://opencode.ai/docs/skills/)。Codex 配置及作用域取自 [OpenAI 配置参考](https://learn.chatgpt.com/docs/config-file/config-reference)。

在设置的「Agent 能力」中，应用、插件、技能使用独立入口。应用管理沿用 ZCode 商店的分段、搜索和新任务草稿交互。默认查看当前 SSH 主机上 Codex 返回的「已安装」应用，打开「浏览应用」后才分页读取整个目录。已有运行快照优先显示，原生冷缓存为空或用户刷新时再向远端刷新。账号连接从 Codex 返回的 HTTPS 地址进入。详情可查看工具及所属插件，可调用的应用提供「在新对话中使用」，生成当前工作区可编辑的应用引用草稿，由用户发送。

原生 `app/installed` 拥有已安装、有效开关和可调用状态。输入框使用现有原生 Thread 的配置快照，新任务读取全局快照。只有远端缺少 `app/installed` 方法时才按游标读取 `app/list` 中明确可访问且启用的条目。目录故障不阻塞已安装列表，单个详情或图标缺失时保留已知的运行状态。ZCode 商店的交互参照 [`PluginStoreListView`](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/ui/src/settings/PluginStoreListView.tsx) 和 [`PluginStorePage`](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/ui/src/settings/PluginStorePage.tsx)，协议参照 [Codex Apps](https://learn.chatgpt.com/docs/app-server#apps-connectors)。

应用开关将一个应用 ID 和布尔值提交到已认证主机，经限定操作写入 `apps.<id>.enabled`。单工具开关只写该应用的相应工具，配置服务处理策略覆盖。写完重新读取远端有效状态。浏览器不能从这个接口指定任意配置键或文件。点击应用详情不启动工具，也不自动向服务商授权。

`app/read` 返回服务商公布的工具信息。工具开关另外读取 Codex 的有效配置 `config/read`，单工具的 `tools.<name>.enabled` 优先于应用的 `default_tools_enabled`，仅向页面返回该条目的状态。服务商禁用的工具保留原因。若暂时读不到配置，详情仍可查看，工具开关提示读取失败并允许重试。

空目录通过原生 `account/read` 与 `config/read` 区分未登录 ChatGPT、API Key 登录、显式关闭 Apps 和确无条目的情况。前两种给出目标主机上的设备登录命令，显式关闭时给出原生启用命令。Gateway 只向页面传递原因，用户自行决定是否更改该主机的登录或配置。

| 验收 | 场景 | 通过条件 |
| --- | --- | --- |
| SH-APP-MANAGEMENT | 两台主机、目录多页、未连接/已禁用/已连接但不可调用的应用、旧版本缺少运行态接口 | 桌面与手机从设置找到三类入口；按 ID 合并并区分状态，连接打开原生链接，详情显示该应用的工具，主机切换隔离旧响应。 |
| SH-APP-WRITE | 启用或禁用应用及单个工具，策略覆盖或配置写失败 | 远端收到单个原生配置叶子的修改。覆盖或失败在页面可见，另一个应用及其他权限配置保留。 |
| SH-APP-INVOKE | 首屏有已安装项，目录慢或失败；从设置打开可用应用，从聊天输入框选择应用 | 首屏与聊天选择不依赖市场请求。打开可用应用后可预填新任务；已停用或无可用工具的应用不能作为可用候选。远端 Turn 同时收到 `$` 文本与指向原生应用 ID 的 `app://` 引用。 |
| SH-EXTENSIONS-ENTRY | 桌面和手机从项目侧栏打开扩展，切换三类列表，进入市场查看来源并返回，最后从「使用」回到聊天 | 三类资源共用一层分类，当前选中项与列表相符。已安装项先呈现，进入市场才读取账号目录。点击使用后当前项目的草稿保留可删除的引用，用户发送前无新 Turn。 |

手机列表与聊天各自有导航状态。只有当前工作区准备好用户请求的预填草稿后，手机才从列表进入聊天；先打开扩展、浏览详情、切换其他主机都不应打开聊天。重挂载编辑器从同一个草稿读取结构化引用和正文。

从 A 的扩展页选择项目 B 的技能时，Web 按选中主机核对 B 的注册目录，切换至 B 的工作区服务，再由 B 的 Root 接收原生技能引用和草稿。主机被替换、目录被移走或期间用户改选项目时，放弃这次交接。

```mermaid
sequenceDiagram
    participant W as ZCode 设置
    participant G as 已验证主机的 Gateway
    participant C as 远端 Codex
    W->>G: 打开应用或选择某个应用
    G->>C: app/list、app/installed 或 app/read
    C-->>W: 当前目录、运行状态或工具
    W->>G: 用户变更应用或工具开关
    G->>C: config/value/write 写单个键
    C-->>W: 写入结果及策略覆盖信息
    W->>G: 刷新远端有效状态
```

参见 [App Server 应用与配置协议](https://learn.chatgpt.com/docs/app-server#apps) 和 [Codex 应用配置项](https://learn.chatgpt.com/docs/config-file/config-reference)。

## 原生协议与工作区验收

每个 Web 工作区的服务归已验证的 SSH 主机和目录所有。浏览器只投影原生事实，Gateway 按账号、主机、Thread 和连接世代路由。桌面和手机 Web 使用同一可回放订阅，原生 Electron 的连续投递仍走窗口 Host。

| 场景 | 已复现的触发条件 | 所有者、接口和通过条件 |
| --- | --- | --- |
| SH-TARGET | 在相同路径的两台主机间切换，或在 A 项目新建指向 B 的自动化 | 工作区只挂载匹配当前主机与目录的服务。调度持久化所选项目，在领取和派发时校验主机身份。替换连接身份后原任务暂停，配置与历史可查。 |
| SH-HISTORY-FORMAT | 打开 legacy、分页历史、其他写者或提供商不匹配的 Thread | Codex 持有读写资格。legacy 按轮次游标读取，分页历史沿用时间线。写者冲突或提供商不兼容时历史可读。新会话尚未落盘时复用已接纳的原生订阅。 |
| SH-REPLAY | 激活与订阅之间完成一轮、仅 SSH 断开、快照读取途中出现增量、上翻跨页长轮 | Gateway 给出与快照内容一致的回放边界，Web 按订阅世代及有序事件 ID 应用增量。恢复后文字完整、终态稳定、用户行位置稳定。失败保留已读内容并可重试。 |
| SH-SEND | 创建成功或首轮接纳后丢回执、忙时带图引导、顺序完成 65 个上传 | 先绑定真实 Thread ID，再发送首轮。已发但未确认时按原生用户行的 clientId 查账，缺乏正向证据保留待确认输入。输入引用一致进入 start 或 steer。上传完成释放活跃配额，同一上传 ID 的完成回执可重读。 |
| SH-STEER | 运行时发送后续消息，或在发送中更换当前轮次 | 发送方式、同轮接纳、草稿恢复和原生队列遵循[运行中发送后续消息](#运行中发送后续消息)。 |
| SH-INTERACTIONS | 同命令多个审批、两端同时决定、同题面不同题目 ID、无轮次的 MCP 表单 | 原生请求 ID 独立清场。显示真实命令、主机、范围和期限。问题按 ID 回答，支持跳过、部分答案和掩码输入。拒绝或失败保留真实结果，无轮次请求不产生可控制的活动轮次。 |
| SH-LIST-SHARE | 同时查询两个目录、按创建时间排序、归档后恢复、在 600 条 Thread 中查询已知 ID 与目录预览、分享跨页选择 | 原生项目及归档状态和账号置顶各有单一所有者。已知 ID 定点或批量读取，目录预览仅读首个原生页，同范围并发查询复用。需要精确总数时完成分页。分享预检与发布使用同一组所选原生轮次，缺少一轮即报告。 |
| SH-CATALOG | 旧 Thread 使用另一提供商、模型目录失败、引用同名 Skill 或插件、MCP 发现失败或要求重新认证 | 目录按主机、目录及 Thread 提供商选择。目录故障独立于历史和文件。选中的原生 skill/mention 随最终输入发送。MCP 设置及工作流文件管理复用已注册服务。两条 MCP 状态查询共用 Codex 运行状态、认证及工具发现结果。旧响应仍能凭已初始化服务或工具返回连接状态。 |
| SH-REMOTE-IO | 已展开目录的 SSH 通道中断、网页断线期间 PTY 退出 | 以 SSH 世代重新建立所需文件监听并补读。WebSocket 恢复时核对该账号已知 PTY，保留仍活跃的会话并报告已退出的终端。 |
| SH-NATIVE-CONTROLS | 运行时排队、刷新后取消、从选中已完成轮创建分支、触发压缩 | 原生队列持有接受顺序，Web 回读并按队列 ID 取消。从已完成轮指定边界创建子 Thread。上下文用量及压缩进度来自原生事件；主机能力决定入口。 |
| SH-STATUS | 官网示例宽度下有 Git、Goal、计划、子智能体和来源，切换会话及屏幕宽度 | 自托管桌面在空间足够时默认展开可折叠的右上面板，窄屏用右上按钮，手机用抽屉。各节使用当前工作树或 Thread 的真实数据。 |
| SH-TURN-FILES | 两轮修改不同文件、同一路径被再次编辑、预览后外部修改或执行中断 | 每轮展示原生 Turn 的文件、净增删和补丁。SSH 工作进程按确证的前后内容及有效工作区验证整批撤销，冲突标出文件，保护后续修改、暂存区与历史。可恢复的事务按操作 ID 对账。 |
| SH-REWIND-MAC | SSH 进程把普通文件移入私有事务目录后，macOS 自动更新同一 inode 的系统来源属性 | 移动前核对全部元数据；仅对事务自己移动的同一文件接受系统来源属性更新，核对原件身份、内容、权限、用户组和其他扩展属性。失败恢复文件并显示原因。 |
| SH-ALIAS-FIRST | Mac 上从目录别名首发，原生接纳时项目列表尚未收录，首轮需要审批 | 原生创建和发送回执确定目标 Thread 后立即从草稿进入该会话。目录和分组读模型随后刷新。文件凭据、自动化目标按 SSH 主机解析的真实目录核对。 |
| SH-RELEASE-RETRY | 新容器替换了健康 A 后首次等待失败，再次更新到 B | 发布目录在替换前记录并保留 A 的镜像 ID。重试后 B 活跃、A 可回退；功能验收后才清理本项目未引用的旧镜像和临时归档。 |

```mermaid
sequenceDiagram
    participant W as 桌面和手机 Web
    participant G as 已认证 Gateway
    participant C as 目标 SSH 主机的 Codex
    participant F as 目标工作树
    W->>G: 主机、目录、Thread 和唯一命令
    G->>C: 核对目标并提交
    C-->>G: 接纳结果、原生条目与事件
    G-->>W: 有界快照和边界后的事件
    W->>G: 重连并查询原 Thread、队列和请求
    W->>G: 预览后确认指定轮次的文件撤销
    G->>F: 核实前后内容、记录并执行事务
    F-->>W: 经 Gateway 同步结果
```

## 运行中发送后续消息

自托管桌面和手机 Web 的输入框从当前会话快照读取发送方式。有可提交的内容，且当前原生轮次支持引导、主机也支持队列时，发送键旁的「发送方式」菜单提供「引导当前任务」和「加入队列」，选中即提交当前草稿。桌面键盘的 `Cmd/Ctrl+Enter` 和修饰键点击发送使用另一种方式。设置中的「行为与工具 → 交互行为」通过现有账号设置保存默认选项，初始默认为队列。主机缺少队列接口时，普通运行轮次的发送键直接引导。空闲时提交开始新轮次，压缩和已知审查轮次有队列时只提供排队。

引导将点击时看到的原生 Turn ID 随 `sendText` 发送，由 Gateway 转为 `turn/steer` 的 `expectedTurnId`。Codex App Server 接纳后，消息仍属于同一轮次，何时接收到新指令由运行中的 Codex 决定。App Server 同样拥有未来轮次的队列。Gateway 的现有发送回执按账号、已验证主机、Thread 和命令 ID 去重。目标轮次已经结束、更换或拒绝引导时，输入框保留原草稿供再次操作。回执不明时通过原命令身份和原生用户消息查账。桌面和手机 Web 读取同一可回放投影，原生 Electron 连续链路的发送合同见 [ZCode 交互行为](../../docs/chat/interaction-behavior.md)。

```mermaid
sequenceDiagram
    participant W as 自托管桌面或手机 Web
    participant G as Gateway
    participant C as 所选 SSH 主机上的 Codex
    C-->>W: 通过 Gateway 投影当前 Thread 和可引导的 Turn
    alt 引导当前任务
        W->>G: sendText、命令 ID、目标 Turn ID
        G->>C: turn/steer 与 expectedTurnId
        C-->>G: 原 Turn ID 或接纳前拒绝
    else 加入队列
        W->>G: sendText、命令 ID、queue
        G->>C: thread/queue/add
        C-->>G: 队列接纳
    end
    G-->>W: 回执及原生时间线或队列更新
```

| 用例 | 操作 | 通过条件与证据 |
| --- | --- | --- |
| SH-STEER-CHOICE | 在桌面和手机宽度打开运行中的会话，分别排队、从菜单引导。桌面再使用组合键。 | Gateway 收到原生队列调用与同轮 steer，正文与已有队列项可见。空闲时只显示普通发送，旧主机只显示引导。`selfhost/tests/followup-browser.mjs` |
| SH-STEER-DEFAULT | 在设置将队列改成引导，再重新加载会话并发送。 | 现有账号设置可回读，普通发送引导，单次菜单排队不修改偏好。`selfhost/tests/followup-browser.mjs` |
| SH-STEER-TARGET | 发送时原轮次已完成或切换，或 App Server 在接纳前拒绝。 | 原草稿保留，拒绝无需待确认，且不会投递到新轮次或改为排队。`selfhost/tests/followup-browser.mjs`、`selfhost/tests/native-delivery.mjs`、`selfhost/tests/native-delivery-gateway.mjs` |
| SH-STEER-NATIVE | 在隔离 Codex 和本机模型夹具中，让模型请求保持未完成，提交同轮输入。 | 原生接纳返回同一 Turn ID，同轮用户行及后续模型请求带有追加信息；可从冷启动历史读回。`selfhost/tests/native-extension-composer.mjs` |

参见 [App Server 的引导接口](https://learn.chatgpt.com/docs/app-server#steer-an-active-turn)和 [OpenAI 的后续消息说明](https://learn.chatgpt.com/docs/prompting#steering-and-queuing)。

## 输入框应用、插件和技能

桌面和手机 Web 的 `+` 与空白 `@` 使用同一个菜单。顶部「添加」提供设备附件、草稿项目选择、目标、计划模式和「添加远程文件」。面板下方依次展示当前工作区的插件、应用、技能、文件和聊天。输入 `@关键词` 搜索引用；`/` 按命令和技能分组，命令显示操作名称、说明与斜杠名称；`$` 仍可搜索技能和应用。三个主面板都从输入框上沿展开，左右边缘与输入框对齐，候选超出可用高度时在面板内滚动。搜索省略空分组，保留实际加载和失败状态。加号打开或取消时保留草稿，选择引用在当前选区插入；输入触发符时只替换当前触发词。

「添加远程文件」打开「选择远程文件」对话框，默认浏览当前 SSH 工作区。点击目录进入、用上级按钮返回或提交绝对目录路径。列表区分文件和目录，文件单击选中，点击「选择」后向当前草稿追加结构化文件引用。项目内用相对路径，其他目录用绝对路径。允许从空工作区打开选择器，目录读取复用当前工作区的 `file.readdir`。目录请求发出后若用户继续编辑路径，旧响应可以刷新文件列表，但不得覆盖新的输入。取消、错误结果和切换草稿归属不追加引用。

加号和空白 `@` 的「目标」与当前聊天支持的 `/goal` 对齐。选择后把目标标签放在草稿开头，保留现有文字与引用。已有目标命令时保持单个命令，发送前只更新草稿。

`/plan` 通过现有模式操作改变 Composer，下一轮将计划模式交给 `turn/start.collaborationMode`。`/goal` 预填可编辑的目标命令，发送时通过现有会话目标流程调用 `thread/goal/set`。已有允许压缩的会话提供 `/compact`，提交后使用 `thread/compact/start`。命令是否可执行由当前会话状态决定。`/project`、`/model`、`/reasoning` 与 `/mcp` 分别打开现有项目、模型配置和 MCP 状态页面；推理档位在模型配置中选择。`/review` 与 `/init` 填写可编辑的请求，由用户走现有发送入口提交。`/` 内的技能与 `$`、`@` 复用远端 `skills/list` 的名称和路径，已有保存草稿仍用原来的标签格式。

应用目录来自当前 SSH 主机。已有会话按 Codex Thread 查询其可用应用，新任务按当前主机查询。当前版本提供运行时快照时，候选是可调用的已启用应用。只支持 `app/list` 的版本以目录中同时可访问且启用的条目为准。已有 Thread 未加载时显示原生读取失败，不切换到主机全局结果。空应用目录指向「扩展 → 应用」。插件读取已安装摘要，技能从当前 SSH 工作目录的 `skills/list` 获取。三组各自显示加载和读取失败。候选采用原生展示名称，同名插件附市场，同名技能附来源和路径。项目文件沿用远端工作区的文件搜索与选区插入，会话由同项目的会话索引提供。

草稿继续使用可复制、可恢复的引用文本，已有编辑器草稿快照在刷新后恢复可编辑的标签。提交路径复用同一个原生 UserInput 构造器，将引用转为文本标记及结构项。App 发送按 Codex 的名称规则生成的 `$slug` 与 `mention`（`app://<id>`）。插件发送 `@name` 与 `mention`（`plugin://<name>@<marketplace>`）。技能发送 `$name` 与 `skill`（原生名称和绝对 `SKILL.md` 路径）。同一引用多次出现在正文时保留各位置，结构引用按目标去重。原生文本的 `text_elements` 携带 UTF-8 字节范围和草稿引用，历史与队列使用原生响应中可核对的范围还原标签。已有包含引用链接的历史仍可读。

新建与空闲会话通过 `turn/start` 提交，已有忙碌会话按现有引导/排队动作提交。具体工具执行由 Codex 决定。重新加载会话只读取原生历史和队列。原生 ZCode Desktop 使用其窗口 Host 上的选择器和连续会话。

| 验收 | 场景 | 通过条件 |
| --- | --- | --- |
| SH-COMPOSER-EXTENSIONS | 桌面与手机，在草稿中分别打开 `+`、`@` 和 `/`，选择附件、目标、计划或搜索引用，再使用 `$` | 三个面板均与输入框等宽。加号和空白 @ 的分组及候选一致，选中附件唤起文件选择器，取消时保留草稿。输入触发词只替换该词。已有会话的应用请求携带真实 Thread ID，新任务使用主机范围。 |
| SH-COMPOSER-REMOTE-FILES | 桌面与手机，通过加号或空白 `@` 打开远程文件选择器，从项目目录浏览并提交路径 | 空搜索仍可打开选择器。首次列表迟到时，已输入的新路径保持不变。进入目录、返回上级、路径跳转、取消和选择均可操作。取消保留草稿，确认追加一个选中的文件引用，目录结果不串工作区。 |
| SH-COMPOSER-GOAL-ENTRY | 在已有聊天的非空草稿打开加号，再通过空白 `@` 选择目标 | 可用聊天显示目标，选择后在草稿开头出现一个目标标签，重复选择不重复插入，原文和引用仍可编辑。 |
| SH-COMPOSER-EXTENSIONS-DELIVERY | 新任务首轮、已有会话续轮、运行中的引导与排队、发送前刷新草稿、发送后重开会话 | 草稿恢复各项选择。远端收到匹配的原生文本和 `skill` 或 `mention`，正文、附件、原生投递方式及命令身份一致。已接受的历史恢复标签和正文。 |

```mermaid
sequenceDiagram
    participant W as 聊天输入框
    participant G as SSH Gateway
    participant C as Codex App Server
    participant F as 当前 SSH 工作区文件服务
    W->>W: 加号或空白 @ 打开同一候选面板
    opt 添加远程文件
        W->>G: 当前工作区对应的主机与目录
        G->>F: file.readdir
        F-->>W: 经 Gateway 返回目录项
        W->>W: 核对当前草稿归属，确认后追加文件标签
    end
    par 应用目录
        W->>G: 可调用应用（主机或已有 Thread）
        G->>C: 查询可用应用
        C-->>W: 经 Gateway 返回应用 ID 和名称
    and 插件目录
        W->>G: 已安装插件（当前工作目录）
        G->>C: plugin/installed
        C-->>W: 原生插件 ID 与展示名称
    and 技能目录
        W->>G: 技能（当前工作目录）
        G->>C: skills/list
        C-->>W: 原生技能路径与来源
    end
    W->>W: 选择候选并插入草稿
    W->>G: 提交草稿与原有投递命令 ID
    G->>C: 文本及原生 mention 或 skill
    C-->>W: 经 Gateway 返回已接受的输入及历史
```

验收入口为 `node selfhost/tests/plugin-picker.mjs`、`node selfhost/tests/native-input.mjs` 和 `SELFHOST_COMPOSER_CODEX_BIN=/path/to/codex node selfhost/tests/native-extension-composer.mjs`。原生验收在临时 Codex 配置和本机模型服务中核对插件安装身份、两种同名技能的实际内容注入，以及 App、插件和 Skill 的冷启动历史。交互参考 [Codex 桌面附件入口记录](https://github.com/openai/codex/issues/34052)、[斜杠命令与技能](https://learn.chatgpt.com/docs/app/slash-commands)和[插件引用](https://learn.chatgpt.com/docs/plugins)。附件沿用 `turn/start` 和 `turn/steer` 的 UserInput，并使用 `localImage` 传递已上传到所选 SSH 主机的图片路径。原生转译参见 [App Server 文档](https://learn.chatgpt.com/docs/app-server)和 [Codex 0.170 UserInput](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/app-server-protocol/schema/typescript/v2/UserInput.ts)。

### SSH 主机上的插件与技能设置

在「来源管理」可直接添加 SSH 主机上的本地或 Git 市场。空来源列表也显示这一动作，复用 ZCode 现有来源确认与安装流程。

[SSH 技能设置与发现](./skills.md)描述技能作用域、原生内容预览、启停和发现的验收路径。

插件管理、插件商店和技能设置复用 ZCode 的原有页面。插件管理以当前 SSH 用户的 Codex 安装状态为准，商店按原生市场分组，安装与卸载使用完整的 `名称@市场`。远端账号市场与 SSH 主机上的本地或 Git 市场各自保留来源。插件详情显示原生目录和本机包中可读取的资料，已安装插件的技能用完整插件 ID 关联。打开详情不安装插件。

已安装插件使用 `plugin/installed`。商店并行检索主机市场和账号目录，分别显示加载状态、已返回的条目及读取错误。主机市场先用 `codex plugin marketplace list --json` 枚举，再按市场名称搜索插件。账号目录查询使用 `codex plugin list --json --available --marketplace openai-curated-remote`。账号目录首次加载或读取失败时，可以继续查看已安装插件和主机市场，也可打开 ChatGPT 插件目录；失败后提供重试入口。配置和安装状态以同一 SSH 主机的有效读取为准。目录暂时失败时保留当前主机上次返回的条目，过期的目录回包不能恢复已卸载状态或覆盖切换后的主机。OpenAI 标为开发中的市场协议不用于生产客户端。CLI 和 App Server 的结果以完整插件 ID 合并，区分账号目录和主机市场，包含安装策略、Codex 提供的展示字段与市场名。

插件用户级开关写入 `plugins."名称@市场".enabled` 的单个布尔值，由原生 App Server 重载并核对有效状态。账号插件支持本机停用与恢复，管理员停用的插件显示策略和禁用的开关。CLI 支持的主机市场和公共账号市场使用完整插件 ID 原生安装与卸载。个人及组织账号市场的卸载入口指向官方插件目录。目录报告不可安装的条目可查看详情，页面显示安装限制。已安装详情直接使用原生安装记录和可读取的本地包清单，即使对应市场目录尚未返回也可以打开。变更后先显示原生有效安装态，其余目录可继续加载。查看详情和刷新只读取数据。已安装列表提供「使用」，与详情的「立即试用」共用完整插件引用的草稿预填，用户发出消息后才使用能力；已停用或受策略限制的插件保留管理入口。与插件有关的技能和 MCP 在同一 App Server 上读取更新后的配置，新开的会话可用其已启用能力。

技能目录采用 `skills/list`，按当前目录与 `SKILL.md` 的绝对路径读取，技能开关调用 `skills/config/write`，保留作用域与来源。同名条目保留各自身份。

完成修改后重新读取远端状态。写入失败可从原页面重试，列表保留各接口能读取的事实。安装、卸载与新增市场不作为读取或刷新目录的副作用。页面切换 SSH 主机时不会套用上一次读取或操作的结果。

| 验收 | 场景 | 通过条件 |
| --- | --- | --- |
| SH-PLUGIN-MANAGEMENT | 设置、插件商店、两个来源的同名插件及同一插件的工作区切换 | 桌面与手机展示真实来源与安装态。详情、安装、停用、恢复和卸载针对完整插件 ID。操作后以远端目录刷新，另一来源的条目保持原状态。 |
| SH-PLUGIN-MARKETPLACE | 添加 SSH 主机本地市场或 Git 市场，官方目录首次读取延迟、失败后重试、返回安装限制；一个主机市场读取失败 | 已安装和主机市场各自出现，可在官方目录未返回时进入详情、安装或启停，并可打开 ChatGPT 插件目录。重试返回后补齐账号市场条目，失败的主机市场保留上次目录并显示错误。受限制的插件保留详情入口和限制说明。 |
| SH-PLUGIN-ACCOUNT | 账号市场中已安装的公共、个人插件和管理员停用的条目 | 可停用和恢复允许管理的插件；公共账号插件使用原生 CLI 卸载，个人账号插件可打开官方管理入口。已启用的行可直接预填新对话；已停用或受限制的行不提供「使用」。 |
| SH-PLUGIN-RUNTIME | 同一个隔离 App Server 在安装前已启动，本地市场有同名插件的技能 | 安装后读取相同服务器的有效安装与技能清单，停用和恢复仅影响选定插件，卸载后其技能退出清单。 |
| SH-SKILL-MANAGEMENT | 本地与插件技能同名、切换 User/Workspace、读取或写入失败 | 当前 SSH 目录的原生技能路径和来源可辨识。开关提交相应的 `SKILL.md` 路径，随后重新读取有效状态。技能目录失败时仍可独立查看插件。 |

```mermaid
sequenceDiagram
    participant W as ZCode 设置与商店
    participant G as 已验证主机的 Gateway
    participant C as SSH 主机上的 Codex
    par 已安装
        W->>G: 查询当前 SSH 工作目录的已安装插件
        G->>C: plugin/installed
        C-->>W: 有效状态、来源和展示字段
    and 主机与账号市场分别加载
        W->>G: 查询一个市场来源
        G->>C: 该来源的 CLI 目录读取
        C-->>W: 对应目录或失败原因
    end
    W->>G: 提交完整插件 ID 和操作
    G->>C: 受限的安装、卸载或配置变更
    C-->>W: 变更结果及重新读取的有效状态
```

交互参见 ZCode v4 的 [插件商店](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/ui/src/settings/PluginStorePage.tsx) 和[插件详情](https://github.com/zai-org/ZCode/blob/a4b4445141eb7d3b3e99eada9292775383bfc44e/packages/ui/src/settings/PluginStoreDetailView.tsx)。原生边界参见 [App Server 技能与插件协议](https://learn.chatgpt.com/docs/app-server)、[Codex CLI 插件实现](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/cli/src/plugin_cmd.rs)和 [ChatGPT 与 Codex 插件目录](https://learn.chatgpt.com/docs/plugins)。

## 会话状态栏

已有会话有 Git 或原生 Thread 状态时，自托管 Web 在会话右上显示状态栏。按会话容器可用宽度裁决布局，1236px 视口打开项目侧栏时仍可同时看到对话和面板。宽屏默认展开并为消息和输入列留位，用户可收起。主会话在宽屏收起或窄窗时，从会话标题栏右侧入口展开状态，手机从同一排的入口打开底部抽屉。会话状态入口与终端和侧栏入口使用同一图标按钮样式及下方的悬浮提示。标题栏给标题使用操作按钮之外的可用空间，超出时截断，保留完整标题提示。标题栏只提供按钮挂载位置，面板自身拥有收展、弹层和焦点。桌面原生布局保持原有状态入口。

Git 区读取会话工作树的现有 Git 服务，分支及「查看 Git」继续打开原有菜单或差异视图。Goal 由 Codex 的查询和后续事件更新。计划读取最新原生待办，完成项保留原有次序，已读取的正式计划可打开原有详情。子智能体以父 Thread 的原生活动和协作状态归约，同一子 Thread 只保留当前状态，活动和历史入口打开原有详情或目录。来源从已加载的原生时间线读取，标明用户提供的链接、网页搜索结果、原生访问和实际调用的外部工具，按来源种类和地址或工具身份去重。

设置及输入器的可配置子智能体目录使用各自的能力查询。当前 Codex App Server 的会话接口覆盖子智能体运行记录，配置目录返回该能力不可用及空结果。

```mermaid
flowchart LR
    Git[SSH 工作树] --> Repo[现有 Git 数据]
    Codex[原生 Thread] --> Snapshot[快照、历史补读及有序事件]
    Snapshot --> Projection[会话状态投影]
    Projection --> Status[自托管 Web 状态栏]
    Header[会话标题栏] -->|提供右侧按钮位置| Status
    Status -->|收起后还原焦点| Header
    Repo --> Status
    Status --> Detail[现有 Git 或子智能体详情和目录]
```

验收覆盖 1236px 和 1480px 展开、窄容器收展、390px 手机抽屉、长路径标题在宽屏完整显示及窄屏按可用空间省略、状态入口与右侧操作的样式及悬浮提示、收起后焦点、实时子智能体等待与完成、Goal 变化、来源去重、会话切换及只读子智能体详情。

### 对话与状态栏滚动

对话时间线持有原生滚动视口，垂直滚动轨道贴齐会话容器的最右边缘。宽屏状态栏展开时，只对消息、输入栏和表格横向展开区域预留右侧空间。状态栏及窄屏弹层和主滚动轨道分开，长状态独立滚动。手机状态抽屉使用自身的滚动区。

在 1236px 和 1480px 带项目侧栏的布局、950px 窄屏及 390px 手机验证长对话和长状态。检查状态收展时主轨道的横向位置、消息及输入栏的对齐，以及两处滚动视口的读位。浏览历史时收展状态栏应保留脱离底部的阅读位置，跟随最新消息时保持吸底。

## 项目、历史和首轮

| 场景 | Web 入口 | SSH 主机上的权威数据 | Gateway 行为 |
| --- | --- | --- | --- |
| 按项目浏览 | 工作区项目侧栏 | `project/list` 的名称、根目录及位置，Thread 的 `projectId` | 投影原生项目与会话归属，本机旧归属经迁移 ID 映射；仍展示用户保存的 Web 目录 |
| 打开已有会话 | 侧栏或会话链接 | 原生 Thread、持久化时间线和写锁 | 首屏读最近一页，上翻按原生游标补历史；写锁冲突时以只读快照显示 |
| 首轮与自动命名 | Web 输入框 | `turn/start` 接受的首轮及 `thread/name/set` 持久化的标题 | 先反馈发送结果及可用的首句预览，再异步生成标题；保存前复查原生标题 |
| 回复延迟 | Web 输入框、SSH daemon | 目标目录的有效模型配置、Codex 通知、SSH daemon 的代理环境 | 标准轮次沿用所选模型或原生默认；浏览器收到重试提示；从 SSH daemon 的出站路径验证首字耗时 |

可读取原生项目的主机按保存顺序展示，即便项目暂时没有会话。已安装的 Mac Codex 版本会先迁移项目，原生 Thread 的归属可能仍为空。读取旧版桌面已保存的本地归属、无项目标记和迁移 ID 作为补充。原生非空归属优先。普通历史工作目录只在没有桌面项目目录的主机上用于发现项目；有桌面项目时，未登记目录的会话留在任务区。手工添加的 Web 目录继续可用。当前 SSH 工作区仅展示该账号本机项目。Web 在原生项目中创建的线程携带原生项目 ID，执行仍使用该线程的目录。

写锁由 Codex 管理。浏览器重新打开会话时可以再次尝试订阅；存在另一写者时，保留可读取的历史、禁用会话编辑和输入，并提示用户如何恢复。Goal 与旧历史分页均通过现有只读 RPC。切换会话、断线及更早页面的迟到回包按会话订阅和快照身份隔离。桌面宽度和手机宽度的自托管 Web 复用同一 replayable 链路。原生 ZCode Desktop continuous 仍由其 Host 附着。

任务目录由选定 SSH 主机上的 Codex 提供，账号置顶由 Gateway 结合原生行读取。已知 ID 的时间线、归档和置顶查询在原生 `thread/list` 中按 ID、目录和归档状态过滤。Codex 0.170.0 忽略 ID 筛选字段，Gateway 发现无关行时改为按所选 ID 读取元数据，以原生 rollout 所在的归档目录判断归档。目录刷新只读取最近 25 条的首个原生页，避免触发后台项目发现。请求精确总数的 `listTaskList` 依照原生游标读完整范围，再裁剪结果。相同主机、范围、关键词、排序和已知 ID 的并发读共享同一个在途结果。后续独立查询重新读取，改名、置顶或归档确认后的读取使用新查询世代。

```mermaid
sequenceDiagram
    participant W as 自托管 Web 任务目录
    participant G as Gateway
    participant C as Codex
    W->>G: 查询指定目录、ID 或首页
    G->>C: 读取原生列表或单条元数据
    Note over W: 相同世代及参数的查询共享在途读取
    C-->>W: 经 Gateway 返回结果及原生游标
    W->>G: 提交组织态或标题改动
    G-->>W: 权威写入确认
    Note over W: 按新查询世代读取
```

自动标题只处理 Web 创建会话的首个已接受文本轮次。短标题使用同一 SSH 主机的原生 Codex，通过临时只读会话和结构化输出生成。生成请求以首条用户文本的有界前缀为素材，关闭工具、MCP 和环境访问。模型无可用结果时使用首行的简短预览。用户已保存的标题优先，Gateway 对同一线程的手动改名与自动保存串行，自动保存前读取原生持久化名称。已有线程标题通过 Codex 的名称变更通知与目录刷新同步。

```mermaid
sequenceDiagram
    participant W as 自托管 Web
    participant G as SSH Gateway
    participant C as Codex App Server
    W->>G: 激活线程
    G->>C: 恢复订阅或读取已存历史
    C-->>G: 最近页和写入状态
    G-->>W: 首屏快照和回放游标
    W->>G: 上翻请求
    G->>C: 读取更早页
    W->>G: 发送新轮次
    G->>C: turn/start
    C-->>G: 接受及后续增量
    G-->>W: 接受及后续增量
    C-->>G: 首轮完成
    G->>C: 临时结构化轮次生成标题
    G->>C: 校验未命名后保存原生标题
    C-->>G: 名称更新
    G-->>W: 刷新侧栏与当前标题
```

| 验收 | 设置与操作 | 证据 |
| --- | --- | --- |
| SH-PROJECTS | 同一 Mac 含原生项目、旧版归属、无项目历史；刷新侧栏并在项目中发送 | 项目顺序、归属、空项目、原生新线程项目 ID |
| SH-HISTORY | 桌面持有写锁时在 Web 打开；上翻、刷新、释放锁后重开 | 可读正文、分页顺序、只读提示、恢复发送 |
| SH-TITLE | 在 Web 新建并发送，另一浏览器刷新；手动命名一条等待自动命名的会话 | 原生标题保存、跨窗口更新、手动命名优先 |
| SH-LATENCY | Mac 独立 daemon 与桌面配置对照；用相同模型和推理强度发送短文本 | 记录接受、首个文本增量、完成及原生重试；同时确认生产侧 HTTPS 代理 |

### 回合工作过程折叠

Codex App Server 提供助手消息的 `phase`。自托管适配器将每轮最后一条有内容的 `final_answer` 投影为最终答复，`commentary`、`partial_answer` 和其他中间播报留在工作过程。旧历史省略 `phase` 时，正常完成的轮次可以使用最后一条未标阶段的非空助手消息作为答复。分支权限只属于可创建分支的已完成轮次的最终答复。

桌面与手机 Web 共用回合耗时控件。运行中的过程保持可见；正常完成且有最终答复时，过程默认折叠。点击或键盘激活「已工作…」可展开、再次收起原顺序的播报、思考与工具记录，最终答复始终显示在过程区下方。无过程的回合仅显示耗时；没有答复、失败或中断的回合沿用现有展开规则。

```mermaid
sequenceDiagram
    participant C as Codex App Server
    participant W as 自托管 Web 投影
    participant U as 回合时间线
    C-->>W: 历史页或实时消息阶段与轮次状态
    W-->>U: 助手文字展示角色与最终答复的动作权限
    U->>U: 以完成状态初始化折叠，响应耗时行操作
```

SH-TURN-WORK 验收运行 `node selfhost/tests/turn-work-history.mjs`。桌面和手机验证旧历史、实时完成、重新打开、支持分支和只读时的折叠、以及只有最终答复时的耗时标签。

### 侧栏活动、消息顺序与会话输入设置

侧栏目录以原生 Thread 为行和时间来源。项目、置顶区与时间线的「最近更新」和相对时间统一使用 Codex `recencyAt`，缺少活跃时间时沿用创建时间。流式文本、等待确认、恢复与完成沿用新一轮的排序时间。Web 经工作区 `sessions-index` 按工作区身份与 Thread 附加运行状态，原生 ZCode Desktop 的窗口 Controller 提供连续活动订阅。

Gateway 优先使用当前 App Server 的原生状态和活动事件。独立 Codex 进程可能共享历史却在当前 App Server 返回 `notLoaded`。对此，Gateway 在有已认证 Web 订阅的主机上，通过现有 SSH worker 批量观察原生运行证据。这条只读路径使用 macOS 和 Linux 主机上的 `lsof` 与 `sqlite3`，检查 paginated 历史索引中匹配 Thread 的最新未结束回合，以及该会话仍由 Codex 进程持有且与该回合时间相符的写锁。两者一致才附加外部执行标志。写锁由执行端管理，状态查询沿用现有目录和只读入口。缺少可用运行证据时，可继续查看已有历史。普通历史会话保持原有列表外观。

观察结果属于当前账号及 SSH 主机连接。Web 收到主机活动变化后补读索引，重连重新核实；旧主机或已结束观察的回包作废。观察端丢失写者、收到终态或换成其他写者时清除对应回合的运行标志。一条旧回合不能沿用已确认失效的写者归属。活动标志是临时展示数据，原生目录继续提供行、置顶和排序时间。浏览器收到可信的 `waitingOnApproval` 或 `waitingOnUserInput` 才显示「等待确认」。运行的任务行在选中、悬停、聚焦和置顶时仍显示转圈，置顶操作可在行尾使用。

同一回合的首次用户输入在耗时和最终答复上方。原生历史、实时事件和补读统一投影，补到较早的输入时仍按回合内的实际顺序显示。运行中的引导保留在该输入发生的位置，回合完成引起的折叠不会移动用户输入或复制消息。

Codex 拥有会话的执行设置。已有会话明确修改选择时，通过现有配置命令更新该 Thread，收到成功回执后确认展示；拒绝、只读或过期回执不会覆盖别的会话。原生通知尚未到达时，Gateway 将已确认的变更合入同一个设置快照和重放流。App Server 进程重启会丢失部分运行时设置，已确认的输入偏好经既有账号状态服务保存，按 SSH 主机、工作区和 Thread 隔离。打开已有会话时用它恢复输入框，缺失项取原生快照；只有显式发起新回合才将选择提交给 Codex 校验执行。新草稿读取同一账号、主机和工作区内的最近选择。草稿文字和输入设置的记忆独立，空输入也可以保留选择。

```mermaid
sequenceDiagram
    participant C as Codex App Server
    participant G as Gateway
    participant I as 工作区 sessions-index
    participant W as 自托管 Web
    participant E as 独立 Codex 进程
    C-->>G: 原生目录、运行状态与回合事件
    E->>E: 持有界定会话所有权的写锁并持久化回合
    G->>E: 经 SSH worker 只读核对回合及写者
    G-->>I: 当前主机的活动变化
    I->>G: 读取工作区的原生会话状态及等待标志
    I-->>W: 按 Thread 附加活动和等待提示
    G-->>W: 目录查询及可恢复的回合事件
    W->>W: 活跃时间排序、运行标志和回合消息投影
    W->>G: 修改特定 Thread 的输入设置
    G->>C: thread/settings/update
    C-->>W: 经 Gateway 确认该会话的新设置
    W->>G: 保存按会话恢复的选择和新草稿默认值
    W->>G: 用户发起下一轮时携带选定设置
    G->>C: turn/start 应用执行配置
```

| 验收 | 场景 | 断言 |
| --- | --- | --- |
| SH-SIDEBAR-RUNTIME | 在桌面与手机查看正在运行的会话和另一个项目的未打开会话；分别等待审批与输入，再恢复并完成；刷新页面 | 两条实际任务行独立更新转圈与等待提示；背景会话无需打开；只由原生活跃时间和稳定决胜字段决定「最近更新」顺序 |
| SH-SIDEBAR-EXTERNAL | 原生桌面进程和 Gateway App Server 共用本机历史。由独立进程启动后台或置顶任务，桌面与手机 Web 保持会话未打开，刷新页面，随后完成、中断或结束写者进程 | 原生列表返回 `notLoaded` 时，仍在执行的回合转圈。悬停与聚焦保留运行标志。终态、写者消失与主机切换清除旧标志。只有写锁或缺失写者的未结束历史均保持普通行外观。 |
| SH-SIDEBAR-RECENCY | 同一项目中的旧会话在新会话之后发起一轮，两轮并行。较早发起的轮次继续输出，较晚发起的轮次进入等待并先完成 | 任务行按最近一轮的原生活跃时间排序，整个过程中较晚发起的轮次在上方，行上的时间与顺序一致 |
| SH-TURN-INPUT-ORDER | 先收到答复，后补入回合首条用户消息；折叠、展开并重开；既有引导轮 | 提问在对应答复之前，过程收起时仍可见，引导位置与消息身份保留 |
| SH-COMPOSER-CONFIG | 两条会话设置不同的模式、模型及档位；切换、刷新、新建；远端进程重启或配置拒绝 | 每条会话恢复已确认的输入选择；同一作用域的全新草稿继承最近选择；下一轮重新提交选定的原生执行配置 |

这些行为经自托管 Web 的 replayable 适配器交付。桌面和手机浏览器都使用同一原生 Thread 和顺序；ZCode Desktop 的 continuous 链路继续由窗口 Host 和 ZCode CLI 交付。

隔离协议验收运行 `node selfhost/tests/sidebar-conversation-state.mjs` 和 `node selfhost/tests/workspace-services.mjs`。浏览器中的侧栏运行标志、等待提示、消息顺序和折叠由 SH-TURN-WORK 一起验证。独立进程的运行和退出使用真实 Codex CLI 执行 `node selfhost/tests/external-thread-activity.mjs`。

## 输入附件和历史图片预览

自托管 Web 的草稿以选中的 SSH 主机为上传目标。设备文件选择器、拖入的文件和图片、剪贴板中的文件和截图、程序加入的附件共用已有的分片上传事务。浏览器以草稿作用域和上传 ID 管理进度与重试。Gateway 将字节写入该 SSH 用户的 Codex 附件目录，返回文件引用后进度才完成。用户可单独发送一个或多个附件。手机从任务列表新建的草稿使用同一流程。

长纯文本粘贴遵循[聊天输入框规格](../../docs/ui/chat-long-paste-text-attachment.md)。浏览器在当前草稿中创建「粘贴文本」附件卡片，以同一事务上传完整 UTF-8 文件。「添加远程文件」、项目中的 `@` 文件引用和文件树「加入对话」复用所选文件在当前 SSH 主机上的绝对路径。原有行内引用及文字仍保留在用户正文中。

首轮、续轮、引导和排队使用同一个 Codex `UserInput` 构造器。文件和图片进入原装客户端的 `# Files mentioned by the user:` 段，长粘贴进入 `# Files pasted by the user:` 段，正文进入 `## My request:`。粘贴条目使用带引号的名称与完整文件路径，模型仍按路径读取长文本。图片条目加 `Image attachment: true`，Gateway 在同一 SSH 主机读取并随 `image.url` 发送 Base64 图片。单条消息的内嵌原始图片共用 20 MiB 预算。预算用尽、格式不支持内嵌或 SSH 读取失败时，剩余图片沿用 Codex 的 `localImage.path`，附件路径和原有大小上限有效。浏览器到 Gateway 的发送帧只传文件与图片引用。技能及应用的 UTF-8 位置按带前缀的原生全文计算。

Codex App Server 持有已接纳的输入、队列和历史。Web 从原生清单按顺序还原文件卡片和图片名称，正文从请求段读取。图片优先按本地路径匹配，剩余图片按原生项顺序对应。清单无法与结构化图片项对应时保留原文。旧 Web 记录继续识别独立的带标记 JSON 和 Gateway `attachments/<上传 ID>/<文件名>` 下面的旧 JSON。用户直接输入同形文件清单时保留其正文身份。

历史可包含原装客户端使用内容摘录作为标题的粘贴条目，显示时以已上传 `.txt` 的真实文件名作为附件名，气泡保留请求正文。点击已发送的附件卡片或正文内的工作区文件引用打开预览框。支持的格式显示内容及下载按钮，其他格式显示不能预览的说明及下载按钮。下载由用户点击按钮触发并保存原始字节，预览框保留。找不到文件、权限不足或超过读取上限时在当前界面显示失败状态。

附件卡片由 SessionBridge 在当前 Thread 的已投影附件中核对引用。正文内的文件链接使用链接目标和当前工作区的路径、身份及远程会话，通过绑定的文件服务读取。两条入口均走当前所选 SSH 主机的既有文件读取边界。预览框持有本次读取和下载状态，关闭或切换目标会停止继续读取并丢弃晚到结果。旧格式和刷新后的历史沿用同一规则。文本可复用已读取的原始字节，已发送 PDF 按需加载页面范围，图片下载从原附件读取。空文件可下载。

打开已有 Thread 时，Codex 历史保有图片内容，Web 将图片投影到标准消息附件。`localImage.path` 通过当前主机的已认证文件服务分块读取。`image.url` 中的 Base64 AVIF、GIF、JPEG、PNG 和 WebP 沿用同一缩略图和大图预览，单张解码大小沿用 20 MiB 附件限制。投影以 Turn、消息和图片在消息中的位置生成引用，读取时从当前 Thread 的原生消息分块解码。带 HTTP(S) 地址的历史图片在消息处显示文件名，在会话「来源」中提供外部打开入口。打开入口前浏览器不向外部图片地址发请求，Gateway 不代理该地址。重连和向上加载历史共用原生消息投影。

```mermaid
sequenceDiagram
    participant W as 自托管 Web
    participant G as Gateway
    participant H as 当前 SSH 主机文件服务
    participant C as Codex App Server
    W->>W: 选择、拖放或粘贴附件，暂存分片
    W->>G: 提交附件
    G->>H: 写入所选主机的附件目录
    H-->>W: 文件引用，经 Gateway 返回
    W->>G: 提交正文及文件引用，沿用原生投递方式
    opt 图片在内嵌预算内
        G->>H: 按引用读取图片字节
    end
    G->>C: 提交原生清单、正文及图片项
    C-->>W: 经 Gateway 回传或恢复原生输入
    W->>W: 从原生用户输入投影正文和附件
    W->>W: 点击附件或正文文件引用，打开预览框
    opt 格式可预览，或用户点击下载
        W->>G: 通过会话引用或当前工作区路径读取
        G->>H: 读取同一主机的文件
        G-->>W: 预览或下载所需的字节
    end
    alt 本地图片
        W->>G: 按当前 Thread 的文件引用读取
        G->>H: 分块读取文件
        G-->>W: 图片预览所需的字节
    else 内嵌图片
        W->>W: 核对原生消息引用并分块解码
    else 外链图片
        W->>W: 展示文件名及来源链接，等待主动打开
    end
```

| 验收 | 设置与操作 | 证据 |
| --- | --- | --- |
| SH-DRAFT-IMAGE | 桌面和手机宽度新建会话，分别选择、粘贴和拖入图片，在上传完成后发送 | 只创建一个 Thread。Codex 收到同一原生文件清单与图片项，回显保留文件名和原始图像 |
| SH-DRAFT-PASTE | 桌面和手机在新任务粘贴阈值以下及达到阈值的纯文本，包含 Unicode 和混合换行 | 短文本进入正文，长文本显示行数并按原始字节上传。上传完成前发送不可用，首轮只传正文和已选主机的文件引用 |
| SH-SENT-ATTACHMENT | 发送长文本与普通文件，混合选择设备附件、远程文件、图片和正文。检查首轮、续轮、引导、排队以及刷新后的原生输入 | 文件顺序与名称一致，路径可用。发送后的长文本可完整阅读，原生文件清单从正文收起。历史 JSON 和用户写入的同形正文仍可读 |
| SH-NATIVE-PASTE-AND-FILES | 桌面和手机打开含原装客户端粘贴、Markdown、PDF、二进制和缺失文件的历史，点击附件及正文中的 README 引用 | 所有入口先打开预览框。可预览文件显示内容和下载按钮，二进制只在用户点击下载后读取并保存原字节。正文文件引用使用当前工作区路径。缺失文件给出反馈 |
| SH-NATIVE-IMAGE | 桌面和手机打开原装客户端产生的文档、本地图片、跨分块内嵌图片及外链历史，预览大图后刷新，再主动打开来源链接 | 原装客户端和 Web 的同类消息都显示正文、文件名和图片。对得上的清单折起。外链只在主动打开时请求，非图片数据不会渲染为缩略图 |

回归入口为 `node selfhost/tests/image-attachments.mjs`、`node selfhost/tests/native-input.mjs` 和 `node selfhost/tests/native-delivery.mjs`。隔离 Codex 的续轮与冷恢复使用 `node selfhost/tests/native-extension-composer.mjs`。

## 终端命令审批

桌面和手机宽度的自托管 Web 共用审批卡片。完整命令只显示在命令预览中。Codex 提供独立的审批理由时，在预览上方显示理由。没有理由、或理由与命令相同时，直接显示命令预览。

Web 按当前待答请求的 `availableDecisions` 提供已支持的决定。Codex 提供原生命令前缀决定时，显示「允许类似命令」和完整前缀，说明 Codex 会保存这条规则。较旧的 Codex 未提供决定列表时，可使用请求中的 `proposedExecpolicyAmendment`；没有有效前缀的命令继续使用基本选项。Codex 单独提供 `acceptForSession` 时显示「允许本会话」。命令前缀决定使用 Codex 提供的原始参数序列，匹配和规则保存由远端 Codex 管理。

```mermaid
sequenceDiagram
    participant C as 远端 Codex
    participant G as Gateway
    participant W as 自托管 Web
    C-->>G: 当前命令审批请求及可用决定
    G-->>W: 审批事件或重连快照
    W->>W: 单次命令预览、理由及原生选项
    W->>G: 同一请求 ID 和所选原生决定
    G->>C: 回复待答请求
    C-->>G: 请求已处理
    G-->>W: 清除待答卡片
```

| 验收 | 设置与操作 | 证据 |
| --- | --- | --- |
| SH-COMMAND-APPROVAL | 桌面和手机宽度接收实时和恢复的命令审批，覆盖无理由、独立理由、重复理由、显式与兼容前缀、显式禁用前缀及会话放行 | 卡片中完整命令只出现一次；独立理由和完整前缀可读；点击所选决定后发出一次原生应答，卡片随请求处理而消失 |

浏览器回归入口为 `node selfhost/tests/command-approval.mjs`。

## 流式回复补同步

浏览器的 `SessionBridge` 持有当前工作区的 Web 订阅，远端 Codex 持有原生 Thread 与已接受的轮次。桌面宽度和手机宽度的 Web 都使用 replayable 投影。V4 会话、会话索引和工作区配置发生帧装配故障时，适配层在已有订阅上发布恢复快照，并依照公共 V4 协议返回 `{ ack: { subscriptionId, mode: "snapshot", logEpoch } }`。快照与确认可能先后抵达，接收方核对当前订阅后应用快照。订阅失效使用 `fault.subscription.notOwned`，由会话投影发起重新订阅。补同步只读取已有投影，不重发用户输入。原生 Desktop 的 continuous 订阅由独立的 Host 适配层管理。

```mermaid
sequenceDiagram
    participant V as Web 会话投影
    participant B as SessionBridge
    participant C as 远端 Codex
    C-->>B: 当前轮次事件
    B-->>V: 流式投影帧
    V->>B: resync 当前订阅
    B-->>V: 同一订阅的 ACK 与恢复快照
    C-->>B: 后续轮次事件
    B-->>V: 同一 Thread 的后续投影
```

SH-RESYNC 验收在浏览器已有部分回复时制造帧装配故障，观察原订阅恢复、同轮后续内容和完成状态。另核对索引与配置的恢复确认，并验证已经关闭的订阅返回明确的归属错误。

### 单条思考状态

远端 Codex 持有每条思考的生命周期。原生时间线在 `completedAtMs` 记录该条的完成时间，条目可以省略 `status`。实时完成通知由 Gateway 转为同一条目的 `status: "completed"` 更新。桌面和手机 Web 通过同一投影使用这两类完成凭据，仅在轮次运行中且条目尚未完成时显示「正在思考」。整轮的「工作中」由轮次状态决定。

```mermaid
sequenceDiagram
    participant C as Codex App Server
    participant G as Gateway
    participant W as Web 会话投影
    C-->>G: 时间线包含仍在运行的轮次和已完成条目的 completedAtMs
    G-->>W: 激活或恢复快照
    Note over W: 已完成条目结束流式展示，仍在进行的条目继续显示「正在思考」
    C-->>G: 当前条目 item/completed
    G-->>W: 按轮次和条目 ID 更新为 completed
    Note over W: 该条结束，整轮仍显示「工作中」
```

浏览器回归 `node selfhost/tests/session-resync.mjs` 在桌面和手机宽度打开进行中的轮次，核对带完成时间的历史思考、仍在进行的思考、同一订阅补同步及单条实时完成后的状态。

### 原生会话活动明细

Codex App Server 拥有条目生命周期和可读思考摘要。流式摘要到达后，Web 在工具或正文出现前即可展示灰色摘要。原生历史项的标题使用最新可读摘要片段，带有效起止时间的思考展示条目耗时。只含思考的分组收起和展开均使用 Bot 图标。展开的命令保留原始命令与输出，直接显示 App Server 提供的读文件、搜索和列目录动作及命令耗时。多条动作属于原命令，保留原顺序与重复读取。

原生桌面独占写入时，Gateway 通过 `fs/getMetadata` 定期核对该 SSH 主机上经 Codex 返回的会话记录文件版本。实际验证发现原生写入者持续打开文件时，App Server 的 `fs/watch` 通知可能漏掉追加。初次读到文件版本及版本变动时，Gateway 通知当前 Web 订阅读最新原生时间线页。同一订阅每次只发一条元数据查询。Web 串行合并同一会话的条目和状态，保留重叠的已加载历史与行身份。页间出现缺口时重锚最新页，并用其原生游标恢复更早历史。其他进程的流式增量以其在原生历史落盘为边界。主机世代变化、切换会话和关闭浏览器沿现有恢复与释放路径处理。桌面 continuous 的写入和事件链路仍由原生 Host 持有，自托管桌面和手机宽度使用相同的 Web replayable 投影。

```mermaid
sequenceDiagram
    participant C as 原生 Codex 写入者
    participant G as SSH Gateway
    participant W as Web 当前会话订阅
    W->>G: 打开会话并收到只读快照
    G->>C: 查询已验证的会话记录文件版本
    C-->>G: 首次或变化后的版本
    G-->>W: 当前主机和 Thread 的历史变更通知
    W->>G: 读取最新时间线页
    G->>C: 只读读取原生持久化条目
    G-->>W: 当前条目、耗时、动作和翻页游标
    Note over W: 按同一会话的条目身份更新摘要、动作和轮次状态
```

| 验收 | 操作 | 预期 |
| --- | --- | --- |
| SH-ACTIVITY-WATCH | 原生持锁并保持记录文件打开时进入 Web，等待一条思考及命令落盘，然后结束轮次、切换会话或模拟 SSH 重连 | 文件版本改变就补读并更新摘要和完成状态，相同版本不重读时间线。历史/动作按身份合并，旧回包与当前会话隔离。释放订阅时停止查询。 |
| SH-ACTIVITY-DETAILS | 在桌面和手机宽度注入首条思考增量，再完成该条并展开含多条读取动作的活动组 | 工具和正文出现前已经显示灰色摘要，完成后使用实际耗时，收展图标一致。命令保留完整输入与输出，四次读取按原顺序展示。 |

## 连接异常提示

Codex App Server 持有模型请求及当前轮次状态。Web 收到当前轮次首条 `error` 通知且 `willRetry` 为真时，立即在回复区显示模型重连。Codex 提供次数时按原通知展示，次数缺失时显示纯文本进度。收到当前线程的 WebSocket 回退告警时显示正在通过 HTTPS 连接。同轮再次产生模型内容、下一轮开始或轮次结束时清除进度。最终失败从 `turn/completed` 或原生历史中读取，模型超时与其他模型连接失败使用输入框上方现有错误横幅，聊天记录与继续发送入口保留。

初次进入或重连时，Gateway 从现有有界事件缓冲读取与活动轮次对应的最近恢复事件，截止于原快照的回放游标。后续事件继续通过原订阅推进。浏览器与 Gateway 的连接由浏览器 `Gateway` 管理。WebSocket 意外关闭、握手失败或已认证的连接心跳超时时，保留工作区并显示自动重连，收到 `ready` 即清除。SSH 主机链路由 Gateway 的 Host Supervisor 管理，Web 使用认证后的主机生命周期事件提示当前主机的连接进度与失败，连接成功后清除。其他主机的事件不影响当前工作区。重连继续通过原订阅恢复线程，轮次由远端 Codex 继续负责。

需要 SSH 多因素认证的主机在 Gateway 重启后保持待连接。订阅主机生命周期时，Host Supervisor 向订阅者返回同一登录账号下仍需主动连接的主机状态。用户在主机列表或已打开的工作区点击「连接主机」后才发送 `host.mfa.connect`。Gateway 原有 MFA 管理器持有 SSH 挑战与超时，认证完成前可用 `host.mfa.request` 重放当前挑战。Web 展示选定主机的实际提示文本和输入可见性，以原 `host.mfa.submit` 提交单项回答或用 `host.mfa.cancel` 取消。处于多项挑战时可取消并从原生 SSH 客户端处理。验证码只存在当次表单和当前认证 WebSocket 内，断线、取消、切换账号或主机时清除输入，连接成功后清除该主机提示。其余主机和已有会话的重连路径继续按原订阅运行。

```mermaid
sequenceDiagram
    participant C as Codex App Server
    participant G as Gateway 与 Host Supervisor
    participant W as 桌面或手机 Web
    C-->>G: 当前轮次重试、传输回退或最终失败
    G-->>W: canonical 事件及回放游标
    W->>G: 心跳或 WebSocket 自动重连
    G-->>W: ready、活动轮次恢复事件及后续增量
    W->>G: 订阅登录账号的主机生命周期
    G-->>W: 当前待连接的 MFA 主机及后续状态
    W->>G: 用户点击后连接选定主机
    G-->>W: 主机请求认证时下发实际挑战
    W->>G: 同一认证连接提交回答或取消
    G-->>W: 当前主机认证与连接结果
```

| 验收 | 设置与操作 | 证据 |
| --- | --- | --- |
| SH-NETWORK-MODEL | 当前轮次模拟 `2/5`、无次数重试、HTTPS 回退、输出恢复、最终超时及页面重开 | 重试即时可见、进度随同轮清除、重连恢复有效进度、失败原因可见且聊天记录保留 |
| SH-NETWORK-LINK | 断开浏览器 WebSocket、模拟心跳丢失和 SSH 主机失败，再恢复连接 | 桌面和手机提示对应链路、恢复清除、其他主机事件隔离、重连未重发输入 |
| SH-NETWORK-MFA | Gateway 重启后订阅、显式 SSH 连接、异主机挑战、取消后重试和提交、切换两个主机 ID 相同的账号 | 连接入口持续可见。切换账号时等该账号的主机目录返回后再显示挑战与名称。挑战可填写、取消或重试，确认后清除。输入保持在当次验证里。 |

SSH 多因素认证沿用 [Gateway 原认证命令](https://github.com/yunhaoli24/codex-gateway/blob/76200537c19f0c4075153c1458667a07e804db6c/server/utils/gateway/realtime/handlers/host-mfa.ts) 与[主机认证界面](https://github.com/yunhaoli24/codex-gateway/blob/76200537c19f0c4075153c1458667a07e804db6c/app/components/sidebar/host-tree/HostMfaDialog.vue)。

## SSH 主机配置、测试与切换

桌面 Web 的侧栏顶栏左侧显示当前 SSH 主机，右侧依次显示对话历史的后退、前进。窄侧栏截断长主机名，悬停或聚焦切换按钮可读全名。手机 Web 从任务首页顶部切换主机。点击当前主机打开「SSH 工作区」弹窗，关闭后回到当前对话或任务首页。首次登录与 `?manage=1` 直接显示同一份主机目录。主机名、头像、修改连接和打开远程目录由主机目录管理，登录账号可从侧栏底部管理。连接后优先打开该主机的上次有效项目，其次打开已有项目或远程家目录。

添加或编辑主机时先填连接地址、SSH 用户名、端口和登录方式。地址可接受主机名、`user@host`、`ssh://user@host:port` 或带可选 `-p` 的简单 SSH 命令。粘贴时将用户与端口填入各自的字段。空端口沿用网页服务的 SSH 配置或默认 22。空显示名称使用地址。新建默认选 SSH 密钥，另可用远程机器的 SSH 密码或网页服务已加载的密钥。选中后显示对应凭据及说明，服务文件路径明确指网页服务运行环境。主机指纹与 SOCKS5 代理归入高级选项。试连遇到主机身份验证失败时展开指纹区，继续以已核实的指纹或可信 `known_hosts` 校验。编辑保留已保存的认证方式和服务端凭据规则。

「外观」使用与 Tabby 同版本的 Font Awesome Free 6.7.2 实心、常规和品牌图标。常用连接图标优先显示，整个目录可按名称、关键字或 `fab fa-docker` 这样的类别与类名组合搜索。结果分批展示，搜索得到唯一匹配项时可按 Enter 选择。自选色应用到图标前景。主机列表、桌面侧栏和手机设备栏显示同一图标与颜色。选择器将类名和可选前景色合存到现有头像字段，例如 `fab fa-docker:#2496ed`。已有图标名解析为对应的 Font Awesome 图标，已有 PNG 头像沿用原格式。图片使用统一的 128px 正方形缩略图。只有保存才提交外观，账号头像和主机标识各自持久化，外观编辑复用现有配置事件。

「测试连接」使用当前草稿，由 Gateway 创建一次独立的 SSH 认证连接。测试通过即表示 SSH 认证成功。需要交互验证时显示对应结果，由用户保存后在进入工作区时继续验证。连接失败显示所在阶段及原因，测试可以取消。HTTP 请求关闭时销毁试连连接。试连只执行 SSH 握手和认证，配置及 Codex 运行时由各自原入口管理。

进入主机和打开目录复用 Host Supervisor 的连接。主机目录显示认证与 Codex 准备进度，两类等待均可取消。用户取消时先停止当前页面的导航，然后由 Gateway 暂停该账号该主机的未完成连接和自动重试，撤销相应 MFA 请求和未完成的 RPC 建立。SSH 池在无其他主机或传输引用时立即中止底层连接。用户显式重试恢复该主机的连接准入，连接世代防止旧结果写回新尝试。已连接的主机由现有连接和会话订阅所有者管理。

```mermaid
sequenceDiagram
    participant W as 桌面或手机 Web
    participant H as Gateway Host Supervisor
    participant S as SSH 连接池
    participant C as 远端 Codex
    W->>S: 当前草稿测试（独立的认证连接）
    S-->>W: 认证、验证要求或失败
    W->>H: 主动连接已保存主机
    H->>S: 复用或建立已验证 SSH
    S->>C: 建立现有 App Server 连接
    alt 连接完成
        H-->>W: 打开选定远程目录
    else 用户取消
        W->>H: 停止这一主机的连接
        H->>S: 释放未完成连接，阻止旧尝试重入
        H-->>W: 已取消，可以再次连接
    end
```

主机目录与连接后选目录参考 [Zed Remote Projects](https://zed.dev/docs/remote-development)和 [Codex 的 SSH 项目连接](https://learn.chatgpt.com/docs/remote-connections)。图标搜索和选色参考 [Tabby 连接配置](https://github.com/Eugeny/tabby/blob/master/tabby-settings/src/components/editProfileModal.component.pug)及[图标前景色的实现](https://github.com/Eugeny/tabby/blob/master/tabby-core/src/components/profileIcon.component.pug)。表单与样式沿用本仓库的 Web 界面。

### 账号头像

左下角显示网页登录账号的用户名和头像。用户打开账号设置选择图片或恢复默认头像，再单独保存。现有 PNG、JPEG、WebP 图片处理统一裁剪为 128px 缩略图，输入限 4 MB。没有头像时用账号首字作为回退。头像通过认证的 `PATCH /api/selfhost/account/avatar` 按登录账号 ID 保存，`GET /api/auth/me` 返回当前账号头像。当前标签立即更新，其他浏览器在重新打开或刷新后读取。用户名和密码修改沿用现有重新验证与会话撤销流程。

```mermaid
sequenceDiagram
    participant U as 账号设置
    participant G as 网页服务
    participant D as 账号记录
    U->>U: 选图并预览缩略图
    U->>G: 保存当前账号头像
    G->>D: 校验当前会话并写入账号 ID
    G-->>U: 返回已保存的头像
    U->>U: 更新侧栏与设置预览
```

### 右上角计划

右上角状态面板从当前 Thread 最新已生成的完整计划展示标题。首个 Markdown 一级标题优先，缺失时取首个有内容的行。用户点击标题打开现有计划详情。进度列表仍由 `turn/plan/updated` 的步骤渲染，完整正文来自原生 `plan` 条目。桌面侧栏、窄屏浮层和手机抽屉对标题及点击采用同一规则。计划和步骤跟随当前 Thread 的实时投影及恢复快照。

## Codex 子智能体名称与详情

右上会话状态、目录和标签页使用原生昵称或代理路径末段的任务名。无可读名称时显示简短任务描述，最后使用本地化「子智能体」。路径和 Thread ID 保留在协议身份中。长名称可从状态行的完整名称和右侧详情标题读取。父子关系来自当前主机的 Codex 会话和时间线。

Gateway 对已卸载的原生子智能体收到明确的 Codex 恢复拒绝后，读取同一 Thread 的持久历史，并校验原生子智能体类型。历史沿用已有分页与快照链路，并以只读方式显示。已经可订阅的运行中子智能体继续使用实时链路。父会话保持自己的订阅和写入权限。桌面宽度使用右侧标签，手机 Web 使用现有抽屉。

自托管状态面板、目录与详情标签共用头像色板，按子 Thread ID 稳定选色。同一子智能体更名或结束时保持原颜色，色板可复用。目录的已结束总数和行都取自同一分页结果，已加载的更早历史参与计数。

详情顶栏显示子 Thread 当前配置或最后持久化的模型与推理强度。网关快照携带子 Thread 元数据及可用的实时设置。字段缺失时显示未知模型或推理档位暂不可用。无用户气泡的轮次收紧顶部间距，保留时间线、耗时和已折叠的工具过程。桌面标签及手机抽屉使用同样的显示规则。

```mermaid
flowchart LR
    Native[原生子 Thread 和设置] --> Snapshot[该子 Thread 的快照]
    Snapshot --> Header[只读详情顶栏]
    Parent[父 Thread 已回放的时间线] --> Directory[子智能体目录分页结果]
    Directory --> Rows[已结束总数和行]
    Id[子 Thread ID] --> Palette[状态面板、目录和标签的头像色]
```

| 验收 | 设置与操作 | 证据 |
| --- | --- | --- |
| SH-SSH-CONFIG | 1480px 与 390px 粘贴 SSH 地址，在添加和编辑中测试正确凭据、失败、MFA 和取消，再改字段重试 | 自动填写用户和端口，显示当前结果。取消关闭试连连接，编辑和测试沿用同一份凭据规则，主机配置仅在保存后变化。 |
| SH-SSH-APPEARANCE | 旧主机、选择登录方式，输入 `fab fa-docker` 选图标，再设置自选色、保存后重开和取消修改 | 旧主机可读，登录方式说明对应凭据来源。浅色与深色主题中的预览、导航与主机卡片显示 Font Awesome 品牌图标的实际字形和保存的前景色。取消保留此前配置。 |
| SH-ACCOUNT-AVATAR | 选图保存、刷新、新浏览器登录及移除头像 | 仅当前账号更新，左下角即时显示，其他账号及已登录会话保持各自状态。 |
| SH-PLAN-TITLE | 在 1480px、窄桌面和 390px 查看完整计划与实时进度，点击标题 | 面板先显示正文的实际标题。标题点击打开同一条计划，步骤更新仍跟随当前会话。 |
| SH-SSH-HEADER | 桌面侧栏缩至最小，用长主机名打开主机目录，并在两个对话间后退、前进；手机返回任务首页再打开目录 | 桌面切换入口与两个箭头在同一顶栏，主机名可读全称，两个箭头按历史回放。手机任务首页有一个切换入口。 |
| SH-SSH-OPEN | 从项目侧栏当前主机打开目录，再取消遇到停滞或验证的主机。重试后进入项目，另在深链接查看连接失败后重试 | 旧对话在目录弹窗关闭后仍可读，错误及取消可见，晚到的完成和其他主机事件无法触发导航。仅完成有效连接后进入项目。 |
| SH-CODEX-CHILD | 从状态栏及目录打开有层级路径的运行中和已卸载子智能体，切换、重开并回看历史 | 两种宽度显示短名称和完整历史。运行中的现有订阅继续接收原生更新。Cold child 用同一远端 Thread 的只读历史，父对话与项目归属保持一致。 |
| SH-CODEX-CHILD-DETAIL | 读取更早历史后打开含多页已结束记录的目录；在桌面和手机查看型号与父会话不同的子 Thread，并打开缺字段的旧记录 | 页标题合计所有已投影的结束项，翻页保持合计，状态面板、目录和详情标签中同一子 Thread 颜色一致。详情显示子 Thread 的实际字段，旧记录提示字段缺失，两条无用户气泡的轮次之间留白缩小。 |

浏览器验收运行 `node selfhost/tests/ssh-connections-browser.mjs` 和 `node selfhost/tests/status-panel.mjs`。连接测试在临时账号和端口中运行 `node selfhost/tests/ssh-connections-gateway.mjs <Gateway 构建入口>`。已卸载子智能体的原生错误与转录分页由 `node selfhost/tests/history-recovery-gateway.mjs` 覆盖。

## 2026-11-24 发布验收

### SSH 会话与逐轮变更

发布镜像为 `zcode-selfhost:20261124-native-ssh`，应用提交为 `3a53d37b`。真实服务的桌面和手机宽度均通过登录、SSH 项目、历史、文件与会话操作验收。1236px 的右上面板可收展，390px 的抽屉可查看 Git。在专用 Mac 工作区通过真实文件审批产生单文件补丁，确认预览后首次撤销成功。刷新后原对话和文件卡仍在，既有文件和 Git 暂存区逐字节核对通过。手机纯图片首发在独立浏览器重开后，缩略图和原图均可解码，原图的 SHA-256 与上传样本相同。

同一 Mac、同一提示、`gpt-6.2-sol` 和 `low` 的计时如下。直连起点为写入原生 `turn/start`，网页起点为浏览器发送对应请求。隔离服务和线上均通过真实 SSH 使用该 Mac。各组均未发生模型重试。

| 路径 | 样本 | 接纳 | 首个文字增量 | 浏览器首字可见 | 完成 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 原生 App Server | 3 次中位数 | 2 ms | 7.766 s | — | 8.358 s |
| 隔离 Web 服务 | 3 次中位数 | 94 ms | 8.674 s | 8.736 s | 9.162 s |
| 正式 Web 服务 | 1 次 | 72 ms | 8.647 s | 8.732 s | 9.290 s |

0.170.0 和 0.172.0 的独立官方二进制各通过 9 组使用合成模型响应的协议验收，包括新旧历史、引导、队列、分支、压缩、结构化输入与重启恢复。浏览器隔离回归覆盖双端审批竞争、断网与 SSH 恢复。独立 Compose 实例完成了健康检查失败、重试、真正回退至原镜像、重新登录及历史读取。仓库类型检查与架构检查通过，Lint 为 537 条告警、0 错误。

### 扩展管理、滚动与复制

发布镜像 `zcode-selfhost:20261124-codex-extensions` 对应应用提交 `c7c3f8a1`。在正式服务从 1480px 和 390px 的独立浏览器登录，通过 SSH 打开三个管理入口。实测主机返回 17 个已安装应用，其中 14 个返回了工具清单，另读取到 48 项技能。安装、卸载、同名插件来源区分、应用与技能开关分别在隔离配置和浏览器夹具中验证，覆盖官方 Codex 0.170.0 与 0.172.0。

使用正式服务的前端资源和固定对话样例，1236px 和 1480px 均能在窗口最右侧拖动主对话滚动条，950px 弹层和 390px 抽屉通过回归。局域网 HTTP 的桌面点击和手机触摸均成功复制带中文与表情的表格，实际粘贴保留表头、分隔行和全部数据行。安全上下文与拒绝写入在浏览器隔离回归中验证。手机场景使用 Chromium 触摸模拟。

本版类型检查和架构检查通过。Lint 为 530 条告警、0 个错误，受影响的工程测试 281 项通过、1 项跳过。

## 2026-11-25 扩展中心发布验收

正式服务已更新至 `zcode-selfhost:20261125-workspace-extensions-final`。发布前备份 SQLite 和服务配置，记录上一版健康镜像的精确 ID。验收使用独立网页登录账号和专用 SSH 项目。桌面与手机宽度从侧栏进入同一个扩展中心，加号内的管理入口可返回原聊天草稿。

| 正式服务场景 | 实际结果 |
| --- | --- |
| 1480px，经 SSH 使用 Mac 上的 Codex 0.172.0 选择 Google Drive | 原生目录和详情页各有 47 个工具。完成一次主机连接检查后，从点击「应用」到「使用 Google Drive」可见的一次采样是 8.124 秒。选择应用并发送后，真实模型返回了目录中的 `mcp__codex_apps__google_drive_search`。验证范围为工具发现。 |
| 390px，经 SSH 使用 Linux 上的 Codex 0.171.0 管理项目技能 | 从作用域菜单直达当前项目，停用和恢复测试技能，打开远端 `SKILL.md`，点击「使用」后再发送。受控模型在收到指定技能正文后返回验收标记。手机触摸复制这条真实回复，可粘贴到未发送的输入框。 |
| 390px，在同一隔离主机管理插件 | 通过来源对话框添加私有市场，安装插件、停用、恢复，从已安装列表带入草稿并发送。页面重开后可见原回复，随后在界面卸载插件并移除市场。 |

三条正式会话都从独立启动的 Codex App Server 用 `thread/read` 和 `thread/turns/list` 读回。应用和插件保留原生 `mention`，技能保留原生 `skill` 和所选路径。官方 0.170.0、0.172.0 还分别通过了 1480px 与 390px 的作用域验收，覆盖同名条目、跨主机过滤和项目 B 的草稿归属。手机宽度使用 Chromium 触摸模拟。

隔离服务重启后实测需要主动连接的 SSH 主机，网页显示连接入口，点击后同一请求从 HTTP 502 恢复为 200。回归还通过了右侧面板、逐轮文件卡、撤销冲突，以及两种宽度下普通 HTTP、安全上下文和剪贴板拒绝的六组实际粘贴。`pnpm typecheck` 和架构检查通过，Lint 为 530 条告警、0 个错误，本次 React Hooks 专项新增告警为 0。受影响工程测试 281 项通过、1 项跳过，发布与上游管理测试 7 项通过。

## 发布后的空间回收

在构建机和服务端确认新版验收通过后，清理该次发布的临时构建目录、传输归档及本项目已替换的镜像。Compose 更新等待 `codex-web` 健康才进入镜像清理。保留当前镜像、任意容器引用的镜像、晚于当前版本构建的候选镜像及更新前的一版回滚镜像。清理的镜像限于 `zcode-selfhost` 发布仓库。清理前核对 Docker daemon 与已验证的容器 ID 和镜像 ID，若更新失败则保留发布前镜像。

SH-RELEASE 验收覆盖健康更新后清理废弃标签、已有容器和回滚引用、其他项目镜像和失败更新保留现场。持久数据卷、数据库、配置、密钥及备份由服务端部署独立管理。

## 会话文本复制

Markdown 表格、代码块、消息和链接复制写入当前设备剪贴板。表格保留现有 Markdown 文本格式，包括表头、分隔行、各数据行与单元格转义。代码块和消息保留已有文本内容。Markdown 链接菜单与分享成功结果复制各自的完整 URL。空内容保留当前剪贴板。

`IPlatformService.writeClipboardText` 管理文本写入。安全上下文使用浏览器 Clipboard API；局域网 HTTP 缺少该 API 时在原点击或键盘激活中同步执行浏览器的文本复制命令，保留焦点和选区。只读分享的共享渲染器使用同一个浏览器实现。浏览器拒绝写入时显示本地化失败提示。成功反馈只在浏览器确认写入后展示。

```mermaid
flowchart LR
    Click[用户点击或键盘激活] --> Text[渲染器生成原有复制文本]
    Text --> Clipboard[当前设备的剪贴板]
    Clipboard -->|写入成功| Success[现有成功反馈]
    Clipboard -->|拒绝或不支持| Failure[本地化失败提示]
```

SH-CLIPBOARD 浏览器验收使用 `node selfhost/tests/clipboard.mjs`。1480px 和 390px 在非安全 HTTP 与安全上下文均点选表格、代码块和消息复制并实际粘贴，核对 Unicode、换行和成功反馈。桌面右键和手机长按后，用链接菜单复制完整 URL，等菜单结束退场后再将焦点移入验收用的粘贴输入框。拒绝写入时显示失败，粘贴仍得到原有内容。私有分享页验证复用的表格和代码块复制，以及复制后的焦点与选区。分享成功结果用受控的已发布状态验证复制链接。

验收使用 Chromium Headless Shell 的内存剪贴板。预览服务仅监听回环地址，浏览器显式选择直连，并将普通 HTTP 场景的测试域名解析到该地址。安全与拒绝场景在 URL 中使用回环地址。文档导航最多等待 30 秒，进入工作区后按对话内容和操作反馈判断就绪。JavaScript 和样式由同一预览服务直接返回，权限拒绝由文档的 `Permissions-Policy` 响应头触发。可运行 `pnpm exec playwright-core install chromium --only-shell` 安装，也可用 `SELFHOST_CLIPBOARD_HEADLESS_SHELL` 指定已安装的 Headless Shell。

参考 [OpenAI App Server 协议](https://learn.chatgpt.com/docs/app-server)、[Codex CLI 项目协议](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/app-server-protocol/src/protocol/common.rs)、[Codex CLI 的自动命名](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/tui/src/app/thread_title.rs)。

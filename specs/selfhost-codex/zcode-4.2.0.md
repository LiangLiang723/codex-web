# ZCode 4.2.0 集成验收

完整合入 ZCode 主线发布快照 82a618d43999f50b22115cfba5d602ec2c6b9e8b。上游负责 CLI、桌面、共用界面和传输协议。自托管 Web 使用原有登录、主机、远程目录、工作区、原生会话、能力开关和设备适配。保留原生桌面与手机远控各自的传输语义。网关基线 fa1cd2b66c8f7e55a93a5bfac9b7beeb6de5c6c2 保持独立。

```mermaid
sequenceDiagram
  participant W as 自托管 Web
  participant G as 登录网关
  participant H as SSH 主机
  participant C as Codex app-server
  W->>G: 验证登录及主机归属
  G->>H: 以工作区身份打开对应目录
  H->>C: 按原生 Thread 发送或恢复
  C-->>G: 返回原生事件及恢复结果
  G-->>W: 只投影对应主机、工作区和会话
```

## 回归范围

- 核对 36 个三方冲突文件及自动合并的定制点。保留部署说明、许可、架构边界、现有五种语言和新增的西班牙语、巴西葡萄牙语、印尼语、印地语与土耳其语、新建草稿、应用和插件引用、账号持久化、主题及桌宠。自托管隐藏的商业更新入口继续受原有平台能力约束。
- 在桌面和移动视口验证登录、退出、弱网重试、SSH 项目、目录、侧栏、设置、审批、附件、运行中发送、历史恢复、分享与文件状态。用实际网关、SSH 和原生 CLI 验证发起和重载。
- 核对 23 项原有诊断。保留 Hook 响应变化与单次初始化的区别，避免重连重复触发或输入被重置。类型、Lint、架构、网关补丁、推送门禁和发布镜像须通过验证。

## 远程连接和持久化边界

连接向导由 `useRemoteConnectionFlow` 组合。状态、请求标识和入口代次只创建一次。建立连接、安装、更新、放弃、目录确认和偏好恢复消费这一组状态。事件回调读取当前渲染参数，外部事件订阅只在对应依赖变化时更新。入口已消费后，用户修改表单或取消连接均不能触发新连接。跨工作区共享的设备同一次恢复仍按工作区键分别去重。验证关闭和重开、取消后迟到回包、确认安装、新意图和断开重连。

原生浏览器访问记录按照上游迁移至工作区和远端会话作用域。自托管只允许账号数据库存储持久界面数据，网页缩略图不得在浏览器新建跨账号共享的 IndexedDB。验证新建任务在模型视图为空时保留远端最近选择，后续选择可用时按 4.2 规则处理。远端工作进程用 CommonJS 打包时须可解析 Node 内置模块。

自托管桌面 Web 的长会话右边缘保留可拖动的原生滚动条，正文与输入框对齐。手机保留触控滚动，弹出状态面板不遮住轨道。侧栏删除时等待异步菜单布局稳定后再点，仍需用户二次确认。桌宠从紧凑位移动到右栏的动画结束后，中心与状态面板对齐。工作台首次加载不提前请求附件预览器和无关语言包。

## 三方合并记录

| 序号 | 文件 | 合并处理 |
| --- | --- | --- |
| 1 | `README.md` | 沿用自托管安装与更新说明，更新主版本和登录说明。 |
| 2 | `architecture-policy.yaml` | 保留账号存储边界，合入上游模型清单规则。 |
| 3 | `docs/coding-plan-webview-bridge.md` | 保留本地删除决策，不恢复已移除的商业桥接文档。 |
| 4 | `packages/shared/src/zcode-protocol-v4/snapshot.ts` | 同时保留来源列表和历史最近文件变化。 |
| 5 | `packages/shared/src/zcode-protocol-v4/transport.ts` | 合入文本、Office 和二进制预览协议并保留附件授权。 |
| 6 | `packages/ui/src/UpdateStatusDialogController.tsx` | 采用上游统一的更新状态判断，移除重复变量。 |
| 7 | `packages/ui/src/WorkspaceFileTree.tsx` | 保留延迟加载，使用新目录图标。 |
| 8 | `packages/ui/src/app-shell/AnimatedSidePanePanel.tsx` | 在稳定的标签对象中加入两种审查和附件标题。 |
| 9 | `packages/ui/src/app-shell/SubagentDirectorySidePane.tsx` | 合并等待状态、自托管配色和缺省标题。 |
| 10 | `packages/ui/src/components/ai-elements/mermaid-block.tsx` | 跟随系统外观原地更新，保留按需加载渲染器。 |
| 11 | `packages/ui/src/components/ai-elements/message.tsx` | 合并代码主题上下文与按需数学插件、会话隔离。 |
| 12 | `packages/ui/src/feedback/FeatureRequestDialog.tsx` | 合并反馈参数，保留正确的格式化函数依赖。 |
| 13 | `packages/ui/src/i18n/locales/en-US.ts` | 保留自托管文案，合并新增菜单与额度文案，去除重复的附件键。 |
| 14 | `packages/ui/src/i18n/locales/ja-JP.ts` | 保留自托管文案，合并新增菜单与额度文案，去除重复的附件键。 |
| 15 | `packages/ui/src/i18n/locales/ko-KR.ts` | 保留自托管文案，合并新增菜单与额度文案，去除重复的附件键。 |
| 16 | `packages/ui/src/i18n/locales/ru-RU.ts` | 保留自托管文案，合并新增菜单与额度文案，去除重复的附件键。 |
| 17 | `packages/ui/src/i18n/locales/zh-CN.ts` | 保留自托管文案，合并新增菜单与额度文案，去除重复的附件键。 |
| 18 | `packages/ui/src/lib/settingsNavigation.ts` | 保留隐藏入口和账号存储适配，加入工作树导航意图。 |
| 19 | `packages/ui/src/project-sidebar/ProjectDirectoryProvider.tsx` | 保留排序依赖，接入当前任务的主动定位。 |
| 20 | `packages/ui/src/project-sidebar/index.tsx` | 共用项目选择与提交上下文，导出新文件夹图标。 |
| 21 | `packages/ui/src/settings/CodingPlanEmbeddedWebviewDialog.tsx` | 合入用户变动时的重新注入规则。 |
| 22 | `packages/ui/src/settings/SubagentsSection.tsx` | 保留编辑表单初值身份，换对象后重置提交状态。 |
| 23 | `packages/ui/src/store/browserRecentVisitsStore.ts` | 采用工作区级迁移，用 Storage.key 枚举。自托管禁用设备级截图数据库。 |
| 24 | `packages/ui/src/updateStatusModel.ts` | 统一更新动作与上游状态枚举。 |
| 25 | `packages/ui/src/useTheme.ts` | 保留账号主题读写，接入系统主题订阅。 |
| 26 | `packages/ui/src/v4/ConversationComposer.tsx` | 保留 SSH 校验期间的新输入与预填，合并 Undo 和提交结算。 |
| 27 | `packages/ui/src/v4/ConversationFileSummaryPanel.tsx` | 按文件变动版本请求详情，保留稳定读取引用。 |
| 28 | `packages/ui/src/v4/ConversationRowView.tsx` | 区分自托管原生文件读取与平台侧栏预览，保留图片重试。 |
| 29 | `packages/ui/src/v4/ConversationStatusPanel.tsx` | 保留自托管 Git、计划、引用、子任务和移动面板，合入上游文件状态。 |
| 30 | `packages/ui/src/v4/ConversationTimeline.tsx` | 保留原生滚动条、侧栏留白、输入框对齐与移动滚动。 |
| 31 | `packages/ui/src/v4/SessionPane.tsx` | 复用每会话的取消控制器，恢复 Git 接线和桌宠，保留写锁及模型归属检查。 |
| 32 | `packages/ui/src/v4/composer/newTaskDraft.ts` | 保留计划偏好，按上游规则补齐同模型可用推理级别。 |
| 33 | `packages/ui/src/v4/composer/useComposerAttachments.ts` | 浏览器走上传队列，桌面保留本地化提示。 |
| 34 | `packages/ui/src/v4/useV4SessionQuotaBanner.ts` | 合入额度和并发状态刷新，保留配额隐藏规则。 |
| 35 | `packages/web/src/share-manage/ConversationShareManagePage.tsx` | 沿用上游拆分后的文案模块，保留 Codex Web 品牌。 |
| 36 | `third-party/inventory.json` | 按实际依赖和源码重新生成第三方声明与清单。 |

### 补充验收

- 依照 React Hooks 专项检查覆盖根配置忽略的组件，复测快捷命令、复制后焦点和只读模式。空命令列表不应在每次重绘时失效。
- 文件应用菜单读取当前加载器。Mermaid 仅在需要时订阅页面可见性。切换媒体时暂停旧视频，方向键使用当前选择与编辑保护。预览和动效在卸载时释放本次挂载的资源。
- Office 查看器切换文档时清理对应缩略图和媒体。表格按工作表、坐标和选区变化通知宿主。切换语言后错误采用当前语言，保留同一文档的查看状态。
- Web 构建保留上游普通模式的公开 OAuth 标识及地址覆盖，值统一通过 shared 的 endpoint 入口解析。自托管发布使用 selfhost 模式，构建配置不向它注入这些常量，登录与会话仍归自托管网关管理。
- 桌面端扩展设置测试的模拟扩展路径由 E2E 隔离运行目录生成，通过参数传给 Electron 进程，不使用宿主系统的固定临时目录。

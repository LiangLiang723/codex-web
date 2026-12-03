# Chat Long Paste Text Attachment

## 背景

聊天输入框使用 Lexical 承载正文。用户把超长文本直接粘进输入框时，会让编辑器序列化、草稿同步和移动端输入体验都变重。现有附件链路已经能发送 `text/plain` 文件附件，因此长文本粘贴应进入附件语义，而不是继续扩张正文。

## 产品规则

- 仅处理剪贴板里的纯文本内容。
- 当纯文本大于等于 15,360 个 UTF-16 code units 时，输入框拦截正文粘贴并创建 `.txt` 附件。
- 触发判断不依赖行数：单行超长 JSON、日志或 base64 同样会转成附件；小段多行文本只要低于阈值，仍保持浏览器和 Lexical 默认粘贴行为。
- 行数仍按 `\n` / `\r\n` / `\r` 兼容计算，但只作为附件 chip 的展示元信息，不参与是否转附件的判断。
- 同一次粘贴包含文件时优先处理文件。表格剪贴板同时提供文本和自动生成的图片时，按已有规则优先处理表格文本。
- 宿主临时文件创建失败时，输入框显示附件错误。自托管 Web 超过附件大小限制时显示大小提示，上传失败时显示附件的失败状态并沿用现有重试入口。
- 转附件不自动改写输入框已有正文；空正文也允许只带附件提交。
- 附件数量继续复用聊天附件上限：最多 8 个。

## 附件数据

长文本粘贴附件在 UI 侧记录为 `sourceKind: "clipboard-text"`，并保留：

- `lineCount`：原始剪贴板文本行数。
- `charCount`：原始剪贴板文本字符数。
- `sizeBytes`：文本作为 UTF-8 文件的字节数。
- `filename`：机器可追踪的 `.txt` 文件名，例如 `pasted-text-20260627-153012.txt`。
- `localPath` 或 `file`：宿主临时文件路径，或浏览器创建的 UTF-8 `File`。

长文本内容落盘到 `{ZCODE_DATA_BASE_DIR || HOME}/.zcode/tmp/paste-attachments/YYYY-MM-DD/`。文件名使用时间戳文件名加随机后缀，避免暴露正文内容或发生冲突。发送协议复用现有 `kind: "file"`、`mimeType: "text/plain"`、`localPath` 路径，并携带 `sourceKind: "clipboard-text"` 标记，不再携带 `textContent`，避免长文本直接进入 prompt payload 或模型上下文。

Agent 接收该标记后必须把它当作用户上传的临时本地文件附件处理：模型请求里只出现文件路径附件引用，不自动读取文件正文，也不生成 `prompt_attachment` system reminder。只有模型后续显式调用文件读取工具时，临时文件内容才进入上下文。普通用户上传的小型文本文件保持既有行为，可以继续被投影为 Read-like 附件上下文。

网页端通过 `IPlatformService.createTempTextAttachment` 判断连接是否提供桌面文件路径。手机 Web 远控通过 shared-host/platform proxy 写到已连接的桌面宿主。自托管 Web 创建 `text/plain` 文件，由当前草稿的附件队列按原始 UTF-8 字节上传，沿用 20 MiB 文件上限和上传进度。选中的 SSH 主机接收文件，返回可读的附件引用；首轮、续轮、排队和引导通过既有附件路径提交。

```mermaid
sequenceDiagram
    participant C as 输入框与草稿附件队列
    participant D as 桌面宿主
    participant G as 自托管 Gateway
    participant H as 当前 SSH 主机
    C->>C: 长文本粘贴，保留正文和行数
    alt 桌面或手机远控
        C->>D: 创建宿主临时文件
        D-->>C: 返回文件路径
    else 自托管 Web
        C->>C: 创建 UTF-8 文本文件
        C->>G: 当前主机的附件上传事务
        G->>H: 写入文件
        H-->>C: 经 Gateway 返回可用路径
    end
    C->>C: 附件就绪后允许发送
```

自托管浏览器验收覆盖阈值以下的直接粘贴、等于阈值的附件、超过普通文本预览长度的 Unicode 附件、上传前禁止发送，以及带正文或仅附件提交时使用当前 SSH 主机的路径。桌面宽度与手机宽度分别执行，入口见 [自托管附件验收](../../specs/selfhost-codex/README.md#输入附件和历史图片预览)。

## UI 展示

Composer 附件区保持一行 chip：

```text
[clipboard-pen-line] 粘贴文本 · 128 行 [x]
```

- 图标使用 lucide `ClipboardPenLine`。
- 标题使用国际化文案，不直接展示机器文件名。
- 行数作为同一行元信息展示；空间不足时标题/元信息整体截断，删除按钮固定在右侧。
- chip 主体和删除按钮浮层都使用 `background` 作为底色，避免右侧遮罩和附件主体出现不同 surface 层级。
- 删除按钮参考 side pane tab：在 chip 右侧使用 hover/focus 显示的浮层关闭区，并用渐变遮罩覆盖文本末尾，避免行数文本和按钮互相挤压。
- 视觉风格复用现有 inline attachment chip，不新增卡片式容器。

## 多端边界

- 桌面端、Web 端、手机远控都走同一 UI paste 逻辑和同一 prompt attachment 协议，不新增 runtime、不改变 shared-host attachment 架构。
- 该功能只影响提交前的 composer 输入组织，不改变 desktop continuous 与 web remote replayable 的 task stream 语义。

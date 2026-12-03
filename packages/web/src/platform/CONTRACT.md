# Web 平台适配

`createWebPlatform` 是普通 Web 和手机远控共用的 IPlatformService 实现。平台代理仍只路由原有获准操作；文件保存始终发生在当前浏览器，不把远端文件路径传给桌面下载器。

- `saveFile` 接收原始 ArrayBuffer 或 URL 读取结果，最多 50 MiB，允许空文件。
- URL 内容按流读取并检查实际字节数；异常停止读取。只接受 HTTP、HTTPS、data、blob 来源。
- 下载文件名清理路径和非法字符；触发后移除临时链接并回收 Blob URL。
- success 只表示交付给浏览器下载，不能视为用户已确认或文件已落盘。取消下载无法被页面可靠观察。
- `writeClipboardText` 在用户激活期间接收非空文本，写入当前浏览器所在设备的剪贴板。Clipboard API 缺失时使用同步文本复制命令；写入被拒绝或浏览器无法执行时拒绝 Promise。
- `createTempTextAttachment` 由手机远控的桌面平台代理提供。自托管 Web 的草稿附件队列使用浏览器 `File` 和当前 SSH 主机的附件上传服务。
- 此模块不持有工作区、任务、session 或 stream 状态；现有远控连接、事件和 owner 语义保持不变。

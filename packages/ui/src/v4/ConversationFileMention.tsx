import { useState, type ReactNode } from "react";
import { selfHostedBuild } from "@zcode/shared/runtimeEnv";
import { ChatFilePreviewDialog, type ChatFilePreviewSource } from "@/ChatMediaAttachmentPreviewDialog.js";
import { ImagePreviewDialog } from "@/components/ai-elements/image-preview-dialog.js";
import { cn } from "@/components/lib/utils.js";
import { useImageFilePreview, type ImageFilePreviewContext } from "@/hooks/useImageFilePreview.js";
import { useOptionalServices } from "@/hooks/useServices.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { readFileCopy } from "@/file-menu/index.js";
import { inferAttachmentMimeType, isTextLikeAttachment } from "@/lib/chatAttachmentMetadata.js";
import { getPathLeaf } from "@/lib/path.js";

const clickable = "cursor-pointer rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function ConversationFileMention({
  href,
  label,
  context,
  className,
  children,
}: {
  href: string;
  label: string;
  context?: ImageFilePreviewContext;
  className: string;
  children: ReactNode;
}) {
  const preview = useImageFilePreview(href, context);
  const fileService = useOptionalServices()?.fileService;
  const { intl } = useZCodeIntl();
  const path = preview.path;
  const read = selfHostedBuild && fileService && path
    ? (signal: AbortSignal) => readFileCopy(fileService, path, signal)
    : undefined;
  if (!preview.available) {
    // 正文文件引用有自己的路径，即使消息没有附件卡片也能通过当前工作区打开。
    if (path && read) return (
      <WorkspaceFileMention key={preview.key} filename={getPathLeaf(path) || label} label={label} read={read} className={className}>
        {children}
      </WorkspaceFileMention>
    );
    return <span className={className}>{children}</span>;
  }
  return (
    <>
      <button
        type="button"
        data-image-file-mention=""
        aria-haspopup="dialog"
        aria-label={`${intl.formatMessage({ id: "chat.attachments.preview.open" })}: ${label}`}
        className={cn(className, clickable)}
        onClick={() => void preview.open()}
      >
        {children}
      </button>
      <ImagePreviewDialog
        initialIndex={0}
        open={preview.state !== null}
        onOpenChange={(open) => {
          if (!open) preview.close();
        }}
        items={[
          {
            alt: label,
            filename: path && read ? getPathLeaf(path) || label : label,
            src: preview.state?.src,
            loading: preview.state?.loading,
            error: preview.state?.error,
            readForDownload: read,
          },
        ]}
      />
    </>
  );
}

function WorkspaceFileMention({ filename, label, read, className, children }: {
  filename: string;
  label: string;
  read: ChatFilePreviewSource["read"];
  className: string;
  children: ReactNode;
}) {
  const { intl } = useZCodeIntl();
  const [source, setSource] = useState<ChatFilePreviewSource | null>(null);
  const open = () => {
    const mime = inferAttachmentMimeType(filename);
    const text = isTextLikeAttachment({ filename, mimeType: mime });
    const isMedia = mime === "application/pdf" || mime.startsWith("video/");
    setSource({ filename, mediaType: text ? "text/plain" : mime, preview: text ? "text" : isMedia ? "media" : "unsupported", read });
  };
  return (
    <>
      <button
        type="button"
        data-chat-file-mention=""
        aria-haspopup="dialog"
        aria-label={`${intl.formatMessage({ id: "chat.attachments.preview.openFile" })}: ${label}`}
        className={cn(className, clickable)}
        onClick={open}
      >
        {children}
      </button>
      {source ? <ChatFilePreviewDialog source={source} onClose={() => setSource(null)} /> : null}
    </>
  );
}

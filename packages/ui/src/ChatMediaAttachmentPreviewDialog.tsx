import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { Button } from "@/components/ui/button.js";
import type { PdfViewerLabels, PdfViewerSource } from "@/components/ui/pdf-viewer.js";
import { useOptionalPlatform } from "@/hooks/usePlatform.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";

// react-pdf/pdfjs 在模块导入阶段依赖浏览器 DOMMatrix；对话列表也会加载本组件，
// 导致 Node 测试和非 PDF 对话在真正打开预览前就触发浏览器专属依赖。仅在渲染 PDF 时懒加载，
// 保持图片/视频分支的加载行为不变，同时避免对话模块产生无条件的 PDF.js 副作用。
const LazyPdfViewer = lazy(async () => {
  const module = await import("@/components/ui/pdf-viewer.js");
  return { default: module.PdfViewer };
});

export interface ChatMediaAttachmentPreviewTarget {
  filename: string;
  mediaType: string;
  url?: string;
  pdfSource?: PdfViewerSource;
  textContent?: string;
  readForDownload?: ChatAttachmentReader;
}

export type ChatAttachmentReader = (signal: AbortSignal) => Promise<ArrayBuffer | string>;

export function ChatAttachmentDownload({
  filename,
  read,
}: {
  filename: string;
  read: ChatAttachmentReader;
}) {
  const platform = useOptionalPlatform();
  const { intl } = useZCodeIntl();
  const request = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => request.current?.abort(), []);

  if (!platform?.saveFile) return null;
  const download = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setFailed(false);
    try {
      const original = await read(controller.signal);
      if (controller.signal.aborted) return;
      const result = await platform.saveFile?.(
        typeof original === "string"
          ? { sourceUrl: original, suggestedName: filename }
          : { data: original, suggestedName: filename },
      );
      if (!result?.success && !result?.canceled) throw new Error("Attachment save failed");
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setPending(false);
      }
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      {failed ? (
        <span className="text-ui-sm text-destructive" role="alert">
          {intl.formatMessage({ id: "chat.attachments.preview.fileUnavailable" })}
        </span>
      ) : null}
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={() => void download()}>
        <Download aria-hidden="true" />
        {intl.formatMessage({ id: pending ? "codeViewer.loadingFile" : "chat.attachments.preview.downloadFile" })}
      </Button>
    </div>
  );
}

export interface ChatFilePreviewSource {
  filename: string;
  mediaType: string;
  preview: "text" | "media" | "unsupported";
  read: ChatAttachmentReader;
}

export function ChatFilePreviewDialog({ source, onClose }: { source: ChatFilePreviewSource; onClose: () => void }) {
  const [result, setResult] = useState<{
    source: ChatFilePreviewSource;
    original?: ArrayBuffer | string;
    content?: Pick<ChatMediaAttachmentPreviewTarget, "url" | "pdfSource" | "textContent">;
  }>();
  useEffect(() => {
    // 未知格式只打开说明，等用户点击下载再读取原始字节。
    if (source.preview === "unsupported") return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void source.read(controller.signal).then((original) => {
      if (controller.signal.aborted) return;
      let content;
      if (source.preview === "text") {
        if (typeof original === "string") throw new Error("Text attachment bytes unavailable");
        content = { textContent: new TextDecoder().decode(original) };
      } else if (typeof original === "string") {
        content = { url: original };
      } else if (source.mediaType === "application/pdf") {
        // PDF.js 若请求 Blob URL 会受自托管 connect-src 限制，直接传原始字节。
        content = { pdfSource: original };
      } else {
        objectUrl = URL.createObjectURL(new Blob([original], { type: source.mediaType }));
        content = { url: objectUrl };
      }
      setResult({ source, original, content });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ source });
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);

  const current = result?.source === source ? result : undefined;
  const original = current?.original;
  return (
    <ChatMediaAttachmentPreviewDialog
      attachment={{
        filename: source.filename,
        mediaType: source.mediaType,
        ...current?.content,
        readForDownload: original === undefined ? source.read : async () => original,
      }}
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      loading={source.preview !== "unsupported" && !current}
      error={Boolean(current && !current.content)}
      unsupported={source.preview === "unsupported"}
    />
  );
}

export function ChatMediaAttachmentPreviewDialog({
  attachment,
  open,
  onOpenChange,
  loading = false,
  error = false,
  unsupported = false,
}: {
  attachment: ChatMediaAttachmentPreviewTarget | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading?: boolean;
  error?: boolean;
  unsupported?: boolean;
}) {
  const { intl } = useZCodeIntl();
  const isVideo = attachment?.mediaType.startsWith("video/") === true;
  const isPdf = attachment?.mediaType.split(";", 1)[0]?.trim().toLowerCase() === "application/pdf";
  const isFile = attachment && !isVideo && !isPdf && !attachment.mediaType.startsWith("image/");
  const [videoState, setVideoState] = useState<"loading" | "ready" | "unsupported">("loading");
  useEffect(() => {
    setVideoState("loading");
  }, [attachment?.mediaType, attachment?.url, open]);
  const title = intl.formatMessage({
    id: "chat.attachments.preview.title",
  });
  const loadingLabel = intl.formatMessage({
    id: isVideo
      ? "chat.attachments.preview.videoLoading"
      : isPdf
        ? "chat.attachments.preview.pdfLoading"
        : isFile
          ? "codeViewer.loadingFile"
          : "chat.attachments.preview.loading",
  });
  const unavailableLabel = intl.formatMessage({
    id: isVideo
      ? "chat.attachments.preview.videoUnavailable"
      : isPdf
        ? "chat.attachments.preview.pdfUnavailable"
        : isFile
          ? "chat.attachments.preview.fileUnavailable"
          : "chat.attachments.preview.unavailable",
  });
  const unsupportedVideoLabel = intl.formatMessage({
    id: "chat.attachments.preview.videoUnsupported",
  });
  const pdfViewerLabels: Partial<PdfViewerLabels> | undefined = isPdf
    ? {
        loading: loadingLabel,
        loadError: unavailableLabel,
        noData: intl.formatMessage({ id: "codeViewer.pdf.noData" }),
        previousPage: intl.formatMessage({ id: "codeViewer.pdf.previousPage" }),
        nextPage: intl.formatMessage({ id: "codeViewer.pdf.nextPage" }),
        pageInput: intl.formatMessage({ id: "codeViewer.pdf.pageInput" }),
        zoomIn: intl.formatMessage({ id: "codeViewer.pdf.zoomIn" }),
        zoomOut: intl.formatMessage({ id: "codeViewer.pdf.zoomOut" }),
      }
    : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-5xl gap-0 overflow-y-auto rounded-xl p-0" showCloseButton>
        <DialogHeader className="gap-1 border-b border-popover-border px-4 py-3 pr-12">
          <DialogTitle className="truncate">{attachment?.filename ?? title}</DialogTitle>
          <DialogDescription className="truncate text-ui-base">
            {attachment?.mediaType ?? title}
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[72vh] min-h-64 items-center justify-center bg-background-alt p-4">
          {attachment?.textContent !== undefined ? (
            <pre
              data-text-attachment-preview="true"
              className="max-h-[calc(72vh-2rem)] w-full overflow-auto whitespace-pre-wrap break-words p-4 font-sans text-ui-base text-foreground"
            >
              {attachment.textContent}
            </pre>
          ) : attachment?.pdfSource || attachment?.url ? (
            isPdf ? (
              <Suspense
                fallback={
                  <p className="text-ui-base text-muted-foreground" role="status">
                    {loadingLabel}
                  </p>
                }
              >
                <LazyPdfViewer
                  source={attachment.pdfSource ?? attachment.url!}
                  className="h-[calc(72vh-2rem)] w-full"
                  labels={pdfViewerLabels}
                />
              </Suspense>
            ) : isVideo ? (
              videoState === "unsupported" ? (
                <p
                  className="max-w-xl px-6 text-center text-ui-base text-muted-foreground"
                  role="alert"
                >
                  {unsupportedVideoLabel}
                </p>
              ) : (
                <>
                  {videoState === "loading" ? (
                    <p className="text-ui-base text-muted-foreground" role="status">
                      {loadingLabel}
                    </p>
                  ) : null}
                  {/* MIME 可发送不代表当前 Chromium 能解码容器或 codec；
                  media error 只收口预览状态，不能反向修改附件或发送事实。 */}
                  <video
                    controls
                    playsInline
                    className={`max-h-[calc(72vh-2rem)] max-w-full rounded-lg ${
                      videoState === "loading" ? "invisible absolute" : ""
                    }`}
                    src={attachment.url}
                    onLoadedMetadata={() => setVideoState("ready")}
                    onError={() => setVideoState("unsupported")}
                  />
                </>
              )
            ) : (
              <img
                alt={attachment.filename}
                className="max-h-[calc(72vh-2rem)] max-w-full rounded-lg object-contain"
                src={attachment.url}
              />
            )
          ) : error ? (
            <p className="px-6 text-center text-ui-base text-destructive" role="alert">
              {unavailableLabel}
            </p>
          ) : loading ? (
            <p className="text-ui-base text-muted-foreground" role="status">
              {loadingLabel}
            </p>
          ) : unsupported ? (
            <p className="px-6 text-center text-ui-base text-muted-foreground">
              {intl.formatMessage({ id: "chat.attachments.preview.fileUnsupported" })}
            </p>
          ) : null}
        </div>
        {attachment?.readForDownload ? (
          <DialogFooter className="border-t border-popover-border px-4 py-3">
            <ChatAttachmentDownload filename={attachment.filename} read={attachment.readForDownload} />
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

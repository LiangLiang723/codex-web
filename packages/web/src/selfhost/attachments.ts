import { sha256 } from "@noble/hashes/sha256";
import {
  PROTOCOL_V4_LIMITS,
  type AttachmentRef,
  type V4AttachmentReadResult,
} from "@zcode/shared/zcode-protocol-v4";
import { z } from "zod";
import type { Gateway, Message } from "./gateway.js";
import {
  isNativeClipboardUpload,
  nativeImageMimeType,
  readNativeAttachmentInput,
  readNativeFileInput,
  restoreNativeTurnText,
} from "./nativeTurnInput.js";
import { rec, str, num, array } from "./nativeValues.js";
type Upload = {
  fileName: string;
  mime: string;
  total: number;
  count: number;
  checksum: string;
  chunks: Uint8Array<ArrayBuffer>[];
  bytes: number;
  ref?: string;
  committing?: Promise<{ ref: string }>;
};
export class AttachmentBridge {
  private uploads = new Map<string, Upload>();
  private completed = new Map<string, Pick<Upload, "count" | "checksum" | "fileName" | "mime" | "total"> & { ref: string }>();
  constructor(
    private gateway: Gateway,
    private hostId: number,
  ) {}
  async handle(method: string, p: Message): Promise<unknown> {
    const key = str(p.uploadId);
    const receipt = this.completed.get(key);
    if (method === "attachmentBeginV4") {
      const total = num(p.totalBytes),
        count = num(p.totalChunks);
      if (
        !key ||
        total < 0 ||
        total > 64 * 1024 * 1024 ||
        !Number.isInteger(count) ||
        count > 2048 ||
        count < 0
      )
        throw Error("附件超出大小限制");
      const existing = receipt ?? this.uploads.get(key);
      if (existing && (existing.checksum !== str(p.checksum) || existing.count !== count || existing.total !== total || existing.fileName !== str(p.fileName) || existing.mime !== str(p.mime))) {
        throw Error("同一上传 ID 的附件信息不一致");
      }
      if (receipt) return {uploadId:key, state:"committed", nextChunkIndex:receipt.count, ref:receipt.ref};
      if (!existing) {
        if (this.uploads.size >= 64) throw Error("同时上传的附件过多");
        this.uploads.set(key, {
          fileName: str(p.fileName),
          mime: str(p.mime),
          total,
          count,
          checksum: str(p.checksum),
          chunks: [],
          bytes: 0,
        });
      }
      const u = this.uploads.get(key)!;
      return {
        uploadId: key,
        state: u.ref ? "committed" : "staging",
        nextChunkIndex: u.ref ? u.count : u.chunks.length,
        ...(u.ref ? { ref: u.ref } : {}),
      };
    }
    const u = this.uploads.get(key);
    if (method === "attachmentAbortV4") {
      this.uploads.delete(key);
      return {};
    }
    if (receipt && method === "attachmentCommitV4") return {ref:receipt.ref};
    if (receipt && method === "attachmentChunkV4") return {uploadId:key,nextChunkIndex:receipt.count};
    if (!u) throw Error("附件上传已失效");
    if (method === "attachmentChunkV4") {
      if (u.chunks.length === p.chunkIndex) {
        const part = Uint8Array.from(atob(str(p.dataBase64)), (c) => c.charCodeAt(0));
        if (u.bytes + part.length > u.total) throw Error("附件字节数与声明不符");
        u.chunks.push(part);
        u.bytes += part.length;
      }
      return { uploadId: key, nextChunkIndex: u.chunks.length };
    }
    if (method !== "attachmentCommitV4") throw Error("不支持的附件请求");
    if (u.ref) return { ref: u.ref };
    if (!u.committing)
      u.committing = this.commit(u).then((result) => {
        // 已完成的回执用于重试，不能继续占用同一主机的并发上传名额。
        if (this.uploads.get(key) === u) {
          this.uploads.delete(key);
          this.completed.set(key, {ref:result.ref, count:u.count, checksum:u.checksum, total:u.total, fileName:u.fileName, mime:u.mime});
          if (this.completed.size > 2048) this.completed.delete(this.completed.keys().next().value!);
        }
        return result;
      }).finally(() => { u.committing = undefined; });
    return u.committing;
  }
  private async commit(u: Upload) {
    if (u.bytes !== u.total || u.chunks.length !== u.count) throw Error("附件尚未传输完成");
    const digest = sha256.create();
    for (const chunk of u.chunks) digest.update(chunk);
    if (
      "sha256:" + Array.from(digest.digest(), (b) => b.toString(16).padStart(2, "0")).join("") !==
      u.checksum
    )
      throw Error("附件校验失败");
    const form = new FormData();
    form.append(
      "files",
      new Blob(
        u.chunks.map((c) => c.buffer),
        { type: u.mime },
      ),
      u.fileName,
    );
    const response = await this.gateway.fetch("/api/uploads?hostId=" + this.hostId, {
      method: "POST",
      body: form,
    });
    const entry = array(rec(await response.json()).files)[0];
    const ref = str(entry?.path);
    if (!ref) throw Error("远程服务器未返回附件路径");
    u.ref = ref;
    u.chunks = [];
    return { ref };
  }
}

const chunkRequest = z.object({
  offset: z.number().int().nonnegative(),
  limit: z.number().int().positive().max(PROTOCOL_V4_LIMITS.attachmentChunkMaxBytes),
});

const imageRefPrefix = "codex-image:";
const nativeImageLocation = z.tuple([z.string(), z.string(), z.number().int().nonnegative()]);
type NativeImageLocation = { turnId: string; itemId: string };

function embeddedImage(url: string) {
  const header = /^data:image\/(avif|gif|jpeg|png|webp);base64,/iu.exec(url);
  if (!header) return;
  const bodyOffset = header[0].length;
  const encodedLength = url.length - bodyOffset;
  const padding = url.endsWith("==") ? 2 : url.endsWith("=") ? 1 : 0;
  const remainder = encodedLength % 4;
  const bytes = Math.floor((encodedLength * 3) / 4) - padding;
  if (
    remainder === 1 ||
    (padding > 0 && remainder !== 0) ||
    bytes <= 0 ||
    bytes > PROTOCOL_V4_LIMITS.attachmentMaxBytes
  )
    return;
  const format = header[1]!.toLowerCase();
  return { mime: `image/${format}`, fileName: `image.${format}`, bodyOffset, bytes };
}

function externalImage(url: string) {
  if (!/^https?:\/\//iu.test(url)) return;
  try {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password)
      return { href: parsed.href, fileName: parsed.pathname.split("/").at(-1) || parsed.hostname };
  } catch {
    // Codex 历史中的图片地址可以失效，仍保留同条消息的正文。
  }
}

type AttachmentEntry = { path: string; name: string; isImage?: boolean; sourceKind?: "clipboard-text" };
type AttachmentLink = { href: string; fileName: string };

function fileAttachment(file: AttachmentEntry): AttachmentRef {
  const pasted = isNativeClipboardUpload(file);
  const contentType = /\.pdf$/iu.test(file.name) ? "application/pdf" : "application/octet-stream";
  return {
    ref: file.path,
    fileName: file.name,
    mime: pasted ? "text/plain" : contentType,
    bytes: 0,
    ...(pasted ? { sourceKind: "clipboard-text" } : {}),
  };
}

function attachmentImagePositions(files: readonly AttachmentEntry[], parts: Message[]) {
  const local = new Map<string, number>();
  const inline: number[] = [];
  for (const [index, part] of parts.entries()) {
    if (part.type === "localImage") local.set(str(part.path), index);
    else if (part.type === "image" && embeddedImage(str(part.url))) inline.push(index);
  }
  const positions = new Map<AttachmentEntry, number>();
  const unmatched: AttachmentEntry[] = [];
  for (const file of files) {
    if (!file.isImage) continue;
    const index = local.get(file.path);
    if (index === undefined) unmatched.push(file);
    else positions.set(file, index);
  }
  // 原装客户端的内嵌图没有路径。仅在清单与剩余原生图片一一对应时按顺序绑定。
  if (unmatched.length && unmatched.length !== inline.length) return;
  unmatched.forEach((file, index) => positions.set(file, inline[index]!));
  return positions;
}

function imageAttachment(
  part: Message,
  index: number,
  location: NativeImageLocation | undefined,
  file: AttachmentEntry | undefined,
  links: AttachmentLink[],
): AttachmentRef | undefined {
  if (part.type === "localImage") {
    const path = str(part.path);
    if (!path.startsWith("/")) return;
    const fileName = file?.name ?? path.slice(path.lastIndexOf("/") + 1);
    const mime = nativeImageMimeType(fileName);
    if (mime) return { ref: path, fileName, mime, bytes: 0 };
  } else if (part.type === "image") {
    const url = str(part.url);
    // 使用消息位置读取内嵌字节。排队时没有消息位置，匹配的清单条目可直接保留路径。
    const ref = location
      ? imageRefPrefix + JSON.stringify([location.turnId, location.itemId, index])
      : file?.path;
    if (!ref) return;
    const inline = embeddedImage(url);
    if (inline) return { ref, fileName: file?.name ?? inline.fileName, mime: inline.mime, bytes: inline.bytes };
    const link = externalImage(url);
    if (!link) return;
    const fileName = file?.name ?? link.fileName;
    // 外链沿用文件标记和来源链接，避免图片组件在挂载时访问外站。
    links.push({ ...link, fileName });
    return { ref, fileName, mime: "text/uri-list", bytes: 0 };
  }
}

export function projectNativeUserAttachments(content: unknown, location?: NativeImageLocation) {
  const parts = array(content);
  const envelope = readNativeAttachmentInput(parts[0]);
  const positions = envelope && attachmentImagePositions(envelope.files, parts);
  const legacyIndex = parts.findLastIndex((part) => part.type === "text");
  const legacyFiles = positions ? undefined : readNativeFileInput(parts[legacyIndex]);
  const files = positions ? envelope!.files : legacyFiles ?? [];
  const links: AttachmentLink[] = [];
  const usedImages = new Set(positions?.values());
  const attachments = files.map((file) => {
    const index = positions?.get(file);
    if (index !== undefined) {
      const image = imageAttachment(parts[index]!, index, location, file, links);
      if (image) return image;
    }
    return fileAttachment(file);
  });
  for (const [index, part] of parts.entries()) {
    if (usedImages.has(index)) continue;
    const attachment = imageAttachment(part, index, location, undefined, links);
    if (attachment) attachments.push(attachment);
  }
  const body = legacyFiles && Array.isArray(content)
    ? content.filter((_, index) => index !== legacyIndex)
    : content;
  const text = restoreNativeTurnText(body).slice(positions ? envelope!.bodyOffset : 0);
  return { attachments, links, text };
}

function findEmbeddedImage(turns: Message[], ref: string) {
  if (!ref.startsWith(imageRefPrefix)) return;
  let decoded: unknown;
  try {
    decoded = JSON.parse(ref.slice(imageRefPrefix.length));
  } catch {
    return;
  }
  const location = nativeImageLocation.safeParse(decoded);
  if (!location.success) return;
  const [turnId, itemId, index] = location.data;
  const turn = turns.find((value) => value.id === turnId);
  const item = array(turn?.items).find((value) => value.id === itemId && value.type === "userMessage");
  const part = Array.isArray(item?.content) ? rec(item.content[index]) : {};
  if (part.type !== "image") return;
  const url = str(part.url);
  const image = embeddedImage(url);
  if (image) return { ...image, url };
}

function readEmbeddedImageChunk(
  turns: Message[],
  ref: string,
  offset: number,
  limit: number,
): V4AttachmentReadResult {
  const image = findEmbeddedImage(turns, ref);
  if (!image) throw Error("fault.attachment.previewUnavailable");
  const totalBytes = image.bytes;
  if (offset >= totalBytes) throw Error("fault.attachment.previewOffsetMismatch");
  const nextOffset = Math.min(offset + limit, totalBytes);
  // 对齐 Base64 的四字符组，只解码请求所在的一小段，再裁剪到准确的字节范围。
  const start = Math.floor(offset / 3);
  const end = Math.ceil(nextOffset / 3);
  const base64 = image.url.slice(image.bodyOffset + start * 4, image.bodyOffset + end * 4);
  if (/[^A-Za-z0-9+/=]/u.test(base64)) throw Error("fault.attachment.previewUnavailable");
  const decoded = atob(base64);
  if (decoded.length !== Math.min(totalBytes, end * 3) - start * 3)
    throw Error("fault.attachment.previewTruncated");
  return {
    dataBase64: btoa(decoded.slice(offset - start * 3, nextOffset - start * 3)),
    mediaType: image.mime,
    totalBytes,
    nextOffset: nextOffset < totalBytes ? nextOffset : null,
  };
}

export async function readNativeAttachmentChunk(
  gateway: Gateway,
  hostId: number,
  turns: Message[],
  request: Message,
): Promise<V4AttachmentReadResult> {
  const { offset, limit } = chunkRequest.parse(request);
  const path = str(request.ref);
  if (!path.startsWith("/")) return readEmbeddedImageChunk(turns, path, offset, limit);
  const attachment = turns
    .flatMap((turn) => array(turn.items))
    .filter((item) => item.type === "userMessage")
    .flatMap((item) => projectNativeUserAttachments(item.content).attachments)
    .find((file) => file.ref === path);
  if (!attachment) throw Error("fault.attachment.previewUnavailable");
  const fileStat = await gateway.request(
    "/api/selfhost/workspace",
    z.object({
      value: z.object({
        type: z.literal("file"),
        size: z.number().int().nonnegative().max(PROTOCOL_V4_LIMITS.attachmentMaxBytes),
      }),
    }),
    "POST",
    { hostId, channel: "file", method: "stat", args: [{ path }] },
  );
  const totalBytes = fileStat.value.size;
  if (totalBytes === 0 && offset === 0)
    return { dataBase64: "", mediaType: attachment.mime, totalBytes, nextOffset: null };
  if (offset >= totalBytes) throw Error("fault.attachment.previewOffsetMismatch");
  const length = Math.min(limit, totalBytes - offset);
  const { value } = await gateway.request(
    "/api/selfhost/workspace",
    z.object({ value: z.object({ binary: z.string() }) }),
    "POST",
    { hostId, channel: "file", method: "readFileRange", args: [{ path, offset, length }] },
  );
  const nextOffset = offset + length;
  return {
    dataBase64: value.binary,
    mediaType: attachment.mime,
    totalBytes,
    nextOffset: nextOffset < totalBytes ? nextOffset : null,
  };
}

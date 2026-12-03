import type { UploadedFileRecord } from "~~/shared/types";
import { nativeImageMimeType, nativeUserInputItems } from "../../selfhost-native-turn-input";
import { remoteFiles } from "../infra/host-services";
import type { HostWithSecret } from "../infra/ssh/ssh-types";
import { hostStore } from "../state/hosts";
import type { TurnStartInput } from "./types";

type Input = Pick<TurnStartInput, "text" | "files" | "images">;
type Image = NonNullable<Input["images"]>[number];

const inlineImageBudget = 20 * 1024 * 1024;
const supportedImageMime = /^image\/(avif|gif|jpeg|png|webp)$/u;

async function inlineImage(host: HostWithSecret, file: UploadedFileRecord, limit: number) {
  const mime =
    file.mimeType && supportedImageMime.test(file.mimeType)
      ? file.mimeType
      : nativeImageMimeType(file.name);
  if (!mime || limit <= 0 || file.size > limit) return;

  try {
    const { size, stream } = await remoteFiles.openRemoteFile(host, file.path, { maxSize: limit });
    const bytes = Buffer.alloc(size);
    let offset = 0;
    // SSH 的已验证文件句柄可能在读取时内容变化，确保发出的大小与实际读取结果一致。
    for await (const chunk of stream) {
      if (offset + chunk.length > size) return;
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (offset > 0 && offset === size)
      return { url: `data:${mime};base64,${bytes.toString("base64")}`, size };
  } catch {
    // Gateway 读取失败时保留原生本地图片输入，由同一主机的 Codex 按文件路径读取。
  }
}

export async function prepareNativeTurnInput(hostId: number, input: Input) {
  const files = input.files?.filter((file) => file.isImage) ?? [];
  if (!files.length) return nativeUserInputItems(input);

  const host = hostStore.getWithSecret(hostId);
  const filePaths = new Set(files.map(({ path }) => path));
  const existingImages = input.images ?? [];
  const images: Image[] = [];
  let remaining = inlineImageBudget;
  // 图片项沿用文件清单顺序。首轮、续轮、引导和排队都只物化一次，浏览器控制帧仍只传路径。
  for (const file of files) {
    const image = existingImages.find(({ path }) => path === file.path) ?? { path: file.path };
    const inline = host && !image.url ? await inlineImage(host, file, remaining) : undefined;
    if (inline) {
      images.push({ url: inline.url, detail: image.detail });
      remaining -= inline.size;
    } else {
      images.push(image);
    }
  }
  images.push(...existingImages.filter(({ path }) => !path || !filePaths.has(path)));
  return nativeUserInputItems({ ...input, images });
}

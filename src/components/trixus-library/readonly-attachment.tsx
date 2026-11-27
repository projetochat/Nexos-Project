import type { QuickReplyAttachment } from "@/lib/trixus-api";
import { formatMessageAttachmentSize } from "@/lib/message-attachment";
/** Preserve attachment identity without mounting upload/remove controls or arbitrary URLs. */
export function ReadonlyAttachment({ attachment }: { attachment?: QuickReplyAttachment | null }) {
  if (!attachment) return <>-</>;
  const embedded = attachment.dataUrl.startsWith(`data:${attachment.mimeType};base64,`);
  const audio =
    embedded && /^audio\/(?:mpeg|mp4|ogg|wav|webm|aac|flac)$/i.test(attachment.mimeType);
  const video = embedded && /^video\/(?:mp4|webm|quicktime)$/i.test(attachment.mimeType);
  const document =
    embedded &&
    /^(?:application\/(?:pdf|msword|vnd\.openxmlformats-officedocument\.(?:wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|vnd\.ms-excel|vnd\.ms-powerpoint|zip)|text\/plain)$/i.test(
      attachment.mimeType,
    );
  const image =
    /^image\/(?:png|jpeg|gif|webp)$/i.test(attachment.mimeType) &&
    attachment.dataUrl.startsWith(`data:${attachment.mimeType};base64,`);
  return (
    <span className="block space-y-1">
      {image && (
        <img
          src={attachment.dataUrl}
          alt={attachment.fileName}
          className="max-h-32 max-w-full rounded-lg object-contain"
        />
      )}
      {audio && <audio controls preload="none" src={attachment.dataUrl} className="max-w-full" />}
      {video && (
        <video
          controls
          preload="none"
          src={attachment.dataUrl}
          className="max-h-52 max-w-full rounded-lg"
        />
      )}
      <span className="block">{attachment.fileName}</span>
      <span className="block text-xs text-muted-foreground">
        {attachment.mimeType} · {formatMessageAttachmentSize(attachment.size)}
      </span>
      {(image || audio || video || document) && (
        <a
          href={attachment.dataUrl}
          download={attachment.fileName}
          className="inline-block text-xs text-primary hover:underline"
        >
          Baixar anexo
        </a>
      )}
    </span>
  );
}

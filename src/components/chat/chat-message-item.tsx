import { useState } from 'react'
import {
  AlertCircleIcon,
  CheckCheckIcon,
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  ImageIcon,
  LoaderCircleIcon,
  RotateCcwIcon,
} from 'lucide-react'
import { formatAttachmentSizeLabel } from '@/lib/schema/chat'
import type { ChatMessageItem } from '@/lib/schema/chat'
import { getPrivateAssetUrlFn } from '@/server/functions/media'
import { AspectRatio } from '@/components/ui/aspect-ratio'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface ChatMessageItemBubbleProps {
  message: ChatMessageItem
  isOwn: boolean
  orderId: string
  onRetryFailed?: (clientMessageId: string) => void
  onDownloadAttachment?: (objectKey: string, orderId: string) => Promise<string>
}

async function resolveDefaultPrivateUrl(
  objectKey: string,
  orderId: string,
): Promise<string> {
  const result = await getPrivateAssetUrlFn({
    data: { objectKey, orderId },
  })
  return result.url
}

/**
 * Opens a signed R2 asset URL in a new tab and falls back cleanly to an anchor click
 * when Safari / mobile WebViews suppress post-`await` `window.open`.
 */
export function openSignedUrlWithFallback(
  signedUrl: string,
  deps?: {
    openWindow?: (
      url: string,
      target: string,
      features: string,
    ) => unknown
    triggerAnchorClick?: (url: string) => void
  },
): 'window_open' | 'anchor_fallback' {
  const openFn =
    deps?.openWindow ??
    ((url: string, target: string, features: string) =>
      typeof window !== 'undefined' ? window.open(url, target, features) : null)

  const opened = openFn(signedUrl, '_blank', 'noopener,noreferrer')
  if (opened) {
    return 'window_open'
  }

  if (deps?.triggerAnchorClick) {
    deps.triggerAnchorClick(signedUrl)
    return 'anchor_fallback'
  }

  if (typeof document !== 'undefined') {
    const anchor = document.createElement('a')
    anchor.href = signedUrl
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
  }

  return 'anchor_fallback'
}

function formatMessageTime(isoDate: string): string {
  const parsed = new Date(isoDate)
  if (Number.isNaN(parsed.getTime())) {
    return ''
  }
  return parsed.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Renders a single order chat bubble for `text`, WebP `image`, untouched R2 `file`, `revision_note`, or `system`. */
export function ChatMessageItemBubble({
  message,
  isOwn,
  orderId,
  onRetryFailed,
  onDownloadAttachment,
}: ChatMessageItemBubbleProps) {
  const [isOpeningAsset, setIsOpeningAsset] = useState(false)
  const [assetError, setAssetError] = useState<string | null>(null)
  const [manualPreviewUrl, setManualPreviewUrl] = useState<string | null>(null)

  const handleOpenAttachment = async () => {
    if (!message.attachmentKey) {
      return
    }
    setAssetError(null)
    setIsOpeningAsset(true)
    try {
      const resolver = onDownloadAttachment ?? resolveDefaultPrivateUrl
      const signedUrl = await resolver(message.attachmentKey, orderId)
      if (message.messageType === 'image') {
        setManualPreviewUrl(signedUrl)
      }
      openSignedUrlWithFallback(signedUrl)
    } catch (err) {
      setAssetError(
        err instanceof Error
          ? err.message
          : 'Gagal menyiapkan tautan akses lampiran.',
      )
    } finally {
      setIsOpeningAsset(false)
    }
  }

  if (message.messageType === 'system') {
    return (
      <div className="flex justify-center py-1">
        <div className="rounded-full border border-border bg-muted/40 px-3 py-1 text-center text-xs text-muted-foreground">
          {message.content}
        </div>
      </div>
    )
  }

  if (message.messageType === 'revision_note') {
    return (
      <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="outline">Catatan Revisi</Badge>
            <span className="text-xs font-medium text-foreground">
              {message.senderName}
            </span>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {formatMessageTime(message.createdAt)}
          </span>
        </div>
        <p className="mt-2 whitespace-pre-line text-foreground">
          {message.content}
        </p>
      </div>
    )
  }

  const effectiveImageUrl = manualPreviewUrl ?? message.signedAttachmentUrl ?? null
  const isImage = message.messageType === 'image'
  const isFile = message.messageType === 'file'
  const retryKey = message.clientMessageId ?? message.id

  return (
    <div className={cn('flex w-full', isOwn ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'flex w-full max-w-md flex-col gap-2 rounded-lg border p-3 text-sm',
          isOwn
            ? 'border-primary/20 bg-primary/5 text-foreground'
            : 'border-border bg-card text-card-foreground',
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            {isOwn ? 'Kamu' : message.senderName}
          </span>
          <span className="tabular-nums">
            {formatMessageTime(message.createdAt)}
          </span>
        </div>

        {isImage && message.attachmentKey && (
          <div className="flex flex-col gap-2">
            {effectiveImageUrl ? (
              <div className="overflow-hidden rounded-md border border-border bg-muted">
                <AspectRatio ratio={16 / 10}>
                  <img
                    src={effectiveImageUrl}
                    alt={message.attachmentName ?? 'Lampiran gambar chat'}
                    className="size-full object-cover"
                  />
                </AspectRatio>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-md border border-dashed border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                <ImageIcon className="size-4 shrink-0" />
                <span className="truncate">
                  {message.attachmentName ?? 'Gambar lampiran R2'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="truncate text-xs text-muted-foreground">
                {message.attachmentName ?? 'Gambar WebP'}
                {message.attachmentSize
                  ? ` · ${formatAttachmentSizeLabel(message.attachmentSize)}`
                  : ''}
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={isOpeningAsset}
                onClick={handleOpenAttachment}
              >
                {isOpeningAsset ? (
                  <LoaderCircleIcon
                    data-icon="inline-start"
                    className="animate-spin"
                  />
                ) : (
                  <ExternalLinkIcon data-icon="inline-start" />
                )}
                Buka Gambar
              </Button>
            </div>
          </div>
        )}

        {isFile && message.attachmentKey && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 p-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-foreground">
                  {message.attachmentName ?? 'Dokumen Lampiran'}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {formatAttachmentSizeLabel(message.attachmentSize)}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={isOpeningAsset}
              onClick={handleOpenAttachment}
            >
              {isOpeningAsset ? (
                <LoaderCircleIcon
                  data-icon="inline-start"
                  className="animate-spin"
                />
              ) : (
                <DownloadIcon data-icon="inline-start" />
              )}
              Unduh File
            </Button>
          </div>
        )}

        <p className="whitespace-pre-line break-words text-foreground">
          {message.content}
        </p>

        {assetError && (
          <p className="text-xs text-destructive">{assetError}</p>
        )}

        {isOwn && (
          <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
            {message.deliveryStatus === 'sending' ? (
              <span className="inline-flex items-center gap-1">
                <LoaderCircleIcon className="size-3 animate-spin" />
                Mengirim...
              </span>
            ) : message.deliveryStatus === 'failed' ? (
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 text-destructive">
                  <AlertCircleIcon className="size-3" />
                  Gagal terkirim
                </span>
                {onRetryFailed && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => onRetryFailed(retryKey)}
                  >
                    <RotateCcwIcon data-icon="inline-start" />
                    Kirim Ulang
                  </Button>
                )}
              </div>
            ) : message.readAt ? (
              <span className="inline-flex items-center gap-1 text-primary">
                <CheckCheckIcon className="size-3.5" />
                Dibaca · {formatMessageTime(message.readAt)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1">
                <CheckIcon className="size-3.5" />
                Terkirim
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

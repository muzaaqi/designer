import { useEffect, useRef, useState } from 'react'
import {
  AlertCircleIcon,
  FileTextIcon,
  ImageIcon,
  ImagePlusIcon,
  LoaderCircleIcon,
  LockIcon,
  PaperclipIcon,
  SendIcon,
  XIcon,
} from 'lucide-react'
import { uploadChatAttachment } from '@/lib/media/chat-upload'
import type { StagedChatAttachment } from '@/lib/media/chat-upload'
import { formatAttachmentSizeLabel } from '@/lib/schema/chat'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

export interface ChatComposerProps {
  orderId: string
  isLocked: boolean
  lockReason?: string
  isSending: boolean
  onSend: (params: {
    text: string
    attachment?: StagedChatAttachment | null
  }) => Promise<boolean>
  onUploadAttachment?: (params: {
    orderId: string
    file: File
    kind: 'image' | 'file'
  }) => Promise<StagedChatAttachment>
}

export interface ExecuteChatComposerSubmitParams {
  text: string
  attachment: StagedChatAttachment | null
  handedOffUrls: Set<string>
  revokeUrl: (url: string) => void
  onSend: (params: {
    text: string
    attachment?: StagedChatAttachment | null
  }) => Promise<boolean>
}

/**
 * Submits a message from the composer cleanly and transfers ownership of any
 * `blob:` preview URL on success so the chat bubble renders immediately without flashing.
 */
export async function executeChatComposerSubmit(
  params: ExecuteChatComposerSubmitParams,
): Promise<boolean> {
  let ok = false
  try {
    ok = await params.onSend({
      text: params.text,
      attachment: params.attachment,
    })
  } catch {
    return false
  }

  if (ok && params.attachment?.localPreviewUrl?.startsWith('blob:')) {
    params.handedOffUrls.add(params.attachment.localPreviewUrl)
  }

  return ok
}

/** Order chat composer supporting Enter-to-send text, WebP image uploads, and untouched PDF/ZIP R2 files. */
export function ChatComposer({
  orderId,
  isLocked,
  lockReason,
  isSending,
  onSend,
  onUploadAttachment,
}: ChatComposerProps) {
  const [text, setText] = useState('')
  const [stagedAttachment, setStagedAttachment] =
    useState<StagedChatAttachment | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  const imageInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const handedOffUrlsRef = useRef<Set<string>>(new Set())
  const latestStagedRef = useRef<StagedChatAttachment | null>(null)
  latestStagedRef.current = stagedAttachment

  const revokeUrlSafely = (url: string) => {
    if (
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(url)
    }
  }

  const revokeIfOwnedByComposer = (item: StagedChatAttachment | null) => {
    if (
      item?.localPreviewUrl &&
      !handedOffUrlsRef.current.has(item.localPreviewUrl)
    ) {
      revokeUrlSafely(item.localPreviewUrl)
    }
  }

  useEffect(() => {
    return () => {
      revokeIfOwnedByComposer(latestStagedRef.current)
    }
  }, [])

  if (isLocked) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-border bg-muted/40 p-3 text-xs text-muted-foreground">
        <LockIcon className="size-4 shrink-0" />
        <span>
          {lockReason ??
            'Percakapan ditutup karena status pesanan telah selesai atau berakhir. Riwayat pesan dan lampiran tetap dapat dilihat.'}
        </span>
      </div>
    )
  }

  const handleSelectFile = async (
    event: React.ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'file',
  ) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) {
      return
    }

    setUploadError(null)
    setIsUploading(true)
    try {
      const uploader =
        onUploadAttachment ??
        ((p: { orderId: string; file: File; kind: 'image' | 'file' }) =>
          uploadChatAttachment(p))
      const nextAttachment = await uploader({ orderId, file, kind })
      revokeIfOwnedByComposer(stagedAttachment)
      setStagedAttachment(nextAttachment)
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Gagal mengunggah lampiran ke penyimpanan R2.',
      )
    } finally {
      setIsUploading(false)
    }
  }

  const handleClearAttachment = () => {
    revokeIfOwnedByComposer(stagedAttachment)
    setStagedAttachment(null)
    setUploadError(null)
  }

  const canSubmit =
    !isUploading &&
    !isSending &&
    (text.trim().length > 0 || stagedAttachment !== null)

  const submitCurrentMessage = async () => {
    if (!canSubmit) {
      return
    }
    const outgoingText = text
    const outgoingAttachment = stagedAttachment
    const ok = await executeChatComposerSubmit({
      text: outgoingText,
      attachment: outgoingAttachment,
      handedOffUrls: handedOffUrlsRef.current,
      revokeUrl: revokeUrlSafely,
      onSend,
    })
    if (ok) {
      setText('')
      setStagedAttachment(null)
      setUploadError(null)
    }
  }

  const handleFormSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void submitCurrentMessage()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submitCurrentMessage()
    }
  }

  return (
    <form onSubmit={handleFormSubmit} className="flex flex-col gap-3">
      {uploadError && (
        <Alert variant="destructive">
          <AlertCircleIcon />
          <AlertTitle>Lampiran gagal diunggah</AlertTitle>
          <AlertDescription>{uploadError}</AlertDescription>
        </Alert>
      )}

      {stagedAttachment && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 p-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2.5">
            {stagedAttachment.kind === 'image' ? (
              <ImageIcon className="size-4 shrink-0 text-muted-foreground" />
            ) : (
              <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
            )}
            <div className="min-w-0">
              <p className="truncate font-medium text-foreground">
                {stagedAttachment.attachmentName}
              </p>
              <p className="text-muted-foreground tabular-nums">
                {stagedAttachment.kind === 'image' ? 'WebP terkompresi' : 'File R2'}
                {' · '}
                {formatAttachmentSizeLabel(stagedAttachment.attachmentSize)}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Hapus lampiran"
            onClick={handleClearAttachment}
          >
            <XIcon />
          </Button>
        </div>
      )}

      <Textarea
        aria-label="Tulis pesan untuk pesanan ini"
        placeholder="Tulis pesan untuk pesanan ini (Enter untuk kirim, Shift+Enter baris baru)..."
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={handleKeyDown}
        rows={3}
        disabled={isSending}
      />

      <input
        ref={imageInputRef}
        type="file"
        accept="image/webp,image/jpeg,image/png,image/avif"
        className="hidden"
        aria-label="Pilih file gambar chat"
        onChange={(event) => {
          void handleSelectFile(event, 'image')
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.zip,application/pdf,application/zip,application/x-zip-compressed,image/webp,image/jpeg,image/png,image/avif"
        className="hidden"
        aria-label="Pilih dokumen atau arsip chat"
        onChange={(event) => {
          void handleSelectFile(event, 'file')
        }}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUploading || isSending}
            onClick={() => imageInputRef.current?.click()}
          >
            {isUploading ? (
              <LoaderCircleIcon
                data-icon="inline-start"
                className="animate-spin"
              />
            ) : (
              <ImagePlusIcon data-icon="inline-start" />
            )}
            Gambar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUploading || isSending}
            onClick={() => fileInputRef.current?.click()}
          >
            <PaperclipIcon data-icon="inline-start" />
            File
          </Button>
        </div>

        <Button type="submit" size="sm" disabled={!canSubmit}>
          {isSending ? (
            <LoaderCircleIcon
              data-icon="inline-start"
              className="animate-spin"
            />
          ) : (
            <SendIcon data-icon="inline-start" />
          )}
          Kirim
        </Button>
      </div>
    </form>
  )
}

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { getServerEnv } from '@/server/env.ts'

let s3ClientInstance: S3Client | null = null

function getS3Client(): S3Client {
  if (s3ClientInstance) return s3ClientInstance

  const env = getServerEnv()
  const accountId = env.R2_ACCOUNT_ID || 'dummy-account-id'
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com`

  s3ClientInstance = new S3Client({
    region: 'auto',
    endpoint,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID || 'dummy-access-key',
      secretAccessKey: env.R2_SECRET_ACCESS_KEY || 'dummy-secret-key',
    },
  })

  return s3ClientInstance
}

export interface GenerateUploadUrlParams {
  key: string
  mimeType: string
  expiresInSeconds?: number
}

export interface UploadUrlResult {
  uploadUrl: string
  objectKey: string
  publicUrl?: string
}

/**
 * Generates an S3/R2 Presigned PUT URL so browser can upload directly to bucket (Rule 7).
 */
export async function generateR2PresignedPutUrl(
  params: GenerateUploadUrlParams
): Promise<UploadUrlResult> {
  const env = getServerEnv()
  const client = getS3Client()
  const bucketName = env.R2_BUCKET_NAME || 'designer-assets'

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: params.key,
    ContentType: params.mimeType,
  })

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: params.expiresInSeconds ?? 900, // 15 mins default
  })

  const publicUrl = env.R2_PUBLIC_URL
    ? `${env.R2_PUBLIC_URL.replace(/\/$/, '')}/${params.key}`
    : undefined

  return {
    uploadUrl,
    objectKey: params.key,
    publicUrl,
  }
}

/**
 * Generates an S3/R2 Presigned GET URL to securely download private final deliverables.
 */
export async function generateR2PresignedGetUrl(
  key: string,
  expiresInSeconds = 3600
): Promise<string> {
  const env = getServerEnv()
  const client = getS3Client()
  const bucketName = env.R2_BUCKET_NAME || 'designer-assets'

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: key,
  })

  return getSignedUrl(client, command, { expiresIn: expiresInSeconds })
}

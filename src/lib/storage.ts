import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * 시험지(답안지) 사진 저장소 어댑터 — Cloudflare R2 비공개 버킷(S3 호환).
 *
 * - R2 환경변수(R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY / R2_BUCKET_NAME)가
 *   모두 있으면 신규 업로드는 R2 비공개 버킷에 `r2:teachers/{teacherId}/...` 경로로 저장한다.
 * - DB(submission_pages.storage_path)에는 `r2:` 접두 경로가 그대로 들어가고,
 *   읽기(임시 서명 URL·서버 다운로드)·삭제 때 이 모듈이 R2를 호출한다.
 * - R2 환경변수가 없거나 `r2:` 접두가 아닌 기존 경로는 기존 Supabase Private Storage
 *   (`exam-sheets`)를 그대로 사용한다(하위 호환 100%).
 *
 * 이 파일은 서버 전용(route handler / server component)에서만 import 한다.
 */

export const R2_STORAGE_PATH_PREFIX = 'r2:';
export const R2_SIGNED_URL_TTL_SECONDS = 600; // 10분 임시 서명 URL
export const R2_DEFAULT_BUCKET_NAME = 'stealth-ta-sheets';

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

function readR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  const bucket = process.env.R2_BUCKET_NAME?.trim() || R2_DEFAULT_BUCKET_NAME;
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

/** R2 환경변수가 모두 설정되어 있는지 */
export function isR2Configured(): boolean {
  return readR2Config() !== null;
}

/** storage_path 가 R2 경로(`r2:` 접두)인지 */
export function isR2StoragePath(storagePath: string | null | undefined): boolean {
  return typeof storagePath === 'string' && storagePath.startsWith(R2_STORAGE_PATH_PREFIX);
}

/** `r2:` 접두를 뗀 실제 R2 객체 키 */
export function r2ObjectKey(storagePath: string): string {
  return isR2StoragePath(storagePath)
    ? storagePath.slice(R2_STORAGE_PATH_PREFIX.length)
    : storagePath;
}

/** 신규 답안지 사진의 R2 storage_path 생성 (예: r2:teachers/{teacherId}/{submissionId}/page-1-abc123.jpg) */
export function buildR2SheetStoragePath(
  teacherId: string,
  submissionId: string,
  pageNumber: number,
  pageSuffix: string
): string {
  return `${R2_STORAGE_PATH_PREFIX}teachers/${teacherId}/${submissionId}/page-${pageNumber}-${pageSuffix}.jpg`;
}

/** 해당 R2 경로가 이 강사의 폴더 아래인지(교차 접근 방지) */
export function isTeacherR2Path(storagePath: string, teacherId: string): boolean {
  const key = r2ObjectKey(storagePath);
  return key.startsWith(`teachers/${teacherId}/`) && !key.includes('..');
}

let cachedClient: { fingerprint: string; client: S3Client } | null = null;

function getR2Client(config: R2Config): S3Client {
  const fingerprint = `${config.accountId}:${config.accessKeyId}:${config.bucket}`;
  if (cachedClient && cachedClient.fingerprint === fingerprint) {
    return cachedClient.client;
  }
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    forcePathStyle: true,
  });
  cachedClient = { fingerprint, client };
  return client;
}

/** R2 비공개 버킷에 객체 업로드 */
export async function uploadR2Object(
  storagePath: string,
  body: Buffer,
  contentType = 'image/jpeg'
): Promise<void> {
  const config = readR2Config();
  if (!config) throw new Error('R2 is not configured');
  const client = getR2Client(config);
  await client.send(
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: r2ObjectKey(storagePath),
      Body: body,
      ContentType: contentType,
    })
  );
}

/** R2 비공개 객체의 임시 서명 GET URL 발급(기본 10분) */
export async function getSignedR2Url(
  storagePath: string,
  expiresInSeconds: number = R2_SIGNED_URL_TTL_SECONDS
): Promise<string | null> {
  const config = readR2Config();
  if (!config) return null;
  const client = getR2Client(config);
  try {
    const url = await getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: config.bucket,
        Key: r2ObjectKey(storagePath),
      }),
      { expiresIn: expiresInSeconds }
    );
    return url || null;
  } catch {
    return null;
  }
}

/** R2 비공개 객체를 서버에서 읽어 Buffer로 반환 (AI 분석용) */
export async function downloadR2Object(storagePath: string): Promise<Buffer | null> {
  const config = readR2Config();
  if (!config) return null;
  const client = getR2Client(config);
  try {
    const res = await client.send(
      new GetObjectCommand({
        Bucket: config.bucket,
        Key: r2ObjectKey(storagePath),
      })
    );
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    const buf = Buffer.from(bytes);
    return buf.length > 0 ? buf : null;
  } catch {
    return null;
  }
}

/** R2 비공개 객체 삭제 */
export async function deleteR2Object(storagePath: string): Promise<boolean> {
  const config = readR2Config();
  if (!config) return false;
  const client = getR2Client(config);
  try {
    await client.send(
      new DeleteObjectCommand({
        Bucket: config.bucket,
        Key: r2ObjectKey(storagePath),
      })
    );
    return true;
  } catch {
    return false;
  }
}

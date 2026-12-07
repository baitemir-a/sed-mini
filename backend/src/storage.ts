import { Readable } from "node:stream";
import {
  CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client, S3ServiceException,
} from "@aws-sdk/client-s3";
import { pool } from "./db.ts";
import { HttpError } from "./http.ts";

const bucket = process.env.MINIO_BUCKET ?? "sed-mini-pdfs";
const endpoint = process.env.MINIO_ENDPOINT ?? "http://127.0.0.1:9000";
const client = new S3Client({
  endpoint,
  region: "us-east-1",
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.MINIO_ROOT_USER ?? "sedmini",
    secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? "sedmini-local-storage",
  },
});

async function ensureBucket() {
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(5000) });
  } catch (error) {
    if (!(error instanceof S3ServiceException) || error.$metadata.httpStatusCode !== 404) throw error;
    try {
      await client.send(new CreateBucketCommand({ Bucket: bucket }), { abortSignal: AbortSignal.timeout(5000) });
    } catch (createError) {
      if (!(createError instanceof Error) || createError.name !== "BucketAlreadyOwnedByYou") throw createError;
    }
  }
}

let ready: Promise<void> | undefined;

export async function storePDF(key: string, body: Buffer) {
  try {
    ready ??= ensureBucket().catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    await ready;
    await client.send(new PutObjectCommand({
      Bucket: bucket, Key: key, Body: body, ContentType: "application/pdf",
    }), { abortSignal: AbortSignal.timeout(30000) });
  } catch (error) {
    console.error("MinIO upload failed:", error);
    ready = undefined;
    throw new HttpError(503, "PDF storage unavailable");
  }
}

export async function readPDF(key: string, signal: AbortSignal) {
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: signal });
    if (!(object.Body instanceof Readable)) throw new Error("Empty MinIO response");
    return object.Body;
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchKey") throw new HttpError(404, "File not found");
    if (!signal.aborted) console.error("MinIO download failed:", error);
    throw new HttpError(503, "PDF storage unavailable");
  }
}

export function startPDFCleanup() {
  let stopped = false;
  let timer: NodeJS.Timeout;
  async function run() {
    try {
      const connection = await pool.connect();
      try {
        await connection.query("BEGIN");
        const { rows } = await connection.query<{ object_key: string }>(
          `SELECT object_key FROM pdf_object_cleanup WHERE retry_at <= now()
           ORDER BY retry_at LIMIT 10 FOR UPDATE SKIP LOCKED`,
        );
        for (const { object_key } of rows) {
          try {
            await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: object_key }), {
              abortSignal: AbortSignal.timeout(5000),
            });
          } catch (error) {
            if (!(error instanceof Error) || error.name !== "NoSuchBucket") {
              console.error("MinIO cleanup failed:", error);
              await connection.query(
                "UPDATE pdf_object_cleanup SET retry_at = now() + interval '1 minute' WHERE object_key = $1",
                [object_key],
              );
              continue;
            }
          }
          await connection.query("DELETE FROM pdf_object_cleanup WHERE object_key = $1", [object_key]);
        }
        await connection.query("COMMIT");
      } catch (error) {
        await connection.query("ROLLBACK");
        throw error;
      } finally {
        connection.release();
      }
    } catch (error) {
      console.error("PDF cleanup failed:", error);
    } finally {
      if (!stopped) timer = setTimeout(() => void run(), 5000).unref();
    }
  }
  timer = setTimeout(() => void run(), 0).unref();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

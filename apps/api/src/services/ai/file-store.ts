import crypto from "node:crypto";
import IORedis from "ioredis";
import sharp from "sharp";
import {
    BadRequestError,
    ForbiddenError,
    NotFoundError,
} from "#app/middleware/express-errors";

export const FILE_TTL_SECONDS = 2 * 60 * 60; // 2 hours
const FILE_KEY_PREFIX = "ai:file:";

export type StoredImageFile = {
    fileRef: string;
    userId: string;
    filename: string;
    mimeType: string;
    width: number;
    height: number;
    sizeBytes: number;
    base64: string;
    createdAt: string;
};

let redisClient: IORedis | null = null;

function getRedisClient(): IORedis {
    if (!redisClient) {
        const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
        redisClient = new IORedis(redisUrl, {
            maxRetriesPerRequest: 2,
        });
    }
    return redisClient;
}

export function buildFileRedisKey(fileRef: string): string {
    return `${FILE_KEY_PREFIX}${fileRef}`;
}

export async function storeImageFileInRedis(params: {
    userId: string;
    filename: string;
    mimeType: string;
    buffer: Buffer;
    ttlSeconds?: number;
}): Promise<{
    fileRef: string;
    width: number;
    height: number;
    expiresInSeconds: number;
}> {
    const metadata = await sharp(params.buffer).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;

    if (width <= 0 || height <= 0) {
        throw new BadRequestError("Could not determine template image dimensions");
    }

    const fileRef = `file_${crypto.randomBytes(6).toString("hex")}`;
    const ttlSeconds = params.ttlSeconds ?? FILE_TTL_SECONDS;
    const stored: StoredImageFile = {
        fileRef,
        userId: params.userId,
        filename: params.filename,
        mimeType: params.mimeType,
        width,
        height,
        sizeBytes: params.buffer.length,
        base64: params.buffer.toString("base64"),
        createdAt: new Date().toISOString(),
    };

    const redis = getRedisClient();
    await redis.set(
        buildFileRedisKey(fileRef),
        JSON.stringify(stored),
        "EX",
        ttlSeconds,
    );

    return {
        fileRef,
        width,
        height,
        expiresInSeconds: ttlSeconds,
    };
}

export async function getImageFileForUser(
    fileRef: string,
    userId: string,
): Promise<StoredImageFile & { buffer: Buffer }> {
    const redis = getRedisClient();
    const raw = await redis.get(buildFileRedisKey(fileRef));
    if (!raw) {
        throw new NotFoundError(
            `File reference '${fileRef}' was not found or has expired. Please upload the image again.`,
        );
    }

    const parsed = JSON.parse(raw) as StoredImageFile;
    if (parsed.userId !== userId) {
        throw new ForbiddenError("You do not have access to this file reference");
    }

    return {
        ...parsed,
        buffer: Buffer.from(parsed.base64, "base64"),
    };
}

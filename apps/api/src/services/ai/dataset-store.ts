import crypto from "node:crypto";
import IORedis from "ioredis";
import type { Entry } from "@certjs/db/types";
import { ForbiddenError, NotFoundError } from "#app/middleware/express-errors";

export const DATASET_TTL_SECONDS = 2 * 60 * 60; // 2 hours (> 15m approval TTL)
const DATASET_KEY_PREFIX = "ai:dataset:";

export type StoredDataset = {
    datasetRef: string;
    userId: string;
    filename: string;
    columns: string[];
    rowCount: number;
    rows: Entry[];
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

export function buildDatasetRedisKey(datasetRef: string): string {
    return `${DATASET_KEY_PREFIX}${datasetRef}`;
}

export async function storeDatasetInRedis(params: {
    userId: string;
    filename: string;
    columns: string[];
    rows: Entry[];
    ttlSeconds?: number;
}): Promise<{ datasetRef: string; expiresInSeconds: number; stored: StoredDataset }> {
    const datasetRef = `ds_${crypto.randomBytes(6).toString("hex")}`;
    const ttlSeconds = params.ttlSeconds ?? DATASET_TTL_SECONDS;
    const stored: StoredDataset = {
        datasetRef,
        userId: params.userId,
        filename: params.filename,
        columns: params.columns,
        rowCount: params.rows.length,
        rows: params.rows,
        createdAt: new Date().toISOString(),
    };

    const redis = getRedisClient();
    await redis.set(
        buildDatasetRedisKey(datasetRef),
        JSON.stringify(stored),
        "EX",
        ttlSeconds,
    );

    return { datasetRef, expiresInSeconds: ttlSeconds, stored };
}

export async function getDatasetForUser(
    datasetRef: string,
    userId: string,
): Promise<StoredDataset> {
    const redis = getRedisClient();
    const raw = await redis.get(buildDatasetRedisKey(datasetRef));
    if (!raw) {
        throw new NotFoundError(
            `Dataset reference '${datasetRef}' was not found or has expired. Please upload the file again.`,
        );
    }

    const parsed = JSON.parse(raw) as StoredDataset;
    if (parsed.userId !== userId) {
        throw new ForbiddenError("You do not have access to this dataset reference");
    }

    return parsed;
}

import { Worker } from "bullmq";
import IORedis from "ioredis";
import { db } from "@certjs/db"
import { documents, jobs } from "@certjs/db/schema"
import { and, eq } from "drizzle-orm";
import { createZip } from "../utils/create-zip";
import fetchFileBuffer from "../store/fetch-file-buffer";
import { uploadZip } from "../store/upload-zip";
import { enqueueWebhookQueue } from "../queues/webhook-queue";
import { enqueueEmailQueue } from "../queues/email-queue";
import pLimit from "p-limit";
import { Profiler } from "../utils/profiler";
import { getBatchBuffers, clearBatchBuffers } from "../utils/job-buffer-cache";
import { createZipFilenameResolver } from "../utils/file-naming";
import type { JobSemantics } from "@certjs/db/types";
import type { Semantics } from "../types";
import { EmailInput, WebhookInput } from "../types";

const connection = new IORedis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: null,
});

const limit = pLimit(5);

export const zipWorker = new Worker("zip", async (job) => {

    const { batchJobId } = job.data

    const [batchJob] = await db.select().from(jobs).where(eq(jobs.id, batchJobId));

    if (batchJob?.status === "completed" && batchJob.zipKey) {
        return;
    }

    const [claimedJob] = await db
        .update(jobs)
        .set({ status: "zipping" })
        .where(
            and(
                eq(jobs.id, batchJobId),
                eq(jobs.status, "processing"),
            ),
        )
        .returning({ id: jobs.id });

    if (!claimedJob) {
        // Another worker claimed the batch, or its status changed.
        return;
    }

    await db.update(jobs).set({ status: "zipping" }).where(eq(jobs.id, batchJobId));

    const zipperProfiler = new Profiler({
        worker: "ZipWorker",
        operation: "Total Zipper",
        batchJobId,
    });

    try{
        // 1. Read all completed documents for the batch job
        const dbProfiler = new Profiler({
            worker: "ZipWorker",
            operation: "Fetch Documents",
            batchJobId
        });
        const completedDocs = await db.select().from(documents).where(
            and(
                eq(documents.jobId, batchJobId),
                eq(documents.status, "completed")
            )
        )
        dbProfiler.end();

        // 2. Downloads/streams rendered files from S3.
        // const urls = completed_docs.map(doc => doc.s3_url);

        // const valid_urls = urls.filter(
        //     (url): url is string => url !== null
        // )

        // if(valid_urls.length !== urls.length) {
        //     throw new Error("All documents are not uploaded to s3");
        // }

        const downloadProfiler = new Profiler({
            worker: "ZipWorker",
            operation: "Download Certificates",
            batchJobId
        });

        const batchSemantics = batchJob?.semantics as JobSemantics | null;
        const resolveZipFilename = createZipFilenameResolver(batchSemantics?.identification);
        const sortedDocs = [...completedDocs].sort((a, b) => {
            const timeDiff = a.createdAt.getTime() - b.createdAt.getTime();
            return timeDiff !== 0 ? timeDiff : a.id.localeCompare(b.id);
        });

        const docFiles = await Promise.all(
            sortedDocs.map((doc) => {
                const entryName = resolveZipFilename(doc.recipientData, doc.id);

                return limit(async () => {
                    if (!doc.storageKey)
                        throw new Error("Doc not finished");

                    const cached = getBatchBuffers(batchJobId)?.get(doc.id);

                    if (cached) {
                        console.log(`CACHE HIT: document ${doc.id} fetched from cache`);
                        return {
                            name: entryName,
                            buffer: cached
                        };
                    } else {
                        console.log(`CACHE MISS: document ${doc.id} cached`);
                    
                        const buffer = await fetchFileBuffer(doc.storageKey);

                        return {
                            name: entryName,
                            buffer
                        };
                    }
                });
            })
        );
        
        downloadProfiler.end();

        // 3. Creates Zip
        const zipProfiler = new Profiler({
            worker: "ZipWorker",
            operation: "Create ZIP",
            batchJobId
        });
        const zipBuffer = await createZip(docFiles)
        zipProfiler.end();

        // 4. Uplaods Zip
        const uploadProfiler = new Profiler({
            worker: "ZipWorker",
            operation: "Upload ZIP",
            batchJobId
        });
        const zipKey = await uploadZip(zipBuffer, batchJobId);
        uploadProfiler.end();


        const updateProfiler = new Profiler({
            worker: "ZipWorker",
            operation: "Update Batch",
            batchJobId
        });
        await db.update(jobs).set({
            zipKey,
            status: "completed",
            completedAt: new Date()
        }).where(eq(jobs.id, batchJobId))
        updateProfiler.end();

        const semantics = batchJob.semantics as Semantics | null;

        if (semantics?.deliveries) {
            for(const delivery of semantics.deliveries) {
                if(delivery.scope === "batch" && delivery.channel === "email") {
                    for(const mail of delivery.destination) {
                        const input: EmailInput = {
                            sender: delivery.content?.sender ?? null,
                            reciver: mail,
                            subject: delivery.content?.subject ?? null,
                            body: delivery.content?.body ?? null,
                            attachmentKey: zipKey,
                            replacements: delivery.content?.data ?? null
                        }
                        
                        await enqueueEmailQueue(input, batchJobId);
                    }
                }
                else if(delivery.scope === "batch" && delivery.channel === "webhook") {
                    for(const webhook of delivery.destination) {
                        const input: WebhookInput = {
                            webhook,
                            attachmentKey: zipKey
                        }
                        await enqueueWebhookQueue(input, batchJobId);
                    }
                }
            }
        }

    } catch(error) {
        console.error(`Zipper job ${job.id} failed`, error);

        const maxAttempts = job.opts.attempts ?? 1;

        if (job.attemptsMade + 1 >= maxAttempts) {
            await db.update(jobs).set({
                lastError: String(error),
                status: "failed"
            }).where(eq(jobs.id, batchJobId));
        }

        throw error;
    } finally {
        clearBatchBuffers(batchJobId);
        zipperProfiler.end();
    }
}, { connection });
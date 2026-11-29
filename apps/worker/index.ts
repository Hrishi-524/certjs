/**
 * Certificate Worker
 *
 * Responsible for processing individual certificate documents.
 *
 * Flow:
 *  1. Atomically claim the document (pending/failed → processing)
 *  2. Load job, template, and placeholder definitions
 *  3. Fetch the template from storage or template cache
 *  4. Render the certificate using the persisted recipient data
 *  5. Upload the generated certificate to storage
 *  6. Mark the document as completed and increment the job's processed count
 *  7. Enqueue the completed document for the Delivery Worker
 *
 * Responsibilities:
 *  - Certificate generation
 *  - Document/job state updates
 *  - Template caching
 *  - Generation profiling
 *
 * Not responsible for:
 *  - Email or webhook delivery
 *  - ZIP/batch artifact creation
 *  - Batch finalization
 *
 * The database is the source of truth. Storage/cache is used for
 * certificate artifacts and performance optimization.
*/

import "dotenv/config";
import { Worker } from "bullmq";
import IORedis from "ioredis";
import { renderCertificate } from "@certjs/core/render-engine"
import { documents, jobs, templates, placeholders } from "@certjs/db/schema"
import type { JobSemantics } from "@certjs/db/types";
import fetchFileBuffer from "./store/fetch-file-buffer";
import { db } from "@certjs/db"
import { or, and, eq } from "drizzle-orm";
import { uploadGeneratedCertificate } from "./store/upload-rendered-document";
import { sql } from "drizzle-orm";
import { Profiler } from "./utils/profiler";
import { getTemplate, removeTemplate, setTemplate } from "./utils/template-cache";
import { cacheRenderedCertificate } from "./utils/job-buffer-cache";
import { enqueueDeliveryQueue } from "./queues/delivery-queue";
import { enqueueZipQueue } from "./queues/zip-queue";
import { zipWorker } from "./zipper/index";
import { webhookWorker } from "./webhook-worker";
import { DeliveryWorker } from "./delivery/index";
import { mailWorker } from "./mailer/index";

export { zipWorker, webhookWorker, DeliveryWorker, mailWorker };

/** Determine whether a batch job requires ZIP creation (dashboard persistence or batch-scoped delivery). */
export function shouldCreateZip(semantics: JobSemantics | null | undefined): boolean {
    if (!semantics) return true;
    return Boolean(semantics.dashboardPersistence) || Boolean(semantics.deliveries?.some((d) => d.scope === "batch"));
}

async function finalizeBatchIfComplete(
    batchJobId: string,
    counts: { processedCount: number; failedCount: number; totalCount: number } | undefined,
    needsZip: boolean
): Promise<void> {
    if (!counts || counts.processedCount + counts.failedCount !== counts.totalCount) {
        return;
    }

    if (needsZip) {
        await enqueueZipQueue(batchJobId);
    } else {
        await db.update(jobs).set({
            status: "completed",
            completedAt: new Date()
        }).where(eq(jobs.id, batchJobId));
    }
}

const connection = new IORedis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: null,
});

export const worker = new Worker( "certificates", async (job) => {
    const { documentId } = job.data;

    // 1. Ideompotency
    const claimed = await db.update(documents).set({ status: "processing" }).where(
        and(
            eq(documents.id, documentId),
            or(
                eq(documents.status, "pending"),
                eq(documents.status, "failed")
            )
        )
    ).returning()

    const [document] = claimed;
    
    if(!document) {
        throw new Error("Document not found");
    }
    
    // 2. Database Extractions
    const [batchJob] = await db.select().from(jobs).where(eq(jobs.id, document.jobId));
    
    if(!batchJob) {
        throw new Error("Job not found")
    }
    
    if(batchJob.status === "pending") {
        await db.update(jobs).set({ status: "processing" }).where(
            and(
                eq(jobs.id, batchJob.id),
                eq(jobs.status, "pending")
            )
        );
    }
    
    if(batchJob.status === "completed") {
        throw new Error("Job already completed");
    }

    const workerProfiler = new Profiler({
        worker: "CertificateWorker",
        operation: "Total Worker",
        batchJobId: batchJob.id,
        documentId: documentId,
    });
    
    const [template] = await db.select().from(templates).where(eq(templates.id, batchJob.templateId));
    
    if(!template) {
        throw new Error("Template not found")
    }
    
    const placeholderDefinations = await db.select().from(placeholders).where(eq(placeholders.templateId, template.id));

    const formattedPlaceholders = placeholderDefinations.map(p => ({
        ...p,
        x: Number(p.x),
        y: Number(p.y),
        width: Number(p.width),
        minFontSize:  p.minFontSize ? Number(p.minFontSize) : null,
    }));

    const semantics = batchJob.semantics as JobSemantics | null;
    const needsZip = shouldCreateZip(semantics);

    try {
        // 3. Get the Template Buffer from storage/cache
        if(template.storageKey === null) {
            throw new Error("Template has no associated buffer key");
        }

        const templateProfiler = new Profiler({
            worker: "CertificateWorker",
            operation: "Template Fetch",
            batchJobId: batchJob.id,
            documentId: documentId
        });

        let templatePromise = getTemplate(template.id);

        if (!templatePromise) {
            templatePromise = fetchFileBuffer(template.storageKey)
                .catch(err => {
                    removeTemplate(template.id);
                    throw err;
                });
            setTemplate(template.id, templatePromise);
            console.log(`CACHE MISS: template ${template.id} cached`);
        } else {
            console.log(`CACHE HIT: template ${template.id} fetched from cache`);
        }

        const templateBuffer = await templatePromise;

        templateProfiler.end();

        // 4. Generate certificate
        const recipientRecord = document.recipientData;

        const input = {
            templateBuffer,
            placeholders: formattedPlaceholders,
            data: recipientRecord
        };
        
        const renderProfiler = new Profiler({
            worker: "CertificateWorker",
            operation: "Render",
            batchJobId: batchJob.id,
            documentId: documentId
        });

        const renderedBuffer = await renderCertificate(input);

        renderProfiler.end();

        if (needsZip) {
            cacheRenderedCertificate(
                batchJob.id,
                documentId,
                renderedBuffer
            );
        }
        
        const uploadProfiler = new Profiler({
            worker: "CertificateWorker",
            operation: "Upload Certificate",
            batchJobId: batchJob.id,
            documentId: documentId
        });

        const key = await uploadGeneratedCertificate(
            renderedBuffer,
            documentId
        );

        uploadProfiler.end();
        
        // 5. Update Database
        await db.update(documents).set({ 
            storageKey: key, 
            status: "completed" 
        }).where(eq(documents.id, documentId));

        const [updatedJob] = await db.update(jobs).set({
            processedCount: sql`${jobs.processedCount} + 1`
        }).where(eq(jobs.id, batchJob.id)).returning({
            id: jobs.id,
            processedCount: jobs.processedCount,
            failedCount: jobs.failedCount,
            totalCount: jobs.totalCount
        });

        // 6. Check if batch is complete -> trigger ZipWorker or mark completed directly
        await finalizeBatchIfComplete(batchJob.id, updatedJob, needsZip);

        // 7. Enqueue for streaming recipient-scoped delivery immediately
        if (semantics?.deliveries?.some((d) => d.scope === "recipient")) {
            await enqueueDeliveryQueue(documentId, batchJob.id);
        }

    } catch (error) {

        // Required for bullmq retry
        console.error("Worker error:", error);

        const maxAttempts = job.opts.attempts ?? 1;

        if (job.attemptsMade + 1 >= maxAttempts) {
            await db.update(documents)
                .set({
                    status: "failed",
                    error: String(error)
                })
                .where(eq(documents.id, documentId));

            const [failedJob] = await db.update(jobs)
                .set({
                    lastError: String(error),
                    failedCount: sql`${jobs.failedCount} + 1`
                })
                .where(eq(jobs.id, batchJob.id))
                .returning({
                    id: jobs.id,
                    processedCount: jobs.processedCount,
                    failedCount: jobs.failedCount,
                    totalCount: jobs.totalCount
                });

            await finalizeBatchIfComplete(batchJob.id, failedJob, needsZip);
        }

        throw error; 
    } finally {
        workerProfiler.end();
    }
}, { connection, concurrency: 5 });

export async function closeAllWorkers() {
    await Promise.allSettled([
        worker.close(),
        zipWorker.close(),
        DeliveryWorker.close(),
        mailWorker.close(),
        webhookWorker.close(),
        connection.quit(),
    ]);
}

if (process.env.NODE_ENV !== "test") {
    const handleShutdown = async (signal: string) => {
        console.log(`\nReceived ${signal}, shutting down all workers gracefully...`);
        await closeAllWorkers();
        process.exit(0);
    };

    process.on("SIGINT", () => handleShutdown("SIGINT"));
    process.on("SIGTERM", () => handleShutdown("SIGTERM"));
}
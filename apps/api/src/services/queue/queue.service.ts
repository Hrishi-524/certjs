import { certificateQueue } from "@certjs/queue";
import type { Document } from "#app/types/document-types";
import { db } from "@certjs/db";
import { eq } from "drizzle-orm";
import { jobs } from "@certjs/db/schema";

export async function enqueueDocument(documents: Document[], jobId: string, retryAttempt?: number) {
    try {
        await Promise.all(documents.map(doc =>
                certificateQueue.add(
                    "generate_document",
                    {
                        documentId: doc.id
                    },
                    {
                        jobId: retryAttempt ? `document-${doc.id}-retry-${retryAttempt}` : `document-${doc.id}`,
                        attempts: 3,
                        backoff: {
                            type: "exponential",
                            delay: 2000
                        },
                        removeOnComplete: 1000,
                        removeOnFail: 1000
                    }
                )
            )
        )
    } catch (error) {
        await db.update(jobs).set({
            status: "failed",
            lastError: error instanceof Error ? error.message : "Queue enqueue failed"
        }).where(eq(jobs.id, jobId));

        throw error;
    }
}

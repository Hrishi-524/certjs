import { Worker } from "bullmq";
import IORedis from "ioredis";
import { db } from "@certjs/db"
import { documents, jobs } from "@certjs/db/schema"
import { eq } from "drizzle-orm";
import { enqueueWebhookQueue } from "../queues/webhook-queue";
import { enqueueEmailQueue } from "../queues/email-queue";
import { enqueueZipQueue } from "../queues/zip-queue";
import { EmailInput, Entry, WebhookInput } from "../types";
import { JobSemantics } from "../../../packages/db/dist/types";

const connection = new IORedis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: null,
});

export const DeliveryWorker = new Worker("delivery", async (job) => {
    const { documentId, jobId } = job.data;

    const [batchJob] = await db.select().from(jobs).where(eq(jobs.id, jobId));
    const [document] = await db.select().from(documents).where(eq(documents.id, documentId))

    if (!batchJob) {
        throw new Error(`Batch job not found: ${jobId}`);
    }

    if (!document) {
        throw new Error(`Document not found: ${documentId}`);
    }

    const recipientData = document.recipientData;

    if(document.storageKey === null) {
        throw new Error("Document has no storage key");
    }

    const semantics = batchJob?.semantics as JobSemantics; // because db feild is unknown type

    for(const delivery of semantics!.deliveries) {
        if(delivery.scope === "batch") {
            if(batchJob.processedCount + batchJob.failedCount === batchJob.totalCount) {
                enqueueZipQueue(jobId);
            }
        }

        else if(delivery.channel === "email") {
            for(const mailFeild of delivery.destination) {
                // sender, reciver, subject, body, attachment
                const mail = recipientData[mailFeild] as string

                const text = delivery.content?.body;
                
                let replacements: Entry[] = [];

                if(text) {
                    const regex = /\{\{(.*?)\}\}/g;

                    const replacementFeilds = [...text.matchAll(regex)].map(match => match[1].trim())
                    const entry: Entry = {}
                    for(const feild of replacementFeilds) {
                        entry[feild] = recipientData[feild];
                    }

                    replacements.push(entry);
                }


                const input: EmailInput = {
                    sender: delivery.content?.sender ?? null,
                    reciver: mail,
                    subject: delivery.content?.subject ?? null,
                    body: delivery.content?.body ?? null,
                    attachmentKey: document.storageKey,
                    replacements: replacements
                }

                enqueueEmailQueue(input, documentId)
            }
        }

        else if(delivery.channel === "webhook") {
            for(const webhookFeild of delivery.destination) {
                const input: WebhookInput = {
                    webhook : recipientData[webhookFeild] as string,
                    attachmentKey: document.storageKey
                }

                // attachment, webhook
                enqueueWebhookQueue(input, documentId)
            }
        }
    }
}, { connection });
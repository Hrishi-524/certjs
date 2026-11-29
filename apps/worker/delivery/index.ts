import { Worker } from "bullmq";
import IORedis from "ioredis";
import { db } from "@certjs/db"
import { documents, jobs } from "@certjs/db/schema"
import { eq } from "drizzle-orm";
import { enqueueWebhookQueue } from "../queues/webhook-queue";
import { enqueueEmailQueue } from "../queues/email-queue";
import { EmailInput, Entry, WebhookInput } from "../types";
import type { JobSemantics } from "@certjs/db/types";
import { buildCertificateFilename } from "../utils/file-naming";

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

    const semantics = batchJob?.semantics as JobSemantics | null; // because db feild is unknown type

    if (!semantics || !semantics.deliveries || semantics.deliveries.length === 0) {
        return;
    }

    for(const delivery of semantics.deliveries) {
        if(delivery.scope !== "recipient") {
            continue;
        }

        if(delivery.channel === "email") {
            for(const mailFeild of delivery.destination) {
                // sender, reciver, subject, body, attachment
                const mail = recipientData[mailFeild] as string;
                if (!mail) continue;

                const subjectText = delivery.content?.subject ?? "";
                const bodyText = delivery.content?.body ?? "";
                
                const regex = /\{\{(.*?)\}\}/g;
                const replacementFields = new Set<string>();

                for (const text of [subjectText, bodyText]) {
                    if (text) {
                        for (const match of text.matchAll(regex)) {
                            replacementFields.add(match[1].trim());
                        }
                    }
                }

                const entry: Entry = {};
                for (const field of replacementFields) {
                    if (field in recipientData) {
                        entry[field] = recipientData[field];
                    }
                }
                const replacements: Entry[] = [entry];

                const input: EmailInput = {
                    sender: delivery.content?.sender ?? null,
                    reciver: mail,
                    subject: delivery.content?.subject ?? null,
                    body: delivery.content?.body ?? null,
                    attachmentKey: document.storageKey,
                    attachmentFilename: buildCertificateFilename(
                        recipientData,
                        semantics.identification,
                        document.id,
                    ),
                    replacements: replacements
                };

                await enqueueEmailQueue(input, documentId);
            }
        }

        else if(delivery.channel === "webhook") {
            for(const webhookFeild of delivery.destination) {
                const webhookUrl = recipientData[webhookFeild] as string;
                if (!webhookUrl) continue;

                const input: WebhookInput = {
                    webhook: webhookUrl,
                    attachmentKey: document.storageKey
                };

                // attachment, webhook
                await enqueueWebhookQueue(input, documentId);
            }
        }
    }
}, { connection });
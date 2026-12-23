import { Worker } from "bullmq";
import IORedis from "ioredis";
import crypto from "node:crypto";
import { storage } from "@certjs/storage";
import type { WebhookInput } from "./types";

const connection = new IORedis(process.env.REDIS_URL!, {
    maxRetriesPerRequest: null,
});

export const dispatchedWebhooks: Array<{
    url: string;
    payload: any;
    signature: string;
    timestamp: string;
}> = [];

export const webhookWorker = new Worker("webhook", async (job) => {
    const input = job.data.input as WebhookInput;

    if (!input || !input.webhook) {
        throw new Error("Invalid webhook job payload: missing webhook URL");
    }

    let downloadUrl: string | null = null;
    try {
        downloadUrl = await storage.getSignedUrl(input.attachmentKey);
    } catch (err) {
        console.warn(`Could not generate signed URL for attachment ${input.attachmentKey}:`, err);
    }

    const payload = {
        event: input.attachmentKey.includes("/zips/") ? "batch.completed" : "certificate.generated",
        storageKey: input.attachmentKey,
        downloadUrl,
        timestamp: new Date().toISOString()
    };

    const secret = process.env.WEBHOOK_SECRET || "certjs-webhook-default-secret";
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signaturePayload = `${timestamp}.${body}`;
    const signature = crypto.createHmac("sha256", secret).update(signaturePayload).digest("hex");

    dispatchedWebhooks.push({
        url: input.webhook, //https://webhook.site/f117678e-e832-47fd-b8d8-275785e514a5
        payload,
        signature,
        timestamp
    });

    const response = await fetch(input.webhook, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Certjs-Signature": signature,
            "X-Certjs-Timestamp": timestamp
        },
        body
    });

    if (!response.ok) {
        throw new Error(`Failed to send webhook to ${input.webhook}: ${response.status} ${response.statusText}`);
    }

    console.log(`Webhook successfully delivered to ${input.webhook} (HTTP ${response.status})`);
    return { status: response.status };
}, { connection, concurrency: 5 });

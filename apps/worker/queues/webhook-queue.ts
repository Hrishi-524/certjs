import { webhookQueue } from "@certjs/queue";
import type { WebhookInput } from "../types"

export async function enqueueWebhookQueue(input: WebhookInput, id: string) {
    await webhookQueue.add(
        "webhook",
        {
            input
        },
        {
            jobId: `webhook-${id}`,
            attempts: 3,
            backoff: {
                type: "exponential",
                delay: 2000
            },
            removeOnComplete: 1000,
            removeOnFail: 1000
        
        }
    )
}
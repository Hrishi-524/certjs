import { emailQueue } from "@certjs/queue";
import type { EmailInput } from "../types";

export async function enqueueEmailQueue(input: EmailInput, id: string) {
    await emailQueue.add(
        "email",
        {
            input
        },
        {
            jobId: `email-${id}`,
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
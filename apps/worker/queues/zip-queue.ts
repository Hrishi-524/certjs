import { zipQueue } from "@certjs/queue";

export async function enqueueZipQueue(batchJobId: string) {
    await zipQueue.add(
        "zip",
        {
            batchJobId
        },
        {
            jobId: `zip-${batchJobId}`,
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
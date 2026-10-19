const batchBufferCache = new Map<
    string,
    Map<string, Buffer>
>();

export function cacheRenderedCertificate(
    batchJobId: string,
    documentId: string,
    file: Buffer
) {
    let batch = batchBufferCache.get(batchJobId);

    if (!batch) {
        batch = new Map();
        batchBufferCache.set(batchJobId, batch);
    }

    batch.set(documentId, file);
}

export function getBatchBuffers(batchJobId: string) {
    return batchBufferCache.get(batchJobId);
}

export function getCachedCertificateBuffer(
    batchJobId: string,
    documentId: string,
): Buffer | undefined {
    const batchBuffers = getBatchBuffers(batchJobId);

    return batchBuffers?.get(documentId);
}
export function clearBatchBuffers(batchJobId: string) {
    batchBufferCache.delete(batchJobId);
}
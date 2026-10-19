import { storage } from "@certjs/storage";

export const uploadZip = async (
    fileBuffer: Buffer,
    batchJobId: string
) => {
    const key = `certjs/zips/${batchJobId}.zip`;

    await storage.put({
        key,
        body: fileBuffer,
        contentType: "application/zip",
    });

    return key
};
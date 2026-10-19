import { storage } from "@certjs/storage";

export const uploadGeneratedCertificate = async (
    fileBuffer: Buffer,
    document_id: string
) => {
    const key = `certjs/documents/${document_id}.png`;

    await storage.put({
        key,
        body: fileBuffer,
        contentType: "image/png",
    });

    return key;
};
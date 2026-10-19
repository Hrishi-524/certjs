import { storage } from "@certjs/storage";

export const getGeneratedCertificate = async (
    document_id: string
) => {
    const key = `certjs/documents/${document_id}.png`;

    return await storage.get(key);
};
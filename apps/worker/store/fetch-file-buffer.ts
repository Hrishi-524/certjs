import { storage } from "@certjs/storage";
import { Profiler, type WorkerName } from "../utils/profiler";

export default async function fetchFileBuffer(
    key: string
): Promise<Buffer> {
    try {
        return await storage.get(key);
    } catch (err) {
        console.error("Error fetching object:", err);
        throw err;
    }
}
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { certjsFetch, formatToolError, formatToolSuccess } from "../api-client.js";

export function registerDocumentTools(server: McpServer): void {
    server.registerTool(
        "get_document",
        {
            title: "Get Document",
            description:
                "Fetch a single generated certificate document by documentId, including status, recipientData, error details, verifyToken, and presignedUrl if completed.",
            inputSchema: z.object({
                documentId: z.string().uuid().describe("Document UUID"),
            }),
        },
        async ({ documentId }, ctx) => {
            try {
                const document = await certjsFetch(
                    `/dashboard/documents/${documentId}`,
                    {
                        authInfo: ctx.http?.authInfo,
                    },
                );
                return formatToolSuccess(document);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );

    server.registerTool(
        "download_document",
        {
            title: "Download Document",
            description:
                "Get a short-lived presigned download URL for a completed certificate document.",
            inputSchema: z.object({
                documentId: z.string().uuid().describe("Document UUID"),
            }),
        },
        async ({ documentId }, ctx) => {
            try {
                const result = await certjsFetch(
                    `/dashboard/documents/${documentId}/download`,
                    {
                        authInfo: ctx.http?.authInfo,
                    },
                );
                return formatToolSuccess(result);
            } catch (error) {
                return formatToolError(error);
            }
        },
    );
}

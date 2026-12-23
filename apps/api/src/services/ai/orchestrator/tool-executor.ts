import { eq } from "drizzle-orm";
import { db } from "@certjs/db";
import { aiToolCalls } from "@certjs/db/schema";
import type { CertJsMcpClient } from "../mcp-client/mcp-client.js";

export async function executeStoredToolCall(params: {
    toolCallId: string;
    toolName: string;
    arguments: Record<string, unknown>;
    mcpClient: CertJsMcpClient;
}) {
    await db
        .update(aiToolCalls)
        .set({ status: "running" })
        .where(eq(aiToolCalls.id, params.toolCallId));

    try {
        const execResult = await params.mcpClient.callTool(
            params.toolName,
            params.arguments,
        );

        const completedAt = new Date();

        if (execResult.isError) {
            const errorObj =
                typeof execResult.data === "object" && execResult.data !== null
                    ? (execResult.data as Record<string, unknown>)
                    : { message: execResult.rawText || "MCP tool returned an error" };

            const [updated] = await db
                .update(aiToolCalls)
                .set({
                    status: "failed",
                    error: errorObj,
                    completedAt,
                })
                .where(eq(aiToolCalls.id, params.toolCallId))
                .returning();

            return { toolCall: updated, isError: true, output: errorObj };
        }

        const [updated] = await db
            .update(aiToolCalls)
            .set({
                status: "succeeded",
                result: execResult.data,
                completedAt,
            })
            .where(eq(aiToolCalls.id, params.toolCallId))
            .returning();

        return { toolCall: updated, isError: false, output: execResult.data };
    } catch (error) {
        const errorObj = {
            message: error instanceof Error ? error.message : String(error),
        };

        const [updated] = await db
            .update(aiToolCalls)
            .set({
                status: "failed",
                error: errorObj,
                completedAt: new Date(),
            })
            .where(eq(aiToolCalls.id, params.toolCallId))
            .returning();

        return { toolCall: updated, isError: true, output: errorObj };
    }
}

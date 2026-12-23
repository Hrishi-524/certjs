import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { getAuthUserId } from "./auth.js";
import { registerTemplateTools } from "./tools/templates.js";
import { registerJobTools } from "./tools/jobs.js";
import { registerDocumentTools } from "./tools/documents.js";
import { registerDocsTools } from "./tools/docs.js";

export function createMcpServer(): McpServer {
    const server = new McpServer({
        name: "certjs-mcp",
        version: "1.0.0",
    });

    server.registerTool(
        "ping",
        {
            title: "Ping",
            description: "Health-check tool that verifies the CertJS MCP server is running.",
            inputSchema: z.object({
                message: z
                    .string()
                    .optional()
                    .describe("Optional message to echo back."),
            }),
        },
        async ({ message }) => {
            const reply = message ? `pong: ${message}` : "pong from @certjs/mcp";

            return {
                content: [
                    {
                        type: "text",
                        text: reply,
                    },
                ],
            };
        },
    );

    server.registerTool(
        "whoami",
        {
            title: "Who Am I",
            description: "Returns the authenticated CertJS user ID from the MCP transport context.",
        },
        async (ctx) => {
            const userId = getAuthUserId(ctx.http?.authInfo);

            return {
                content: [
                    {
                        type: "text",
                        text: JSON.stringify({
                            authenticated: Boolean(userId),
                            userId,
                        }),
                    },
                ],
            };
        },
    );

    registerTemplateTools(server);
    registerJobTools(server);
    registerDocumentTools(server);
    registerDocsTools(server);

    return server;
}

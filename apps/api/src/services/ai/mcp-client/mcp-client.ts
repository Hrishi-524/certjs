import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export type McpToolDefinition = {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
};

export type McpToolExecutionResult = {
    isError: boolean;
    data: unknown;
    rawText: string;
};

export class CertJsMcpClient {
    private readonly client: Client;
    private readonly transport: StreamableHTTPClientTransport;
    private connected = false;

    constructor(userJwt: string) {
        const mcpUrl = new URL(process.env.MCP_URL ?? "http://localhost:3001/mcp");

        this.client = new Client({
            name: "certjs-api-orchestrator",
            version: "1.0.0",
        });

        this.transport = new StreamableHTTPClientTransport(mcpUrl, {
            requestInit: {
                headers: {
                    Authorization: `Bearer ${userJwt}`,
                },
            },
        });
    }

    async connect(): Promise<void> {
        if (this.connected) return;
        await this.client.connect(this.transport);
        this.connected = true;
    }

    async listTools(): Promise<McpToolDefinition[]> {
        await this.connect();
        const result = await this.client.listTools();
        return result.tools.map((tool) => ({
            name: tool.name,
            description: tool.description ?? "",
            inputSchema: (tool.inputSchema as Record<string, unknown>) ?? {
                type: "object",
                properties: {},
            },
        }));
    }

    async callTool(
        name: string,
        args: Record<string, unknown>,
    ): Promise<McpToolExecutionResult> {
        await this.connect();
        const result = await this.client.callTool({
            name,
            arguments: args,
        });

        const content = Array.isArray(result.content) ? result.content : [];
        const textParts = content
            .filter(
                (item): item is { type: "text"; text: string } =>
                    typeof item === "object" &&
                    item !== null &&
                    "type" in item &&
                    item.type === "text" &&
                    "text" in item &&
                    typeof item.text === "string",
            )
            .map((item) => item.text);

        const rawText = textParts.join("\n");
        let parsed: unknown = rawText;
        if (rawText.length > 0) {
            try {
                parsed = JSON.parse(rawText);
            } catch {
                parsed = rawText;
            }
        }

        return {
            isError: Boolean(result.isError),
            data: parsed,
            rawText,
        };
    }

    async close(): Promise<void> {
        if (!this.connected) return;
        this.connected = false;
        await this.client.close();
    }
}

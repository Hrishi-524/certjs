import "dotenv/config";
import http, { type IncomingMessage } from "node:http";
import { type AuthInfo, createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { authenticateMcpRequest, McpAuthError } from "./auth.js";
import { createMcpServer } from "./server.js";

const PORT = Number(process.env.MCP_PORT ?? process.env.PORT ?? 3001);
const MCP_PATH = "/mcp";

type AuthenticatedIncomingMessage = IncomingMessage & { auth?: AuthInfo };

const mcpHandler = createMcpHandler(() => createMcpServer(), {
    onerror: (error) => {
        console.error("[mcp] handler error:", error);
    },
});

const nodeMcpHandler = toNodeHandler(mcpHandler, {
    onerror: (error) => {
        console.error("[mcp] node adapter error:", error);
    },
});

const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`).pathname;

    if (pathname === "/health" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", service: "@certjs/mcp" }));
        return;
    }

    if (pathname === MCP_PATH) {
        try {
            const authInfo = authenticateMcpRequest(req);
            (req as AuthenticatedIncomingMessage).auth = authInfo;
        } catch (error) {
            if (error instanceof McpAuthError) {
                res.writeHead(error.statusCode, {
                    "Content-Type": "application/json",
                    ...(error.statusCode === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
                });
                res.end(JSON.stringify({ error: error.message, code: error.code }));
                return;
            }
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Internal authentication error" }));
            return;
        }

        await nodeMcpHandler(req, res);
        return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
});

server.listen(PORT, () => {
    console.log(`@certjs/mcp Streamable HTTP server listening on http://localhost:${PORT}${MCP_PATH}`);
});

async function shutdown(signal: string) {
    console.log(`Received ${signal}, shutting down @certjs/mcp...`);
    await mcpHandler.close();
    server.close(() => {
        process.exit(0);
    });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

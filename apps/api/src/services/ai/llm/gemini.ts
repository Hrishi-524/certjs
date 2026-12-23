import crypto from "node:crypto";
import { GoogleGenAI, type Content, type Part } from "@google/genai";
import type {
    LlmConversationMessage,
    LlmProvider,
    LlmStreamEvent,
    LlmToolDefinition,
} from "./provider.interface.js";

const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

function toGeminiContents(messages: LlmConversationMessage[]): Content[] {
    const contents: Content[] = [];

    for (const msg of messages) {
        if (msg.role === "user") {
            contents.push({
                role: "user",
                parts: [{ text: msg.content }],
            });
            continue;
        }

        if (msg.role === "assistant") {
            const parts: Part[] = [];
            if (msg.content) {
                parts.push({ text: msg.content });
            }
            if (msg.toolCalls && msg.toolCalls.length > 0) {
                for (const tc of msg.toolCalls) {
                    parts.push({
                        functionCall: {
                            id: tc.id,
                            name: tc.name,
                            args: tc.arguments,
                        },
                        ...(tc.thoughtSignature
                            ? { thoughtSignature: tc.thoughtSignature }
                            : {}),
                    });
                }
            }
            if (parts.length > 0) {
                contents.push({ role: "model", parts });
            }
            continue;
        }

        if (msg.role === "tool") {
            const parts: Part[] = msg.toolResults.map((tr) => ({
                functionResponse: {
                    id: tr.callId,
                    name: tr.name,
                    // Gemini expects the function response value to be wrapped
                    // in `output` (or `error`). The MCP result is kept as the
                    // value of that field; do not pass the MCP envelope as the
                    // function response itself.
                    response: tr.isError
                        ? { error: tr.result }
                        : { output: tr.result },
                },
            }));
            contents.push({ role: "user", parts });
        }
    }

    return contents;
}

export class GeminiProvider implements LlmProvider {
    public readonly name = "gemini";
    public readonly defaultModel = DEFAULT_GEMINI_MODEL;
    private readonly ai: GoogleGenAI;

    constructor(apiKey = process.env.GEMINI_API_KEY) {
        if (!apiKey) {
            throw new Error("GEMINI_API_KEY is not configured");
        }
        this.ai = new GoogleGenAI({ apiKey });
    }

    async *streamTurn(params: {
        model: string;
        systemInstruction: string;
        messages: LlmConversationMessage[];
        tools: LlmToolDefinition[];
    }): AsyncGenerator<LlmStreamEvent> {
        const functionDeclarations = params.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            parametersJsonSchema: tool.inputSchema,
        }));

        const stream = await this.ai.models.generateContentStream({
            model: params.model || this.defaultModel,
            contents: toGeminiContents(params.messages),
            config: {
                systemInstruction: params.systemInstruction,
                ...(functionDeclarations.length > 0
                    ? { tools: [{ functionDeclarations }] }
                    : {}),
            },
        });

        for await (const chunk of stream) {
            if (chunk.text) {
                yield { type: "text_delta", text: chunk.text };
            }
            const functionCallParts = (chunk.candidates ?? [])
                .flatMap((candidate) => candidate.content?.parts ?? [])
                .filter((part) => part.functionCall?.name);

            if (functionCallParts.length > 0) {
                for (const part of functionCallParts) {
                    const fc = part.functionCall;
                    if (!fc?.name) continue;
                    yield {
                        type: "tool_call",
                        toolCall: {
                            id: fc.id ?? crypto.randomUUID(),
                            name: fc.name,
                            arguments: (fc.args as Record<string, unknown>) ?? {},
                            ...(part.thoughtSignature
                                ? { thoughtSignature: part.thoughtSignature }
                                : {}),
                        },
                    };
                }
            }
        }

        yield { type: "done" };
    }
}

export function getLlmProvider(providerName = "gemini"): LlmProvider {
    switch (providerName) {
        case "gemini":
            return new GeminiProvider();
        default:
            throw new Error(`Unsupported LLM provider: ${providerName}`);
    }
}

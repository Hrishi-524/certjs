export type LlmToolDefinition = {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
};

export type LlmToolCall = {
    id: string;
    name: string;
    arguments: Record<string, unknown>;
    /** Provider-specific signature that must be echoed with the tool result. */
    thoughtSignature?: string;
};

export type LlmToolResult = {
    callId: string;
    name: string;
    result: unknown;
    isError?: boolean;
};

export type LlmConversationMessage =
    | {
          role: "user" | "assistant";
          content: string;
          toolCalls?: LlmToolCall[];
      }
    | {
          role: "tool";
          toolResults: LlmToolResult[];
      };

export type LlmStreamEvent =
    | { type: "text_delta"; text: string }
    | { type: "tool_call"; toolCall: LlmToolCall }
    | { type: "done" };

export interface LlmProvider {
    readonly name: string;
    readonly defaultModel: string;
    streamTurn(params: {
        model: string;
        systemInstruction: string;
        messages: LlmConversationMessage[];
        tools: LlmToolDefinition[];
    }): AsyncGenerator<LlmStreamEvent>;
}

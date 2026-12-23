import clientApi from "@/lib/api/client";
import { getAccessToken } from "@/lib/auth/token-storage";
import type {
    AiConversation,
    AiDatasetAttachment,
    AiRun,
    CreateConversationResponse,
    GetConversationResponse,
    RunStreamEventPayload,
} from "@/types/ai.types";

export async function uploadAiDataset(
    file: File,
    prompt?: string,
): Promise<AiDatasetAttachment & { expiresInSeconds: number }> {
    const formData = new FormData();
    formData.append("file", file);
    if (prompt) {
        formData.append("prompt", prompt);
    }
    const { data } = await clientApi.post<
        AiDatasetAttachment & { expiresInSeconds: number }
    >("/dashboard/ai/uploads", formData, {
        headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
}

export async function createAiConversation(
    prompt: string,
    attachments?: AiDatasetAttachment[],
): Promise<CreateConversationResponse> {
    const { data } = await clientApi.post<CreateConversationResponse>(
        "/dashboard/ai/conversations",
        {
            prompt,
            ...(attachments && attachments.length > 0 ? { attachments } : {}),
        },
    );
    return data;
}

export async function listAiConversations(): Promise<AiConversation[]> {
    const { data } = await clientApi.get<{ conversations: AiConversation[] }>(
        "/dashboard/ai/conversations",
    );
    return data.conversations;
}

export async function getAiConversation(
    conversationId: string,
): Promise<GetConversationResponse> {
    const { data } = await clientApi.get<GetConversationResponse>(
        `/dashboard/ai/conversations/${conversationId}`,
    );
    return data;
}

export async function renameAiConversation(
    conversationId: string,
    title: string,
): Promise<AiConversation> {
    const { data } = await clientApi.patch<{ conversation: AiConversation }>(
        `/dashboard/ai/conversations/${conversationId}`,
        { title },
    );
    return data.conversation;
}

export async function startAiRun(
    conversationId: string,
    prompt?: string,
    attachments?: AiDatasetAttachment[],
): Promise<AiRun> {
    const { data } = await clientApi.post<{ run: AiRun }>(
        `/dashboard/ai/conversations/${conversationId}/run`,
        {
            ...(prompt ? { prompt } : {}),
            ...(attachments && attachments.length > 0 ? { attachments } : {}),
        },
    );
    return data.run;
}

export async function confirmAiAction(
    conversationId: string,
    pendingActionId: string,
    decision: "approved" | "rejected",
): Promise<{ status: string; runId: string; pendingActionId: string }> {
    const { data } = await clientApi.post<{
        status: string;
        runId: string;
        pendingActionId: string;
    }>(`/dashboard/ai/conversations/${conversationId}/confirm`, {
        pendingActionId,
        decision,
    });
    return data;
}

export type SseSubscriptionCallbacks = {
    afterSeq?: number;
    signal?: AbortSignal;
    onSnapshot?: (snapshot: unknown) => void;
    onEvent: (event: RunStreamEventPayload) => void;
    onError?: (error: Error) => void;
    onClose?: () => void;
};

export async function subscribeToAiRunEvents(
    runId: string,
    callbacks: SseSubscriptionCallbacks,
): Promise<void> {
    const baseUrl = (process.env.NEXT_PUBLIC_API_BASE ?? "").replace(/\/+$/, "");
    const query =
        callbacks.afterSeq && callbacks.afterSeq > 0
            ? `?afterSeq=${callbacks.afterSeq}`
            : "";
    const url = `${baseUrl}/dashboard/ai/runs/${runId}/events${query}`;

    try {
        let token = getAccessToken();
        let response = await fetch(url, {
            method: "GET",
            credentials: "include",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            signal: callbacks.signal,
        });

        if (response.status === 401) {
            await clientApi.get("/dashboard/auth/me");
            token = getAccessToken();
            response = await fetch(url, {
                method: "GET",
                credentials: "include",
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                signal: callbacks.signal,
            });
        }

        if (!response.ok || !response.body) {
            throw new Error(`Failed to subscribe to run events (${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";

            for (const frame of frames) {
                const lines = frame.split("\n");
                let eventName = "message";
                const dataLines: string[] = [];

                for (const line of lines) {
                    if (line.startsWith(":") || line.trim().length === 0) continue;
                    if (line.startsWith("event:")) {
                        eventName = line.slice(6).trim();
                    } else if (line.startsWith("data:")) {
                        dataLines.push(line.slice(5).trim());
                    }
                }

                if (dataLines.length === 0) continue;
                const rawJson = dataLines.join("\n");
                try {
                    const parsed = JSON.parse(rawJson);
                    if (eventName === "snapshot") {
                        callbacks.onSnapshot?.(parsed);
                    } else {
                        callbacks.onEvent(parsed as RunStreamEventPayload);
                    }
                } catch {
                    // Ignore malformed frame
                }
            }
        }

        callbacks.onClose?.();
    } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
            return;
        }
        callbacks.onError?.(
            error instanceof Error ? error : new Error(String(error)),
        );
    }
}

import type { AuthInfo } from "@modelcontextprotocol/server";

export class ApiClientError extends Error {
    public readonly status: number;
    public readonly details: unknown;

    constructor(message: string, status: number, details?: unknown) {
        super(message);
        this.name = "ApiClientError";
        this.status = status;
        this.details = details;
    }
}

function getApiBaseUrl(): string {
    const raw = process.env.CERTJS_API_URL ?? "http://localhost:3000/api";
    return raw.replace(/\/+$/, ""); 
}

export function resolveBearerToken(authInfo?: AuthInfo): string {
    const token = authInfo?.token ?? process.env.CERTJS_ACCESS_TOKEN;
    if (!token) {
        throw new ApiClientError(
            "Missing authentication token for CertJS API request",
            401,
        );
    }
    return token;
}

export async function certjsFetch<T = unknown>(
    path: string,
    options: {
        method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
        body?: unknown;
        authInfo?: AuthInfo;
    } = {},
): Promise<T> {
    const token = resolveBearerToken(options.authInfo);
    const url = `${getApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;

    const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
    };

    if (options.body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url, {
        method: options.method ?? "GET",
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
        try {
            parsed = JSON.parse(text);
        } catch {
            parsed = text;
        }
    }

    if (!response.ok) {
        const message =
            typeof parsed === "object" &&
            parsed !== null &&
            "message" in parsed &&
            typeof (parsed as { message?: unknown }).message === "string"
                ? (parsed as { message: string }).message
                : typeof parsed === "object" &&
                    parsed !== null &&
                    "error" in parsed &&
                    typeof (parsed as { error?: unknown }).error === "string"
                  ? (parsed as { error: string }).error
                  : `CertJS API returned HTTP ${response.status}`;

        throw new ApiClientError(message, response.status, parsed);
    }

    return parsed as T;
}

export function formatToolSuccess(data: unknown) {
    return {
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(data, null, 2),
            },
        ],
    };
}

export function formatToolError(error: unknown) {
    const payload =
        error instanceof ApiClientError
            ? {
                  error: error.message,
                  status: error.status,
                  ...(error.details !== undefined ? { details: error.details } : {}),
              }
            : {
                  error: error instanceof Error ? error.message : String(error),
              };

    return {
        isError: true,
        content: [
            {
                type: "text" as const,
                text: JSON.stringify(payload, null, 2),
            },
        ],
    };
}

import type { IncomingMessage } from "node:http";
import type { AuthInfo } from "@modelcontextprotocol/server";
import jwt from "jsonwebtoken";

export interface AccessTokenPayload {
    sub: string;
    iat: number;
    exp: number;
}

export enum AuthErrorCode {
    ACCESS_TOKEN_EXPIRED = "ACCESS_TOKEN_EXPIRED",
    ACCESS_TOKEN_MISSING = "ACCESS_TOKEN_MISSING",
    INVALID_ACCESS_TOKEN = "INVALID_ACCESS_TOKEN",
    INVALID_AUTH_HEADER = "INVALID_AUTH_HEADER",
    JWT_SECRET_MISSING = "JWT_SECRET_MISSING",
}

export class McpAuthError extends Error {
    public readonly statusCode: number;
    public readonly code: AuthErrorCode;

    constructor(message: string, code: AuthErrorCode, statusCode = 401) {
        super(message);
        this.name = "McpAuthError";
        this.code = code;
        this.statusCode = statusCode;
    }
}

export function verifyMcpJwt(token: string): AuthInfo {
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret) {
        throw new McpAuthError(
            "JWT_SECRET is not configured on MCP server",
            AuthErrorCode.JWT_SECRET_MISSING,
            500,
        );
    }

    try {
        const payload = jwt.verify(token, jwtSecret) as AccessTokenPayload;
        if (!payload || typeof payload.sub !== "string" || !payload.sub) {
            throw new McpAuthError(
                "Invalid access token payload",
                AuthErrorCode.INVALID_ACCESS_TOKEN,
            );
        }

        return {
            token,
            clientId: payload.sub,
            scopes: [],
            expiresAt: payload.exp,
            extra: {
                userId: payload.sub,
            },
        };
    } catch (error) {
        if (error instanceof McpAuthError) {
            throw error;
        }
        if (error instanceof Error && error.name === "TokenExpiredError") {
            throw new McpAuthError("Access token expired", AuthErrorCode.ACCESS_TOKEN_EXPIRED);
        }
        if (error instanceof Error && error.name === "JsonWebTokenError") {
            throw new McpAuthError("Invalid access token", AuthErrorCode.INVALID_ACCESS_TOKEN);
        }
        throw error;
    }
}

export function authenticateMcpRequest(req: IncomingMessage): AuthInfo {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        throw new McpAuthError(
            "Missing authorization header",
            AuthErrorCode.ACCESS_TOKEN_MISSING,
        );
    }

    const parts = authHeader.split(" ");
    const scheme = parts[0];
    const token = parts[1];

    if (parts.length !== 2 || scheme !== "Bearer" || !token) {
        throw new McpAuthError(
            "Invalid authorization header",
            AuthErrorCode.INVALID_AUTH_HEADER,
        );
    }

    return verifyMcpJwt(token);
}

export function getAuthUserId(authInfo?: AuthInfo): string | null {
    const userId = authInfo?.extra?.userId;
    if (typeof userId === "string" && userId.length > 0) {
        return userId;
    }
    return authInfo?.clientId ?? null;
}

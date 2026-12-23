import path from "node:path";
import { GoogleGenAI } from "@google/genai";

export type AnalyzedPlaceholder = {
    name: string;
    key: string;
    x: number;
    y: number;
    width: number;
    height: number;
    strategy: "shrink" | "ellipsis" | "wrap";
    align: "left" | "center" | "right";
    fontSize: number;
    fontColor: string;
    fontFamily: string;
    minFontSize?: number;
};

export type TemplateAnalysisResult = {
    suggestedName: string;
    width: number;
    height: number;
    placeholders: AnalyzedPlaceholder[];
};

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.round(Math.min(max, Math.max(min, value)));
}

function sanitizeKey(raw: unknown, index: number): string {
    if (typeof raw !== "string") return `field_${index + 1}`;
    const cleaned = raw
        .trim()
        .replace(/[^a-zA-Z0-9_]/g, "_")
        .replace(/^_+|_+$/g, "");
    return cleaned.length > 0 ? cleaned : `field_${index + 1}`;
}

export function normalizeAnalyzedPlaceholders(
    rawPlaceholders: unknown,
    imgWidth: number,
    imgHeight: number,
): AnalyzedPlaceholder[] {
    if (!Array.isArray(rawPlaceholders)) return [];

    const seenKeys = new Set<string>();
    const normalized: AnalyzedPlaceholder[] = [];

    for (let i = 0; i < rawPlaceholders.length; i++) {
        const item = rawPlaceholders[i];
        if (typeof item !== "object" || item === null) continue;
        const record = item as Record<string, unknown>;

        let key = sanitizeKey(record.key ?? record.name, i);
        if (seenKeys.has(key)) {
            key = `${key}_${i + 1}`;
        }
        seenKeys.add(key);

        const name =
            typeof record.name === "string" && record.name.trim().length > 0
                ? record.name.trim()
                : key;

        const x = clampNumber(record.x, 0, Math.max(0, imgWidth - 10), Math.round(imgWidth * 0.2));
        const y = clampNumber(record.y, 0, Math.max(0, imgHeight - 10), Math.round(imgHeight * 0.4));
        const maxW = Math.max(10, imgWidth - x);
        const maxH = Math.max(10, imgHeight - y);
        const width = clampNumber(record.width, 20, maxW, Math.min(maxW, Math.round(imgWidth * 0.5)));
        const height = clampNumber(record.height, 16, maxH, Math.min(maxH, 48));

        const strategy =
            record.strategy === "shrink" ||
            record.strategy === "ellipsis" ||
            record.strategy === "wrap"
                ? record.strategy
                : "shrink";

        const align =
            record.align === "left" ||
            record.align === "center" ||
            record.align === "right"
                ? record.align
                : "center";

        const fontSize = clampNumber(record.fontSize, 8, 200, 28);
        const minFontSize =
            typeof record.minFontSize === "number" && Number.isFinite(record.minFontSize)
                ? clampNumber(record.minFontSize, 6, fontSize, Math.min(fontSize, 12))
                : undefined;

        const fontColor =
            typeof record.fontColor === "string" &&
            /^#[0-9a-fA-F]{3,8}$/.test(record.fontColor.trim())
                ? record.fontColor.trim()
                : "#111827";

        const fontFamily =
            typeof record.fontFamily === "string" && record.fontFamily.trim().length > 0
                ? record.fontFamily.trim()
                : "Inter";

        normalized.push({
            name,
            key,
            x,
            y,
            width,
            height,
            strategy,
            align,
            fontSize,
            fontColor,
            fontFamily,
            ...(minFontSize !== undefined ? { minFontSize } : {}),
        });
    }

    return normalized;
}

export async function analyzeTemplateImageWithVision(params: {
    buffer: Buffer;
    mimeType: string;
    width: number;
    height: number;
    filename: string;
}): Promise<TemplateAnalysisResult> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error("GEMINI_API_KEY is not configured");
    }

    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_VISION_MODEL ?? process.env.GEMINI_MODEL ?? "gemini-2.5-flash";

    const fallbackName = path
        .basename(params.filename, path.extname(params.filename))
        .replace(/[_-]+/g, " ")
        .trim() || "Certificate Template";

    const prompt = `Analyze this certificate template image (${params.width}x${params.height} pixels).
Identify the dynamic text placeholder regions where recipient-specific values belong (for example: recipient name, course/event title, completion date, certificate ID, or signatory/organization if blank).
Return ONLY valid JSON matching this exact structure (no markdown fences):
{
  "suggestedName": "string",
  "placeholders": [
    {
      "name": "Recipient Name",
      "key": "name",
      "x": 120,
      "y": 210,
      "width": 560,
      "height": 60,
      "strategy": "shrink",
      "align": "center",
      "fontSize": 36,
      "fontColor": "#111827",
      "fontFamily": "Inter",
      "minFontSize": 16
    }
  ]
}
Rules:
- Coordinates (x, y, width, height) MUST be in pixels within 0..${params.width} (x+width <= ${params.width}) and 0..${params.height} (y+height <= ${params.height}).
- x, y represent the top-left corner of each text bounding box.
- Use camelCase keys like "name", "course", "date", "certificateId".`;

    const response = await ai.models.generateContent({
        model,
        contents: [
            {
                role: "user",
                parts: [
                    { text: prompt },
                    {
                        inlineData: {
                            data: params.buffer.toString("base64"),
                            mimeType: params.mimeType,
                        },
                    },
                ],
            },
        ],
    });

    const rawText = (response.text ?? "").trim();
    const cleanedJson = rawText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/, "")
        .trim();

    let parsed: Record<string, unknown> = {};
    try {
        parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
    } catch {
        parsed = {};
    }

    const suggestedName =
        typeof parsed.suggestedName === "string" && parsed.suggestedName.trim().length > 0
            ? parsed.suggestedName.trim()
            : fallbackName;

    const placeholders = normalizeAnalyzedPlaceholders(
        parsed.placeholders,
        params.width,
        params.height,
    );

    return {
        suggestedName,
        width: params.width,
        height: params.height,
        placeholders,
    };
}

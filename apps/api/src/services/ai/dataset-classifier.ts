import path from "node:path";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import type { Entry } from "@certjs/db/types";
import { BadRequestError } from "#app/middleware/express-errors";

export const MAX_REVIEW_ROWS = 25;

export type DatasetReviewState = "NO_REVIEW" | "PARTIAL_REVIEW" | "REVIEW";

export type DatasetClassificationSummary = {
    dataset_ref: string;
    access_mode: "reference_only" | "partial_review" | "full_review";
    review_state: DatasetReviewState;
    reason: string;
    row_count: number;
    columns: string[];
    sample_rows?: Entry[];
    rows?: Entry[];
};

const SENSITIVE_COLUMN_PATTERN =
    /(^|_|-)(email|e-mail|mail|phone|mobile|tel|address|ssn|dob|birth|passport|pan|aadhaar|token|secret)($|_|-)/i;

const DATASET_HINT_PATTERN =
    /(recipient|recipients|student|students|attendee|attendees|participant|participants|certificate|certificates|batch|dataset|users|members|employees)/i;

function normalizeRow(raw: Record<string, unknown>): Entry {
    const entry: Entry = {};
    for (const [key, value] of Object.entries(raw)) {
        const cleanKey = key.trim();
        if (!cleanKey) continue;
        if (typeof value === "number" && Number.isFinite(value)) {
            entry[cleanKey] = value;
        } else if (typeof value === "string") {
            entry[cleanKey] = value.trim();
        } else if (typeof value === "boolean") {
            entry[cleanKey] = String(value);
        } else if (value !== null && value !== undefined) {
            entry[cleanKey] = String(value);
        }
    }
    return entry;
}

function collectColumns(rows: Entry[]): string[] {
    const seen = new Set<string>();
    for (const row of rows) {
        for (const key of Object.keys(row)) {
            seen.add(key);
        }
    }
    return Array.from(seen);
}

export function parseTabularUpload(
    buffer: Buffer,
    originalname: string,
): { rows: Entry[]; columns: string[]; rowCount: number } {
    const ext = path.extname(originalname).toLowerCase();
    let rawRows: unknown[] = [];

    if (ext === ".json") {
        let parsed: unknown;
        try {
            parsed = JSON.parse(buffer.toString("utf8"));
        } catch {
            throw new BadRequestError("Uploaded JSON file is not valid JSON");
        }
        if (Array.isArray(parsed)) {
            rawRows = parsed;
        } else if (
            typeof parsed === "object" &&
            parsed !== null &&
            "recipients" in parsed &&
            Array.isArray((parsed as { recipients?: unknown }).recipients)
        ) {
            rawRows = (parsed as { recipients: unknown[] }).recipients;
        } else {
            throw new BadRequestError(
                "JSON file must be an array of recipient objects or { recipients: [...] }",
            );
        }
    } else if (ext === ".csv") {
        const result = Papa.parse<Record<string, unknown>>(
            buffer.toString("utf8"),
            {
                header: true,
                skipEmptyLines: true,
            },
        );
        if (result.errors.length > 0 && result.data.length === 0) {
            throw new BadRequestError(
                `Failed to parse CSV file: ${result.errors[0]?.message ?? "invalid CSV"}`,
            );
        }
        rawRows = result.data;
    } else if (ext === ".xlsx" || ext === ".xls") {
        const workbook = XLSX.read(buffer, { type: "buffer" });
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) {
            throw new BadRequestError("Spreadsheet does not contain any sheets");
        }
        const sheet = workbook.Sheets[firstSheetName];
        rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
            defval: "",
        });
    } else {
        throw new BadRequestError(
            "Unsupported dataset format. Upload .csv, .xlsx, .xls, or .json",
        );
    }

    const rows = rawRows
        .filter(
            (item): item is Record<string, unknown> =>
                typeof item === "object" && item !== null && !Array.isArray(item),
        )
        .map(normalizeRow)
        .filter((row) => Object.keys(row).length > 0);

    if (rows.length === 0) {
        throw new BadRequestError("Uploaded dataset contains no valid rows");
    }

    const columns = collectColumns(rows);
    if (columns.length === 0) {
        throw new BadRequestError("Uploaded dataset has no valid column headers");
    }

    return {
        rows,
        columns,
        rowCount: rows.length,
    };
}

function hasLowSchemaConfidence(columns: string[], rows: Entry[]): boolean {
    if (columns.some((col) => /^__EMPTY/i.test(col) || /^column_?\d+$/i.test(col))) {
        return true;
    }
    const sample = rows.slice(0, 10);
    const keyCounts = new Set(sample.map((r) => Object.keys(r).length));
    return keyCounts.size > 2;
}

function redactSampleRow(row: Entry): Entry {
    const redacted: Entry = {};
    for (const [key, value] of Object.entries(row)) {
        if (SENSITIVE_COLUMN_PATTERN.test(key) && typeof value === "string") {
            redacted[key] =
                value.length > 4 ? `${value.slice(0, 2)}***${value.slice(-2)}` : "***";
        } else {
            redacted[key] = value;
        }
    }
    return redacted;
}

export function classifyDatasetReview(params: {
    datasetRef: string;
    filename: string;
    columns: string[];
    rows: Entry[];
    prompt?: string;
}): DatasetClassificationSummary {
    const rowCount = params.rows.length;
    const hasSensitiveColumns = params.columns.some((col) =>
        SENSITIVE_COLUMN_PATTERN.test(col),
    );
    const promptIndicatesDataset = Boolean(
        params.prompt && DATASET_HINT_PATTERN.test(params.prompt),
    );
    const filenameMatchesDataset = DATASET_HINT_PATTERN.test(params.filename);

    if (
        rowCount > MAX_REVIEW_ROWS ||
        hasSensitiveColumns ||
        promptIndicatesDataset ||
        filenameMatchesDataset
    ) {
        return {
            dataset_ref: params.datasetRef,
            access_mode: "reference_only",
            review_state: "NO_REVIEW",
            reason:
                rowCount > MAX_REVIEW_ROWS
                    ? "row_count_exceeds_threshold"
                    : hasSensitiveColumns
                      ? "sensitive_columns_detected"
                      : "dataset_context_detected",
            row_count: rowCount,
            columns: params.columns,
        };
    }

    if (hasLowSchemaConfidence(params.columns, params.rows)) {
        return {
            dataset_ref: params.datasetRef,
            access_mode: "partial_review",
            review_state: "PARTIAL_REVIEW",
            reason: "low_schema_confidence",
            row_count: rowCount,
            columns: params.columns,
            sample_rows: params.rows.slice(0, 5).map(redactSampleRow),
        };
    }

    return {
        dataset_ref: params.datasetRef,
        access_mode: "full_review",
        review_state: "REVIEW",
        reason: "small_non_sensitive_payload",
        row_count: rowCount,
        columns: params.columns,
        rows: params.rows,
    };
}

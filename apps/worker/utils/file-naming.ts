import type { Entry, JobSemantics } from "@certjs/db/types";

type IdentificationConfig = JobSemantics["identification"];

const UNSAFE_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;

function sanitizeFilenamePart(value: string): string {
    return value
        .replace(UNSAFE_FILENAME_CHARS, "_")
        .replace(/^\.+|\.+$/g, "")
        .trim();
}

function applyCase(value: string, casing: IdentificationConfig["case"]): string {
    switch (casing) {
        case "lower":
            return value.toLowerCase();
        case "upper":
            return value.toUpperCase();
        case "preserve":
        default:
            return value;
    }
}

export function buildCertificateBaseName(
    recipientData: Entry | null | undefined,
    identification: IdentificationConfig | null | undefined,
    documentId: string,
): string {
    if (!identification || !identification.fields || identification.fields.length === 0) {
        return documentId;
    }

    const separator = identification.separator ?? " ";
    const parts: string[] = [];

    if (recipientData) {
        for (const field of identification.fields) {
            const raw = recipientData[field];
            if (raw === undefined || raw === null) continue;
            const str = String(raw).trim();
            if (str.length > 0) {
                parts.push(str);
            }
        }
    }

    if (parts.length === 0) {
        return documentId;
    }

    let baseName = parts.join(separator);
    baseName = applyCase(baseName, identification.case ?? "preserve");
    baseName = sanitizeFilenamePart(baseName);

    if (baseName.length === 0) {
        return documentId;
    }

    if (identification.docId) {
        const idSep = separator.length > 0 ? separator : "_";
        baseName = `${baseName}${idSep}${documentId}`;
    }

    return baseName;
}

export function buildCertificateFilename(
    recipientData: Entry | null | undefined,
    identification: IdentificationConfig | null | undefined,
    documentId: string,
): string {
    return `${buildCertificateBaseName(recipientData, identification, documentId)}.png`;
}

export function createZipFilenameResolver(
    identification: IdentificationConfig | null | undefined,
) {
    const usedLowercaseNames = new Set<string>();
    const collisionMode = identification?.collision ?? "suffix";
    const separator = identification?.separator ?? " ";
    const collisionSep = separator.length > 0 ? separator : "_";

    return function resolve(
        recipientData: Entry | null | undefined,
        documentId: string,
    ): string {
        const baseName = buildCertificateBaseName(recipientData, identification, documentId);
        const initialCandidate = `${baseName}.png`;

        if (!usedLowercaseNames.has(initialCandidate.toLowerCase())) {
            usedLowercaseNames.add(initialCandidate.toLowerCase());
            return initialCandidate;
        }

        let counter = 2;
        while (true) {
            const candidate =
                collisionMode === "prefix"
                    ? `${counter}${collisionSep}${baseName}.png`
                    : `${baseName}${collisionSep}${counter}.png`;

            if (!usedLowercaseNames.has(candidate.toLowerCase())) {
                usedLowercaseNames.add(candidate.toLowerCase());
                return candidate;
            }
            counter++;
        }
    };
}

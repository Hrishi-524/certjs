import multer from "multer";
import { BadRequestError } from "#app/middleware/express-errors";

const storage = multer.memoryStorage();

const allowedMimeTypes = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/jpg"
];

export const uploadTemplateMiddleware = multer({
    storage,
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB
    },
    fileFilter: (req, file, cb) => {
        if (!allowedMimeTypes.includes(file.mimetype)) {
            return cb( new BadRequestError("Only PNG, JPEG, JPG, and WebP images are allowed") );
        }

        cb(null, true);
    }
});

const allowedDatasetExtensions = new Set([".csv", ".xlsx", ".xls", ".json"]);
const allowedAiImageMimeTypes = new Set([
    "image/png",
    "image/jpeg",
    "image/jpg",
    "image/webp",
]);

export const uploadAiDatasetMiddleware = multer({
    storage,
    limits: {
        fileSize: 20 * 1024 * 1024, // 20MB
    },
    fileFilter: (req, file, cb) => {
        const lowerName = file.originalname.toLowerCase();
        const hasValidExt = Array.from(allowedDatasetExtensions).some((ext) =>
            lowerName.endsWith(ext),
        );
        const isAllowedImage = allowedAiImageMimeTypes.has(file.mimetype);
        if (!hasValidExt && !isAllowedImage) {
            return cb(
                new BadRequestError(
                    "Only .csv, .xlsx, .xls, .json datasets or PNG/JPEG/WebP template images are allowed",
                ),
            );
        }
        cb(null, true);
    },
});
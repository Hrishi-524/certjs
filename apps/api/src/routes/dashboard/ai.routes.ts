import { Router } from "express";
import wrapAsync from "#app/utils/wrapAsync";
import { requireAuth } from "#app/middleware/auth.middleware";
import { uploadAiDatasetMiddleware } from "#app/middleware/upload.middleware";
import { validateRequest } from "#app/middleware/validate-request";
import {
    AnalyzeTemplateSchema,
    ConfirmActionSchema,
    CreateAiTemplateSchema,
    CreateConversationSchema,
    RenameConversationSchema,
    StartRunSchema,
    ValidateDatasetSchema,
} from "#app/schema/ai.schema";
import {
    analyzeAiTemplate,
    confirmAction,
    createAiTemplate,
    createConversation,
    getConversation,
    listConversations,
    renameConversation,
    startRun,
    streamRunEvents,
    uploadAiDataset,
    validateAiDataset,
} from "#app/controllers/ai.controller";

const router = Router();

router.post(
    "/conversations",
    requireAuth,
    validateRequest(CreateConversationSchema),
    wrapAsync(createConversation),
);
router.get("/conversations", requireAuth, wrapAsync(listConversations));
router.get("/conversations/:id", requireAuth, wrapAsync(getConversation));
router.patch(
    "/conversations/:id",
    requireAuth,
    validateRequest(RenameConversationSchema),
    wrapAsync(renameConversation),
);
router.post(
    "/conversations/:id/run",
    requireAuth,
    validateRequest(StartRunSchema),
    wrapAsync(startRun),
);
router.get("/runs/:runId/events", requireAuth, wrapAsync(streamRunEvents));
router.post(
    "/conversations/:id/confirm",
    requireAuth,
    validateRequest(ConfirmActionSchema),
    wrapAsync(confirmAction),
);
router.post(
    "/uploads",
    requireAuth,
    uploadAiDatasetMiddleware.single("file"),
    wrapAsync(uploadAiDataset),
);
router.post(
    "/validate-dataset",
    requireAuth,
    validateRequest(ValidateDatasetSchema),
    wrapAsync(validateAiDataset),
);
router.post(
    "/analyze-template",
    requireAuth,
    validateRequest(AnalyzeTemplateSchema),
    wrapAsync(analyzeAiTemplate),
);
router.post(
    "/create-template",
    requireAuth,
    validateRequest(CreateAiTemplateSchema),
    wrapAsync(createAiTemplate),
);

export default router;

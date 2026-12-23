import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { certjsFetch, formatToolError, formatToolSuccess } from "../api-client.js";
import { validate } from "../utils/validate.service.js";
import { CreateJobParams, Entry, Semantics, ValidationIssueEntry, DeliveryContent, Delivery } from "../types/jobs-types";
import { Placeholder } from "../types/placeholder.types";

// export function registerValidationTools(server: McpServer): void {
//     server.registerTool(
//         "validate_data",
//         {
//             title: "Validate Uploaded Data",
//             description: "validate uploaded dataset of recipients for missing values, duplicates and identifier collisions",
//             // inputSchema: 
//         },
//         async ({recipients, placeholders, semantics}, ctx) => {
//             // TODO: Extract data from reference
//             // TODO: add input schema

//             // const recipients: CreateJobParams["recipients"] (from reference tunneling)
//             // const semantics: CreateJobParams["semantics"] (llm)
//             // const placeholders: Placeholder[] (llm)

//             // const validationResult = validate(recipients, semantics, placeholders)
//             // return validationResult
            
//         }

//     )
// }
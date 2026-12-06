// Runtime validation for request bodies. Each schema is annotated with the
// contract interface from types/api.ts, so if the interface changes and the
// schema doesn't (or vice versa), the build fails.

import { z } from "zod";
import type {
    CreateNodeRequest,
    LoginRequest,
    SaveDrawingRequest,
    UpdateNodeRequest,
} from "../types/api.js";

export const loginSchema: z.ZodType<LoginRequest> = z.object({
    username: z.string({ error: "username is required" }).trim().toLowerCase().min(1, "username is required"),
    password: z.string({ error: "password is required" }).min(1, "password is required"),
});

export const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

const nodeName = z
    .string({ error: "name is required" })
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be at most 100 characters")
    .refine((n) => !/[\\/]/.test(n), "Name can't contain / or \\")
    .refine((n) => n !== "." && n !== "..", "Name can't be . or ..");

const parentId = z.string().regex(OBJECT_ID_RE, "parentId must be a valid id").nullable();

export const createNodeSchema: z.ZodType<CreateNodeRequest> = z.object({
    type: z.enum(["folder", "drawing"], { error: "type must be folder or drawing" }),
    name: nodeName,
    parentId: parentId.default(null),
});

export const updateNodeSchema: z.ZodType<UpdateNodeRequest> = z
    .object({
        name: nodeName.optional(),
        parentId: parentId.optional(),
    })
    .refine((b) => b.name !== undefined || b.parentId !== undefined, "Nothing to update");

export const saveDrawingSchema: z.ZodType<SaveDrawingRequest> = z.object({
    scene: z.object(
        {
            elements: z.array(z.unknown()),
            appState: z.record(z.string(), z.unknown()),
            files: z.record(z.string(), z.unknown()),
        },
        { error: "scene is required" },
    ),
});

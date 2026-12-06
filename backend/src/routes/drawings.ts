import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { Node } from "../models/Node.js";
import { Scene } from "../models/Scene.js";
import {
    ErrorCode,
    type DrawingScene,
    type GetDrawingResponse,
    type SaveDrawingRequest,
    type SaveDrawingResponse,
} from "../types/api.js";
import { AppError } from "../utils/AppError.js";
import { handler, ok, type TypedRequest } from "../utils/handler.js";
import { saveDrawingSchema } from "../validation/schemas.js";
import { findOwnNode, userIdOf } from "./nodes.js";

/** Mongo documents max out at 16 MB; leave headroom for the other fields. */
const MAX_SCENE_BYTES = 15 * 1024 * 1024;

export const drawingsRouter = Router();
drawingsRouter.use(requireAuth);

async function findOwnDrawing(req: TypedRequest<unknown>) {
    const node = await findOwnNode(req);
    if (node.type !== "drawing") throw AppError.notFound("Drawing not found");
    return node;
}

drawingsRouter.get(
    "/:id",
    handler<GetDrawingResponse>(async (req) => {
        const node = await findOwnDrawing(req);
        const scene = await Scene.findOne({ node: node._id }).lean();
        return ok(
            {
                scene: scene ? (JSON.parse(scene.data) as DrawingScene) : null,
                updatedAt: scene?.updatedAt.toISOString() ?? null,
            },
            "Drawing fetched",
        );
    }),
);

drawingsRouter.put(
    "/:id",
    handler<SaveDrawingRequest, SaveDrawingResponse>(saveDrawingSchema, async (req) => {
        const node = await findOwnDrawing(req);
        const data = JSON.stringify(req.body.scene);
        if (Buffer.byteLength(data) > MAX_SCENE_BYTES) {
            throw new AppError(413, ErrorCode.PAYLOAD_TOO_LARGE, "This drawing is too large to save (max 15 MB)");
        }
        const scene = await Scene.findOneAndUpdate(
            { node: node._id },
            { $set: { data, user: userIdOf(req) } },
            { upsert: true, returnDocument: "after" },
        );
        // The drawing's "last modified" in the explorer follows its content.
        await Node.updateOne({ _id: node._id }, { $set: { updatedAt: scene.updatedAt } }, { timestamps: false });
        return ok({ updatedAt: scene.updatedAt.toISOString() }, "Drawing saved");
    }),
);

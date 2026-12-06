import { Router } from "express";
import { Types } from "mongoose";
import { requireAuth } from "../middleware/auth.js";
import { Node, nameKeyOf, toFsNode, type INode } from "../models/Node.js";
import { Scene } from "../models/Scene.js";
import {
    ErrorCode,
    type CreateNodeRequest,
    type DeleteNodeResponse,
    type ListNodesResponse,
    type NodeResponse,
    type UpdateNodeRequest,
} from "../types/api.js";
import { AppError } from "../utils/AppError.js";
import { handler, ok, type TypedRequest } from "../utils/handler.js";
import { OBJECT_ID_RE, createNodeSchema, updateNodeSchema } from "../validation/schemas.js";

export const nodesRouter = Router();
nodesRouter.use(requireAuth);

export function userIdOf(req: TypedRequest<unknown>): Types.ObjectId {
    return new Types.ObjectId(req.userId);
}

/** Loads one of the user's nodes by the `:id` param; 404 for anything else. */
export async function findOwnNode(req: TypedRequest<unknown>): Promise<INode & { save(): Promise<unknown> }> {
    const id = req.params["id"];
    const node = typeof id === "string" && OBJECT_ID_RE.test(id) ? await Node.findOne({ _id: id, user: userIdOf(req) }) : null;
    if (!node) throw AppError.notFound("File or folder not found");
    return node;
}

async function requireFolder(user: Types.ObjectId, id: string | null): Promise<Types.ObjectId | null> {
    if (id === null) return null;
    const folder = await Node.exists({ _id: id, user, type: "folder" });
    if (!folder) throw AppError.badRequest(ErrorCode.PARENT_NOT_FOUND, "The target folder doesn't exist");
    return folder._id;
}

function isDuplicateKey(err: unknown): boolean {
    return (err as { code?: number })?.code === 11000;
}

function nameTaken(name: string): AppError {
    return AppError.conflict(
        ErrorCode.NAME_TAKEN,
        `A file or folder "${name}" already exists at this location`,
    );
}

nodesRouter.get(
    "/",
    handler<ListNodesResponse>(async (req) => {
        const nodes = await Node.find({ user: userIdOf(req) }).sort({ type: 1, nameKey: 1 }).lean();
        return ok({ nodes: nodes.map(toFsNode) }, "Nodes fetched");
    }),
);

nodesRouter.post(
    "/",
    handler<CreateNodeRequest, NodeResponse>(createNodeSchema, async (req) => {
        const user = userIdOf(req);
        const { type, name } = req.body;
        const parent = await requireFolder(user, req.body.parentId);
        try {
            const node = await Node.create({ user, type, name, nameKey: nameKeyOf(name), parent });
            return ok({ node: toFsNode(node) }, `${type === "folder" ? "Folder" : "Drawing"} created`, 201);
        } catch (err) {
            if (isDuplicateKey(err)) throw nameTaken(name);
            throw err;
        }
    }),
);

nodesRouter.patch(
    "/:id",
    handler<UpdateNodeRequest, NodeResponse>(updateNodeSchema, async (req) => {
        const user = userIdOf(req);
        const node = await findOwnNode(req);
        const { name, parentId } = req.body;

        if (parentId !== undefined) {
            const parent = await requireFolder(user, parentId);
            if (parent && node.type === "folder") {
                // Walk up from the target; meeting the node itself means a cycle.
                let cursor: Types.ObjectId | null = parent;
                while (cursor) {
                    if (cursor.equals(node._id)) {
                        throw AppError.badRequest(
                            ErrorCode.INVALID_MOVE,
                            "A folder can't be moved into itself",
                        );
                    }
                    const next: { parent: Types.ObjectId | null } | null = await Node.findById(cursor)
                        .select({ parent: 1 })
                        .lean();
                    cursor = next?.parent ?? null;
                }
            }
            node.parent = parent;
        }
        if (name !== undefined) {
            node.name = name;
            node.nameKey = nameKeyOf(name);
        }

        try {
            await node.save();
        } catch (err) {
            if (isDuplicateKey(err)) throw nameTaken(node.name);
            throw err;
        }
        return ok({ node: toFsNode(node) }, "Updated");
    }),
);

nodesRouter.delete(
    "/:id",
    handler<DeleteNodeResponse>(async (req) => {
        const user = userIdOf(req);
        const node = await findOwnNode(req);

        // Collect the node and all its descendants (one query: single user, small tree).
        const all = await Node.find({ user }).select({ parent: 1 }).lean();
        const children = new Map<string, Types.ObjectId[]>();
        for (const n of all) {
            const key = n.parent?.toString() ?? "";
            children.set(key, [...(children.get(key) ?? []), n._id]);
        }
        const ids: Types.ObjectId[] = [];
        const queue = [node._id];
        while (queue.length) {
            const id = queue.pop()!;
            ids.push(id);
            queue.push(...(children.get(id.toString()) ?? []));
        }

        await Scene.deleteMany({ user, node: { $in: ids } });
        await Node.deleteMany({ user, _id: { $in: ids } });
        return ok({ deletedIds: ids.map((id) => id.toString()) }, "Deleted");
    }),
);

import mongoose, { Schema, type Types } from "mongoose";
import type { FsNode, NodeType } from "../types/api.js";
import { Models } from "./models.js";

/** A folder or a drawing in the user's explorer tree. */
export interface INode {
    _id: Types.ObjectId;
    user: Types.ObjectId;
    type: NodeType;
    name: string;
    /** Lowercased name; unique per folder so "Ideas" and "ideas" can't coexist. */
    nameKey: string;
    /** Containing folder, null for the root. */
    parent: Types.ObjectId | null;
    createdAt: Date;
    updatedAt: Date;
}

const nodeSchema = new Schema<INode>(
    {
        user: { type: Schema.Types.ObjectId, ref: Models.User, required: true },
        type: { type: String, enum: ["folder", "drawing"], required: true },
        name: { type: String, required: true },
        nameKey: { type: String, required: true },
        parent: { type: Schema.Types.ObjectId, ref: Models.Node, default: null },
    },
    { timestamps: true },
);

nodeSchema.index({ user: 1, parent: 1, nameKey: 1 }, { unique: true });

export const Node = mongoose.model<INode>(Models.Node, nodeSchema);

export function nameKeyOf(name: string): string {
    return name.toLowerCase();
}

export function toFsNode(node: INode): FsNode {
    return {
        id: node._id.toString(),
        type: node.type,
        name: node.name,
        parentId: node.parent?.toString() ?? null,
        createdAt: node.createdAt.toISOString(),
        updatedAt: node.updatedAt.toISOString(),
    };
}

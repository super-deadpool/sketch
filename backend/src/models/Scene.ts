import mongoose, { Schema, type Types } from "mongoose";
import { Models } from "./models.js";

/**
 * The content of one drawing, kept apart from Node so listing the explorer
 * tree never loads scenes. Stored as a JSON string: Excalidraw data can hold
 * keys Mongo dislikes, and we never query inside it.
 */
export interface IScene {
    node: Types.ObjectId;
    user: Types.ObjectId;
    data: string;
    updatedAt: Date;
}

const sceneSchema = new Schema<IScene>(
    {
        node: { type: Schema.Types.ObjectId, ref: Models.Node, required: true, unique: true },
        user: { type: Schema.Types.ObjectId, ref: Models.User, required: true },
        data: { type: String, required: true },
    },
    { timestamps: true },
);

export const Scene = mongoose.model<IScene>(Models.Scene, sceneSchema);

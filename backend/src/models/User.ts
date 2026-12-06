import mongoose, { Schema, type Types } from "mongoose";
import type { PublicUser } from "../types/api.js";
import { Models } from "./models.js";

export interface IUser {
    _id: Types.ObjectId;
    username: string;
    passwordHash: string;
}

const userSchema = new Schema<IUser>(
    {
        username: { type: String, required: true, unique: true, trim: true, lowercase: true },
        passwordHash: { type: String, required: true },
    },
    { timestamps: true },
);

export const User = mongoose.model<IUser>(Models.User, userSchema);

export function toPublicUser(user: IUser): PublicUser {
    return { id: user._id.toString(), username: user.username };
}

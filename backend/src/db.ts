import mongoose from "mongoose";
import { MONGO_URI } from "./environment.js";

let connecting: Promise<unknown> | null = null;

/**
 * Connects once and reuses the connection. On Vercel, one function instance
 * serves many requests, so this runs on the first request after a cold start.
 * A failed attempt is forgotten so the next request retries.
 */
export function connectDb(): Promise<unknown> {
    if (mongoose.connection.readyState === 1) return Promise.resolve();
    connecting ??= mongoose
        .connect(MONGO_URI)
        .then(() => console.log("Connected to MongoDB"))
        .catch((err: unknown) => {
            connecting = null;
            throw err;
        });
    return connecting;
}

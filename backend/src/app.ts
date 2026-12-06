import express from "express";
import cors from "cors";
import { CLIENT_ORIGIN } from "./environment.js";
import { requestContext } from "./middleware/requestContext.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { authRouter } from "./routes/auth.js";
import { drawingsRouter } from "./routes/drawings.js";
import { nodesRouter } from "./routes/nodes.js";
import type { HealthResponse } from "./types/api.js";
import { handler, ok } from "./utils/handler.js";

export const app = express();

app.use(requestContext);
app.use(cors({ origin: CLIENT_ORIGIN, exposedHeaders: ["X-Request-Id"] }));
// Drawings carry embedded images, so allow large bodies (scenes are capped at 15 MB).
app.use(express.json({ limit: "20mb" }));

app.get(
    "/api/health",
    handler<HealthResponse>(async () => ok({ ok: true }, "Healthy")),
);
app.use("/api/auth", authRouter);
app.use("/api/nodes", nodesRouter);
app.use("/api/drawings", drawingsRouter);

app.use(notFoundHandler);
app.use(errorHandler);

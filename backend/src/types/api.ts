// =============================================================================
// API contract shared between backend and frontend.
//
// This file must stay dependency-free (no imports) so the frontend can import
// or copy it as-is. Every endpoint's request body and response `data` is
// described here; the backend's validation schemas are type-checked against
// these interfaces, so they cannot drift apart.
// =============================================================================

// ---------------------------------------------------------------------------
// Response envelope — every response has this shape.
// ---------------------------------------------------------------------------

export interface ApiSuccess<T> {
    status: "success";
    message: string;
    data: T;
}

export interface ApiError {
    status: "error";
    message: string;
    data: null;
    error: {
        code: ErrorCode;
        /** Also sent as the X-Request-Id header; matches server log lines. */
        requestId: string;
        /** Present for VALIDATION_ERROR: which fields were wrong and why. */
        details?: ValidationIssue[];
    };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export interface ValidationIssue {
    /** Dot path of the offending field, e.g. "name". */
    field: string;
    message: string;
}

export const ErrorCode = {
    /** 400 — body failed validation; see error.details. */
    VALIDATION_ERROR: "VALIDATION_ERROR",
    /** 400 — body was not valid JSON. */
    INVALID_JSON: "INVALID_JSON",
    /** 401 — missing, invalid or expired token. Show the login modal. */
    UNAUTHORIZED: "UNAUTHORIZED",
    /** 401 — wrong username or password. */
    INVALID_CREDENTIALS: "INVALID_CREDENTIALS",
    /** 409 — a file or folder with this name already exists in the folder. */
    NAME_TAKEN: "NAME_TAKEN",
    /** 400 — the target folder doesn't exist (or isn't a folder). */
    PARENT_NOT_FOUND: "PARENT_NOT_FOUND",
    /** 400 — a folder can't be moved into itself or one of its subfolders. */
    INVALID_MOVE: "INVALID_MOVE",
    /** 413 — the drawing is too large to store. */
    PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
    /** 404 — no such route or resource. */
    NOT_FOUND: "NOT_FOUND",
    /** 500 — unexpected server error; check logs for the requestId. */
    INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

// ---------------------------------------------------------------------------
// Shared models
// ---------------------------------------------------------------------------

/** ISO-8601 timestamp, e.g. "2026-12-06T10:15:00.000Z". */
export type Timestamp = string;

export interface PublicUser {
    id: string;
    username: string;
}

/** Explorer entries: folders contain other nodes, drawings hold a scene. */
export type NodeType = "folder" | "drawing";

export interface FsNode {
    id: string;
    type: NodeType;
    name: string;
    /** Containing folder; null for the workspace root. */
    parentId: string | null;
    createdAt: Timestamp;
    updatedAt: Timestamp;
}

/**
 * The persisted part of an Excalidraw scene. Kept opaque here so the backend
 * doesn't depend on Excalidraw's types; the frontend narrows it.
 */
export interface DrawingScene {
    elements: unknown[];
    /** Only the persistent bits (background, grid, scroll, zoom). */
    appState: Record<string, unknown>;
    /** Images embedded in the drawing, keyed by file id. */
    files: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/** POST /api/auth/login (public) */
export interface LoginRequest {
    username: string;
    password: string;
}
export interface LoginResponse {
    /** JWT — send as `Authorization: Bearer <token>` on every other request. */
    token: string;
    user: PublicUser;
}

/** GET /api/auth/me */
export interface MeResponse {
    user: PublicUser;
}

// ---------------------------------------------------------------------------
// Explorer (folders + drawings)
// ---------------------------------------------------------------------------

/** GET /api/nodes — every node of the user, flat; build the tree from parentId. */
export interface ListNodesResponse {
    nodes: FsNode[];
}

/** POST /api/nodes — names are unique (case-insensitive) within a folder. */
export interface CreateNodeRequest {
    type: NodeType;
    name: string;
    parentId: string | null;
}
export interface NodeResponse {
    node: FsNode;
}

/** PATCH /api/nodes/:id — rename and/or move (parentId null = root). */
export interface UpdateNodeRequest {
    name?: string | undefined;
    parentId?: string | null | undefined;
}

/** DELETE /api/nodes/:id — folders are deleted with everything inside. */
export interface DeleteNodeResponse {
    deletedIds: string[];
}

// ---------------------------------------------------------------------------
// Drawings
// ---------------------------------------------------------------------------

/** GET /api/drawings/:id — scene is null until the drawing is first saved. */
export interface GetDrawingResponse {
    scene: DrawingScene | null;
    updatedAt: Timestamp | null;
}

/** PUT /api/drawings/:id — replaces the whole scene. */
export interface SaveDrawingRequest {
    scene: DrawingScene;
}
export interface SaveDrawingResponse {
    updatedAt: Timestamp;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

/** GET /api/health (public) */
export interface HealthResponse {
    ok: true;
}

// ---------------------------------------------------------------------------
// Endpoint map — lets the frontend build a fully typed fetch helper:
//   api.request("PATCH /api/nodes/:id", { id }, { name }) -> Observable<NodeResponse>
// `:name` segments are path params, filled from the params argument.
// ---------------------------------------------------------------------------

export interface ApiEndpoints {
    "GET /api/health": { body: undefined; response: HealthResponse };
    "POST /api/auth/login": { body: LoginRequest; response: LoginResponse };
    "GET /api/auth/me": { body: undefined; response: MeResponse };
    "GET /api/nodes": { body: undefined; response: ListNodesResponse };
    "POST /api/nodes": { body: CreateNodeRequest; response: NodeResponse };
    "PATCH /api/nodes/:id": { body: UpdateNodeRequest; response: NodeResponse };
    "DELETE /api/nodes/:id": { body: undefined; response: DeleteNodeResponse };
    "GET /api/drawings/:id": { body: undefined; response: GetDrawingResponse };
    "PUT /api/drawings/:id": { body: SaveDrawingRequest; response: SaveDrawingResponse };
}

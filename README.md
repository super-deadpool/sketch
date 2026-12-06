# Sketch

Many [Excalidraw](https://github.com/excalidraw/excalidraw) whiteboards instead of one, organized in folders and saved to the server. The UI is laid out like VS Code: an explorer tree on the left, tabs and the editor on the right.

- **frontend/** is Angular 20 (signals, zoneless). Excalidraw (a React component) is mounted inside an Angular component.
- **backend/** is Express 5 + MongoDB (Mongoose) + JWT auth. `backend/src/types/api.ts` is the API contract shared by both sides.

## Running locally

```bash
# backend (port 3000)
cd backend
cp .env.example .env               # set MONGO_URI and JWT_SECRET
npm install
npm run create-user -- <username>  # there is no sign-up; this is the only way to add users
npm run dev

# frontend (port 4200, proxies /api to :3000)
cd frontend
npm install
npm start
```

## How it works

**Explorer.** Folders and drawings are `Node` documents with a `parent` pointer. Names are unique per folder, ignoring case.
- Create with the section's buttons or by right-clicking. You name the new item inline; Enter confirms and Esc cancels.
- Rename with F2 or "Rename…" in the right-click menu. Delete with Del or Cmd/Ctrl+Backspace; deleting a folder deletes everything inside it.
- Drag items to move them. Arrow keys move through the tree.
- Expanded folders are remembered in `localStorage`.

**Editor.** Each open drawing gets a tab. The URL is `/d/:id`.
- Tabs can be dragged to reorder. Middle-click closes a tab. Right-click a tab for Close Others / Close All / Reveal in Explorer.
- Open tabs, including the active one, are restored after a reload.
- Cmd/Ctrl+B toggles the explorer. You can drag the explorer's edge to resize it.

**Saving.** Drawings save themselves about 0.8 s after the last edit, and at least every 4 s while you keep editing. Cmd/Ctrl+S saves right away. The status bar shows Saving… / Saved / Save failed — Retry.
- What gets saved: elements, embedded images, background and grid settings. They are stored in a separate `Scene` collection, so listing the tree never loads drawing content.
- Each drawing's scroll position and zoom are view state. They are kept in `localStorage`, not on the server.
- A drawing is capped at 15 MB (MongoDB's document limit is 16 MB).

**Excalidraw assets.**
- The Excalidraw code and stylesheet load only when the first drawing is opened. The initial bundle is about 97 kB gzipped.
- Fonts are copied from the package at build time and served by the app, not by a CDN (`angular.json` assets plus `EXCALIDRAW_ASSET_PATH` in `index.html`).

## API

All endpoints except login require `Authorization: Bearer <jwt>`.

| Endpoint | |
|---|---|
| `POST /api/auth/login`, `GET /api/auth/me` | auth |
| `GET /api/nodes` | every folder and drawing of the user, as a flat list |
| `POST /api/nodes` | `{ type, name, parentId }` |
| `PATCH /api/nodes/:id` | `{ name?, parentId? }`: rename and/or move |
| `DELETE /api/nodes/:id` | deletes the node and everything inside it |
| `GET /api/drawings/:id` / `PUT /api/drawings/:id` | load or replace a drawing's scene |

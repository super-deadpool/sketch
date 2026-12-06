// Local development server: `npm run dev` / `npm start`.
// On Vercel this file is unused; src/index.ts (the app) is the entrypoint.
import { connectDb } from "./db.js";
import { PORT } from "./environment.js";
import app from "./index.js";

async function main(): Promise<void> {
    await connectDb();
    app.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}

void main();

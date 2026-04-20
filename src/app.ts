import cors from "cors";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { healthRouter } from "./routes/health.route.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const createApp = () => {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: "2mb" }));

  // Serve static files from public directory
  app.use(express.static(path.join(__dirname, "../public")));

  // API Routes
  app.use("/api", healthRouter);

  // Serve index.html for root path
  app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "../public/index.html"));
  });

  return app;
};

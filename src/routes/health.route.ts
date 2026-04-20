import { Router } from "express";
import { env } from "../config/env.js";

export const healthRouter = Router();

healthRouter.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "voiceagent-openaisdk",
    timestamp: new Date().toISOString(),
    activeProvider: env.activeProvider,
    activeVoice: env.activeVoice,
    activeRealtimeModel: env.activeRealtimeModel,
  });
});

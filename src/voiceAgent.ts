import { createServer } from "http";
import { WebSocketServer } from "ws";
import { createApp } from "./app.js";
import { env, validateEnv } from "./config/env.js";
import { UserHandler } from "./services/user-handler.js";

const bootstrap = async () => {
  validateEnv();

  const app = createApp();
  const server = createServer(app);
  const userWebSocketServer = new WebSocketServer({
    server,
    path: "/ws/user",
  });

  userWebSocketServer.on("connection", (socket) => {
    new UserHandler(socket);
  });

  server.listen(env.port, () => {
    console.log(`🚀 ${env.appName} listening on http://localhost:${env.port}`);
  });
};

bootstrap().catch((error) => {
  console.error("❌ Failed to bootstrap server:", error);
  process.exit(1);
});

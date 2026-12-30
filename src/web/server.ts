import { client, ensureIndexes } from "../config/db";
import { assertEnv, ENVIRONMENT } from "../config/environment";
import { createApp } from "./app";

async function main() {
  // Em produção, falha cedo em vez de subir apontando para o banco errado
  if (ENVIRONMENT.currentEnv === "production") {
    assertEnv(["MONGO_URL", "SESSION_SECRET"]);
  }

  const app = createApp();
  const port = Number(ENVIRONMENT.currentEnvPort) || 3000;

  await client.connect();
  await ensureIndexes();

  const server = app.listen(port, "0.0.0.0", () =>
    console.log(`Servidor web ativo em http://localhost:${port}`),
  );

  const shutdown = (signal: string) => {
    console.log(`Recebido ${signal}. Encerrando servidor web...`);
    server.close(async () => {
      await client.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 8000).unref(); // conexão presa: força a saída
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("Falha ao iniciar:", err.message);
  process.exit(1);
});

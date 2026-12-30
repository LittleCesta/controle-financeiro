import express, { NextFunction, Request, Response } from "express";
import session from "express-session";
import MongoStore from "connect-mongo";
import path from "node:path";
import { client } from "../config/db";
import { ENVIRONMENT } from "../config/environment";
import { NotFoundError } from "../services/expenses";
import { HttpError } from "./http";
import accountRoutes from "./routes/account";
import groupRoutes from "./routes/group";
import homeRoutes from "./routes/home";
import inviteRoutes from "./routes/invites";

// O store da sessão é um parâmetro: em produção é o MongoDB, nos testes é a memória
export function createApp(
  store: session.Store = MongoStore.create({
    client,
    dbName: ENVIRONMENT.mongo.dbName,
    collectionName: "sessions",
  }),
  healthCheck: () => Promise<unknown> = () =>
    client.db(ENVIRONMENT.mongo.dbName).command({ ping: 1 }),
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("view engine", "ejs");
  app.set("views", path.join(__dirname, "../../views"));

  // Necessário atrás de Nginx/Cloudflare/proxy com HTTPS: o cookie "secure" e req.ip dependem disso
  if (ENVIRONMENT.currentEnv === "production") app.set("trust proxy", 1);

  // Headers básicos de segurança (sem exigir dependência extra)
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'",
    );
    next();
  });

  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, "../../public")));

  // Healthcheck do Docker: só responde "ok" se o banco também responde
  app.get("/health", async (_req, res) => {
    try {
      await healthCheck();
      res.status(200).json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "banco indisponível" });
    }
  });

  if (ENVIRONMENT.currentEnv === "production" && !ENVIRONMENT.sessionSecret) {
    throw new Error("Defina SESSION_SECRET no .env");
  }
  // Sessões ficam no MongoDB (coleção "sessions", com expiração automática)
  app.use(
    session({
      secret: ENVIRONMENT.sessionSecret ?? "dev-apenas-local",
      resave: false,
      saveUninitialized: false,
      store,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: ENVIRONMENT.currentEnv === "production",
        maxAge: 30 * 24 * 60 * 60 * 1000,
      },
    }),
  );

  app.use(accountRoutes);
  app.use(homeRoutes);
  app.use(inviteRoutes);
  app.use("/g/:id", groupRoutes);

  app.use((_req, res) => {
    res.status(404).type("text").send("Página não encontrada");
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      return res.status(err.status).type("text").send(`Erro: ${err.message}`);
    }
    if (err instanceof NotFoundError) {
      return res.status(404).type("text").send(`Erro: ${err.message}`);
    }
    if (err.name === "MongoServerError" || err.name === "MongoError") {
      console.error("Erro no banco de dados:", err);
      return res
        .status(500)
        .type("text")
        .send("Erro interno. Tente novamente em instantes.");
    }
    res.status(400).type("text").send(`Erro: ${err.message}`);
  });

  return app;
}

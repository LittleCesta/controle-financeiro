import type { NextFunction, Request, RequestHandler, Response } from "express";
import { ObjectId } from "mongodb";
import { ENVIRONMENT } from "../config/environment";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

// Express 4 não captura erros de funções async sozinho
export const h =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

// Garante que campos ausentes no POST não virem a string "undefined"
export const readString = (v: unknown) => (typeof v === "string" ? v : "");

export function parseObjectId(
  value: unknown,
  label = "Identificador",
  status = 400,
): ObjectId {
  const s = readString(value).trim();
  if (!ObjectId.isValid(s)) {
    throw new HttpError(status, `${label} inválido`);
  }
  return new ObjectId(s);
}

// Data YYYY-MM-DD no fuso do Brasil (evita pular para amanhã após 21h em servidor UTC)
export const formatDateInput = (date: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: ENVIRONMENT.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);

export const todayLocal = () => formatDateInput(new Date());

// Limite simples em memória por IP (adequado para instância única, sem dependência externa)
export function rateLimit(opts: {
  windowMs: number;
  max: number;
  message?: string;
}): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const now = Date.now();
    // limpeza oportunista para não crescer sem limite
    if (hits.size > 1000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    const key = req.ip || req.socket.remoteAddress || "unknown";
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }
    if (entry.count >= opts.max) {
      res.setHeader(
        "Retry-After",
        String(Math.ceil((entry.resetAt - now) / 1000)),
      );
      return res
        .status(429)
        .type("text")
        .send(opts.message ?? "Muitas tentativas. Tente novamente mais tarde.");
    }
    entry.count++;
    next();
  };
}

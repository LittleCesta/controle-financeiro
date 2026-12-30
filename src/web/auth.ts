import crypto from "node:crypto";
import type { Request, RequestHandler } from "express";
import { ObjectId, type WithId } from "mongodb";
import { groups, users } from "../config/db";
import type { Group, User } from "../domain/finance";

declare module "express-session" {
  interface SessionData {
    userId?: string;
  }
}
export type PublicUser = WithId<Omit<User, "passwordHash">>;

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
      group?: WithId<Group>;
      role?: "owner" | "member";
    }
  }
}

const scrypt = (pw: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    crypto.scrypt(pw, salt, 64, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  );

// scrypt vem no próprio Node (sem dependência nativa para compilar no Windows).
// Cada senha tem um sal aleatório; guardamos "sal:hash".
export async function hashPassword(pw: string) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(pw, salt)).toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string) {
  const parts = stored.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const [salt, hash] = parts;
  if (!/^[0-9a-f]+$/i.test(salt) || !/^[0-9a-f]+$/i.test(hash)) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = await scrypt(pw, Buffer.from(salt, "hex"));
  return (
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual)
  );
}

export const newToken = () => crypto.randomBytes(24).toString("base64url");

// Só aceita caminhos internos como destino pós-login (evita redirecionar para site de terceiros).
// A barra invertida é recusada porque os navegadores a tratam como "/": "/\\evil.com" viraria "//evil.com".
export const safeNext = (v: unknown) =>
  typeof v === "string" &&
  v.startsWith("/") &&
  !v.startsWith("//") &&
  !v.includes("\\")
    ? v
    : "/";

// Troca o id da sessão ao logar, o que impede fixação de sessão
export const startSession = (req: Request, userId: ObjectId) =>
  new Promise<void>((resolve, reject) =>
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = String(userId);
      req.session.save((e) => (e ? reject(e) : resolve()));
    }),
  );

export const requireLogin: RequestHandler = async (req, res, next) => {
  try {
    const id = req.session.userId;
    const user =
      id && ObjectId.isValid(id)
        ? await users.findOne(
            { _id: new ObjectId(id) },
            { projection: { passwordHash: 0 } },
          )
        : null;
    if (!user)
      return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
    req.user = user;
    res.locals.user = user;
    next();
  } catch (e) {
    next(e);
  }
};

// Protege tudo em /g/:id: quem não é membro (ou manda id inválido) recebe 404, como se o grupo não existisse
export const requireMember: RequestHandler = async (req, res, next) => {
  try {
    const rawId = req.params.id;
    if (typeof rawId !== "string" || !ObjectId.isValid(rawId)) {
      return res.status(404).send("Grupo não encontrado");
    }
    const group = await groups.findOne({
      _id: new ObjectId(rawId),
      "members.userId": req.user!._id,
    });
    if (!group) return res.status(404).send("Grupo não encontrado");
    req.group = group;
    req.role = group.members?.find((m) => m.userId.equals(req.user!._id))?.role;
    next();
  } catch (e) {
    next(e);
  }
};

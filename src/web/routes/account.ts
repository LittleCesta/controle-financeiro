import { Router } from "express";
import { users } from "../../config/db";
import { hashPassword, safeNext, startSession, verifyPassword } from "../auth";
import { h, rateLimit, readString } from "../http";

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
});

router.get("/login", (req, res) => {
  res.render("auth/form", {
    mode: "login",
    error: "",
    name: "",
    email: "",
    next: safeNext(req.query.next),
  });
});

router.get("/cadastro", (req, res) => {
  res.render("auth/form", {
    mode: "register",
    error: "",
    name: "",
    email: "",
    next: safeNext(req.query.next),
  });
});

router.post(
  "/login",
  authLimiter,
  h(async (req, res) => {
    const dest = safeNext(req.body.next);
    const email = readString(req.body.email).trim().toLowerCase();
    const password = readString(req.body.password);
    const user = email ? await users.findOne({ email }) : null;
    // mesma mensagem para e-mail inexistente e senha errada: não revela quem tem conta
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return res.status(401).render("auth/form", {
        mode: "login",
        error: "E-mail ou senha incorretos",
        name: "",
        email,
        next: dest,
      });
    }
    await startSession(req, user._id);
    res.redirect(dest);
  }),
);

router.post(
  "/cadastro",
  authLimiter,
  h(async (req, res) => {
    const dest = safeNext(req.body.next);
    const name = readString(req.body.name).trim();
    const email = readString(req.body.email).trim().toLowerCase();
    const password = readString(req.body.password);
    const fail = (error: string) =>
      res.status(400).render("auth/form", {
        mode: "register",
        error,
        name,
        email,
        next: dest,
      });

    if (!name || !/^\S+@\S+\.\S+$/.test(email))
      return fail("Informe um nome e um e-mail válidos");
    if (password.length < 8)
      return fail("A senha precisa ter pelo menos 8 caracteres");
    try {
      const { insertedId } = await users.insertOne({
        name,
        email,
        passwordHash: await hashPassword(password),
        createdAt: new Date(),
      });
      await startSession(req, insertedId);
      res.redirect(dest);
    } catch (e) {
      if ((e as { code?: number }).code === 11000)
        return fail("Esse e-mail já tem cadastro");
      throw e;
    }
  }),
);

router.post("/logout", (req, res) => {
  req.session.destroy(() => res.redirect("/login"));
});

export default router;

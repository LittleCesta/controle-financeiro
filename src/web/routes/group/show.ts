import { Router } from "express";
import {
  groups,
  people,
  outings,
  expenses,
  payments,
  users,
} from "../../../config/db";
import { ENVIRONMENT } from "../../../config/environment";
import { balances, brl, settle } from "../../../domain/finance";
import { newToken } from "../../auth";
import { paginate } from "../../../domain/pagination";
import { h, HttpError, readString, todayLocal } from "../../http";

const router = Router({ mergeParams: true });

router.post(
  "/convite/renovar",
  h(async (req, res) => {
    if (req.role !== "owner")
      return res.status(403).send("Só o dono do grupo pode gerar um novo link");
    const gid = req.group!._id;
    await groups.updateOne({ _id: gid }, { $set: { inviteToken: newToken() } });
    res.redirect(`/g/${gid}`);
  }),
);

router.get(
  "/",
  h(async (req, res) => {
    const group = req.group!;
    const gid = group._id;

    const order = req.query.ordem === "asc" ? "asc" : "desc";
    const dir = order === "asc" ? 1 : -1;
    const showAllPayments = req.query.todos_pagamentos === "1";

    const [ppl, outs, all, pays] = await Promise.all([
      people.find({ groupId: gid }).sort({ name: 1 }).toArray(),
      outings.find({ groupId: gid }).sort({ _id: -1 }).toArray(),
      expenses
        .find({ groupId: gid, deletedAt: { $exists: false } })
        .sort({ date: dir, _id: dir }) // _id desempata gastos do mesmo dia
        .toArray(),
      payments
        .find({ groupId: gid, deletedAt: { $exists: false } })
        .sort({ date: -1 })
        .toArray(),
    ]);

    const names = new Map(ppl.map((p) => [String(p._id), p.name]));
    const outNames = new Map(outs.map((o) => [String(o._id), o.name]));
    const outing = typeof req.query.outing === "string" ? req.query.outing : "";
    // O filtro por saída só muda o que é LISTADO; o saldo é sempre do grupo inteiro
    const shown = outing
      ? all.filter((e) => String(e.outingId) === outing)
      : all;
    const bal = balances(all, pays);

    const memberUsers = await users
      .find(
        { _id: { $in: (group.members ?? []).map((m) => m.userId) } },
        { projection: { passwordHash: 0 } },
      )
      .toArray();
    const members = (group.members ?? []).map((m) => ({
      name: memberUsers.find((u) => u._id.equals(m.userId))?.name ?? "?",
      role: m.role,
    }));
    const baseUrl =
      ENVIRONMENT.publicUrl || `${req.protocol}://${req.get("host")}`;
    const inviteUrl = group.inviteToken
      ? `${baseUrl}/convite/${group.inviteToken}`
      : "";

    // A paginação só limita o que a lista mostra: saldos, total e resumo usam todos os gastos filtrados
    const pg = paginate(shown, req.query.pagina);
    const buildQuery = (overrides: {
      page?: number;
      allPayments?: boolean;
    }) => {
      const q = new URLSearchParams();
      if (outing) q.set("outing", outing);
      q.set("ordem", order);
      const p = overrides.page ?? pg.page;
      if (p > 1) q.set("pagina", String(p));
      if (overrides.allPayments ?? showAllPayments)
        q.set("todos_pagamentos", "1");
      return `/g/${gid}?${q}`;
    };
    const pageHref = (p: number) => buildQuery({ page: p });
    const allPaymentsHref = buildQuery({ allPayments: true });

    res.render("groups/show", {
      group,
      people: ppl,
      outings: outs,
      outing,
      order,
      role: req.role,
      members,
      inviteUrl,
      names,
      outNames,
      brl,
      timeZone: ENVIRONMENT.timeZone,
      expenses: pg.items,
      summary: shown,
      page: pg.page,
      pages: pg.pages,
      count: pg.total,
      pageHref,
      allPaymentsHref,
      total: shown.reduce((s, e) => s + e.cents, 0),
      balances: ppl.map((p) => ({
        name: p.name,
        cents: bal.get(String(p._id)) ?? 0,
      })),
      transfers: settle(bal).map((t) => ({
        ...t,
        fromName: names.get(t.from),
        toName: names.get(t.to),
      })),
      payments: showAllPayments ? pays : pays.slice(0, 10),
      paymentsTotal: pays.length,
      today: todayLocal(),
    });
  }),
);

router.post(
  "/people",
  h(async (req, res) => {
    const gid = req.group!._id;
    const name = readString(req.body.name).trim();
    if (!name) throw new HttpError(400, "Informe o nome da pessoa");
    await people.insertOne({ groupId: gid, name });
    res.redirect(`/g/${gid}`);
  }),
);

router.post(
  "/outings",
  h(async (req, res) => {
    const gid = req.group!._id;
    const name = readString(req.body.name).trim();
    if (!name) throw new HttpError(400, "Informe o nome da saída");
    await outings.insertOne({ groupId: gid, name });
    res.redirect(`/g/${gid}`);
  }),
);

export default router;

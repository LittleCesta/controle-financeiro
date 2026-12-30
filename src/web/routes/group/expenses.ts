import { Router } from "express";
import { ObjectId } from "mongodb";
import { people, outings, expenses } from "../../../config/db";
import { parseMoney } from "../../../domain/finance";
import {
  createExpense,
  updateExpense,
  type NewExpense,
} from "../../../services/expenses";
import {
  formatDateInput,
  h,
  HttpError,
  parseObjectId,
  readString,
} from "../../http";

const router = Router({ mergeParams: true });

function parseFormDate(raw: string): Date {
  const s = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw new HttpError(400, "Data inválida");
  }
  const d = new Date(`${s}T12:00:00`); // meio-dia evita virar o dia por fuso horário
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) {
    throw new HttpError(400, "Data inválida");
  }
  return d;
}

// Lê o formulário de gasto (usado ao criar e ao editar)
function expenseFromForm(
  gid: ObjectId,
  b: Record<string, unknown>,
): NewExpense {
  const rawParticipants = Array.isArray(b.participants)
    ? b.participants
    : b.participants
      ? [b.participants]
      : [];
  const outingRaw = readString(b.outingId).trim();
  return {
    groupId: gid,
    description: readString(b.description),
    cents: parseMoney(readString(b.amount)),
    paidBy: parseObjectId(b.paidBy, "Quem pagou"),
    outingId: outingRaw ? parseObjectId(outingRaw, "Saída") : undefined,
    date: parseFormDate(readString(b.date)),
    parts: rawParticipants.map((id) => {
      const personId = parseObjectId(id, "Participante");
      const raw = readString(b[`custom_${personId}`]).trim();
      return {
        personId,
        cents: raw ? parseMoney(raw) : undefined,
      };
    }),
  };
}

router.post(
  "/expenses",
  h(async (req, res) => {
    const gid = req.group!._id;
    const data = expenseFromForm(gid, req.body as Record<string, unknown>);
    await createExpense(data);
    res.redirect(`/g/${gid}${data.outingId ? `?outing=${data.outingId}` : ""}`);
  }),
);

router.get(
  "/expenses/:eid/edit",
  h(async (req, res) => {
    const group = req.group!;
    const gid = group._id;
    const eid = parseObjectId(req.params.eid, "Gasto", 404);
    const [expense, ppl, outs] = await Promise.all([
      expenses.findOne({
        _id: eid,
        groupId: gid,
        deletedAt: { $exists: false },
      }),
      people.find({ groupId: gid }).sort({ name: 1 }).toArray(),
      outings.find({ groupId: gid }).sort({ _id: -1 }).toArray(),
    ]);
    if (!expense) return res.status(404).send("Gasto não encontrado");
    res.render("expenses/edit", {
      group,
      expense,
      people: ppl,
      outings: outs,
      day: formatDateInput(expense.date),
    });
  }),
);

router.post(
  "/expenses/:eid/edit",
  h(async (req, res) => {
    const gid = req.group!._id;
    const eid = parseObjectId(req.params.eid, "Gasto", 404);
    await updateExpense(
      eid,
      expenseFromForm(gid, req.body as Record<string, unknown>),
    );
    res.redirect(`/g/${gid}`);
  }),
);

// Soft delete: o gasto some dos saldos, mas continua no banco
router.post(
  "/expenses/:eid/delete",
  h(async (req, res) => {
    const gid = req.group!._id;
    const eid = parseObjectId(req.params.eid, "Gasto", 404);
    const r = await expenses.updateOne(
      { _id: eid, groupId: gid, deletedAt: { $exists: false } },
      { $set: { deletedAt: new Date() } },
    );
    if (!r.matchedCount) return res.status(404).send("Gasto não encontrado");
    res.redirect(`/g/${gid}`);
  }),
);

export default router;

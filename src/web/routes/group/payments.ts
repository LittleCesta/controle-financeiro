import { Router } from "express";
import { payments, people } from "../../../config/db";
import { parseMoney } from "../../../domain/finance";
import { h, HttpError, parseObjectId, readString } from "../../http";

const router = Router({ mergeParams: true });

router.post(
  "/payments",
  h(async (req, res) => {
    const gid = req.group!._id;
    const cents = parseMoney(readString(req.body.amount));
    const from = parseObjectId(req.body.from, "Pagador");
    const to = parseObjectId(req.body.to, "Recebedor");
    if (cents <= 0 || from.equals(to)) {
      throw new HttpError(400, "Pagamento inválido");
    }
    const found = await people.countDocuments({
      groupId: gid,
      _id: { $in: [from, to] },
    });
    if (found !== 2) {
      throw new HttpError(400, "Pessoa informada não pertence a este grupo");
    }
    await payments.insertOne({
      groupId: gid,
      from,
      to,
      cents,
      date: new Date(),
    });
    res.redirect(`/g/${gid}`);
  }),
);

// Soft delete também nos pagamentos: o saldo volta ao que era, e o registro fica no banco
router.post(
  "/payments/:pid/delete",
  h(async (req, res) => {
    const gid = req.group!._id;
    const pid = parseObjectId(req.params.pid, "Pagamento", 404);
    const r = await payments.updateOne(
      { _id: pid, groupId: gid, deletedAt: { $exists: false } },
      { $set: { deletedAt: new Date() } },
    );
    if (!r.matchedCount) {
      return res.status(404).send("Pagamento não encontrado");
    }
    res.redirect(`/g/${gid}`);
  }),
);

export default router;

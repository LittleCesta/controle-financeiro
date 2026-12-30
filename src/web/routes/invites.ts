import { Router } from "express";
import { groups, people } from "../../config/db";
import { requireLogin } from "../auth";
import { h, HttpError, parseObjectId, rateLimit, readString } from "../http";

const router = Router();
const inviteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Muitas tentativas de convite. Aguarde alguns minutos.",
});

router.get(
  "/convite/:token",
  requireLogin,
  inviteLimiter,
  h(async (req, res) => {
    const group = await groups.findOne({ inviteToken: req.params.token });
    if (!group) return res.status(404).send("Convite inválido ou expirado");
    if (group.members?.some((m) => m.userId.equals(req.user!._id)))
      return res.redirect(`/g/${group._id}`);
    const free = await people
      .find({ groupId: group._id, userId: { $exists: false } })
      .sort({ name: 1 })
      .toArray();
    res.render("groups/join", { group, free });
  }),
);

router.post(
  "/convite/:token",
  requireLogin,
  inviteLimiter,
  h(async (req, res) => {
    const me = req.user!;
    const group = await groups.findOne({ inviteToken: req.params.token });
    if (!group) return res.status(404).send("Convite inválido ou expirado");
    if (group.members?.some((m) => m.userId.equals(me._id)))
      return res.redirect(`/g/${group._id}`);

    const chosen = readString(req.body.person).trim();
    if (chosen && chosen !== "new") {
      const personId = parseObjectId(chosen, "Pessoa");
      // só vincula se a pessoa ainda estiver livre: duas contas nunca ficam na mesma pessoa
      const r = await people.updateOne(
        {
          _id: personId,
          groupId: group._id,
          userId: { $exists: false },
        },
        { $set: { userId: me._id } },
      );
      if (!r.matchedCount) {
        throw new HttpError(409, "Essa pessoa já foi vinculada a outra conta");
      }
      // impede duplicar o mesmo usuário em members em caso de clique duplo
      await groups.updateOne(
        { _id: group._id, "members.userId": { $ne: me._id } },
        { $push: { members: { userId: me._id, role: "member" } } },
      );
    } else {
      // reserva a participação no grupo atomicamente antes de criar a pessoa (evita duplicatas)
      const r = await groups.updateOne(
        { _id: group._id, "members.userId": { $ne: me._id } },
        { $push: { members: { userId: me._id, role: "member" } } },
      );
      if (r.matchedCount) {
        await people.insertOne({
          groupId: group._id,
          name: me.name,
          userId: me._id,
        });
      }
    }
    res.redirect(`/g/${group._id}`);
  }),
);

export default router;

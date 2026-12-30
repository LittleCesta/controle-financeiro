import { ObjectId } from "mongodb";
import { expenses, outings, people } from "../config/db";
import { buildShares } from "../domain/finance";

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export interface NewExpense {
  groupId: ObjectId;
  description: string;
  cents: number;
  paidBy: ObjectId;
  outingId?: ObjectId;
  date?: Date;
  parts: { personId: ObjectId; cents?: number }[];
}

// Garante que quem pagou, participantes e saída realmente pertencem a este grupo
async function assertGroupReferences(e: NewExpense) {
  const personIds = [e.paidBy, ...e.parts.map((p) => p.personId)];
  const uniqueIds = [
    ...new Map(personIds.map((id) => [String(id), id])).values(),
  ];

  const [foundPeople, foundOuting] = await Promise.all([
    people.countDocuments({ groupId: e.groupId, _id: { $in: uniqueIds } }),
    e.outingId
      ? outings.countDocuments({ groupId: e.groupId, _id: e.outingId })
      : Promise.resolve(1),
  ]);

  if (foundPeople !== uniqueIds.length) {
    throw new Error("Pessoa informada não pertence a este grupo");
  }
  if (!foundOuting) {
    throw new Error("Saída informada não pertence a este grupo");
  }
}

function validateExpenseDate(date?: Date) {
  const d = date ?? new Date();
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) {
    throw new Error("Data inválida");
  }
  return d;
}

// Único caminho para criar gasto: o site e o bot usam esta função,
// então a validação (soma das partes, centavos, pertença ao grupo) nunca diverge entre os dois.
export async function createExpense(e: NewExpense) {
  if (e.cents <= 0) throw new Error("Informe um valor maior que zero");
  const date = validateExpenseDate(e.date);
  const shares = buildShares(e.cents, e.parts);
  await assertGroupReferences(e);
  await expenses.insertOne({
    groupId: e.groupId,
    description: e.description.trim() || "Gasto",
    cents: e.cents,
    paidBy: e.paidBy,
    ...(e.outingId ? { outingId: e.outingId } : {}),
    date,
    shares,
  });
  return shares;
}

// Edição: revalida a divisão e referências com as mesmas regras da criação
export async function updateExpense(id: ObjectId, e: NewExpense) {
  if (e.cents <= 0) throw new Error("Informe um valor maior que zero");
  const date = validateExpenseDate(e.date);
  const shares = buildShares(e.cents, e.parts);
  await assertGroupReferences(e);
  const set = {
    description: e.description.trim() || "Gasto",
    cents: e.cents,
    paidBy: e.paidBy,
    date,
    shares,
    ...(e.outingId ? { outingId: e.outingId } : {}),
  };
  const r = await expenses.updateOne(
    { _id: id, groupId: e.groupId, deletedAt: { $exists: false } },
    e.outingId
      ? { $set: set }
      : { $set: set, $unset: { outingId: "" as const } },
  );
  if (!r.matchedCount) throw new NotFoundError("Gasto não encontrado");
}

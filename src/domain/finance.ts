import { ObjectId } from "mongodb";

export interface Member {
  userId: ObjectId;
  role: "owner" | "member";
}
export interface Group {
  name: string;
  createdAt: Date;
  members?: Member[];
  inviteToken?: string;
}
export interface User {
  name: string;
  email: string;
  passwordHash: string;
  createdAt: Date;
}
export interface Person {
  groupId: ObjectId;
  name: string;
  userId?: ObjectId;
}
export interface Outing {
  groupId: ObjectId;
  name: string;
}
export interface Share {
  personId: ObjectId;
  cents: number;
}
export interface Expense {
  groupId: ObjectId;
  outingId?: ObjectId;
  description: string;
  cents: number;
  paidBy: ObjectId;
  date: Date;
  shares: Share[];
  deletedAt?: Date;
}
export interface Payment {
  groupId: ObjectId;
  from: ObjectId;
  to: ObjectId;
  cents: number;
  date: Date;
  deletedAt?: Date;
}

// "60,50", "60.50", "1.200,50" ou "1.200" -> centavos inteiros, sem ponto flutuante
export function parseMoney(input: string): number {
  const cleaned = input
    .trim()
    .replace(/^R\$\s*/i, "")
    .trim();
  if (!cleaned || cleaned.includes("-"))
    throw new Error(`Valor inválido: "${input}"`);

  let whole: string;
  let frac = "00";
  if (
    /^\d{1,3}(\.\d{3})*,\d{1,2}$/.test(cleaned) ||
    /^\d+,\d{1,2}$/.test(cleaned)
  ) {
    const [w, f] = cleaned.split(",");
    whole = w.replace(/\./g, "");
    frac = f.padEnd(2, "0");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    whole = cleaned.replace(/\./g, "");
  } else if (/^\d+\.\d{1,2}$/.test(cleaned)) {
    const [w, f] = cleaned.split(".");
    whole = w;
    frac = f.padEnd(2, "0");
  } else if (/^\d+$/.test(cleaned)) {
    whole = cleaned;
  } else {
    throw new Error(`Valor inválido: "${input}"`);
  }

  const cents = Number(whole) * 100 + Number(frac);
  if (!Number.isSafeInteger(cents) || cents < 0)
    throw new Error(`Valor inválido: "${input}"`);
  return cents;
}

export const brl = (cents: number) =>
  (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// Quem tem valor informado paga exatamente aquilo; o restante é dividido
// igualmente entre os demais. A soma das partes SEMPRE fecha no total.
export function buildShares(
  total: number,
  parts: { personId: ObjectId; cents?: number }[],
): Share[] {
  if (!parts.length) throw new Error("Selecione ao menos um participante");
  const seen = new Set<string>();
  for (const p of parts) {
    const key = String(p.personId);
    if (seen.has(key)) throw new Error("Participante duplicado no gasto");
    seen.add(key);
    if (
      p.cents !== undefined &&
      (!Number.isSafeInteger(p.cents) || p.cents < 0)
    )
      throw new Error("Valor individual inválido");
  }
  const fixed = parts.reduce((s, p) => s + (p.cents ?? 0), 0);
  const freeCount = parts.filter((p) => p.cents === undefined).length;
  const rest = total - fixed;
  if (rest < 0)
    throw new Error("Os valores individuais passam do total do gasto");
  if (!freeCount && rest !== 0)
    throw new Error("A soma dos valores individuais difere do total");

  const base = freeCount ? Math.floor(rest / freeCount) : 0;
  let extra = freeCount ? rest % freeCount : 0; // centavos que sobraram
  return parts.map((p) => ({
    personId: p.personId,
    cents: p.cents ?? base + (extra-- > 0 ? 1 : 0),
  }));
}

// Saldo = o que pagou - a parte dele + pagamentos feitos - pagamentos recebidos
export function balances(
  expenses: Pick<Expense, "paidBy" | "cents" | "shares">[],
  payments: Pick<Payment, "from" | "to" | "cents">[],
) {
  const b = new Map<string, number>();
  const add = (id: ObjectId, c: number) =>
    b.set(String(id), (b.get(String(id)) ?? 0) + c);
  for (const e of expenses) {
    add(e.paidBy, e.cents);
    for (const s of e.shares) add(s.personId, -s.cents);
  }
  for (const p of payments) {
    add(p.from, p.cents);
    add(p.to, -p.cents);
  }
  return b;
}

// Reduz as transferências: quem deve mais paga a quem tem mais a receber
export function settle(b: Map<string, number>) {
  const debtors = [...b]
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, v: -v }))
    .sort((x, y) => y.v - x.v);
  const creditors = [...b]
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, v }))
    .sort((x, y) => y.v - x.v);
  const out: { from: string; to: string; cents: number }[] = [];
  let i = 0,
    j = 0;
  while (i < debtors.length && j < creditors.length) {
    const c = Math.min(debtors[i].v, creditors[j].v);
    out.push({ from: debtors[i].id, to: creditors[j].id, cents: c });
    debtors[i].v -= c;
    creditors[j].v -= c;
    if (!debtors[i].v) i++;
    if (!creditors[j].v) j++;
  }
  return out;
}

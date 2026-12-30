import dns from "node:dns";
import { MongoClient, ObjectId } from "mongodb";
import type {
  Expense,
  Group,
  Outing,
  Payment,
  Person,
  User,
} from "../domain/finance";
import { ENVIRONMENT } from "./environment";

const mongoUrl = ENVIRONMENT.mongo.mongoUrl ?? "mongodb://localhost:27017";
if (mongoUrl.startsWith("mongodb+srv://")) {
  dns.setServers(["1.1.1.1", "8.8.8.8"]);
}

// Estado do bot: qual grupo está ativo e qual nome é "eu" (padrão de quem pagou)
export interface BotState {
  _id: number;
  groupId?: ObjectId;
  meName?: string;
}

export const client = new MongoClient(mongoUrl, {
  serverSelectionTimeoutMS: 5000,
});
export const db = client.db(ENVIRONMENT.mongo.dbName);

export const users = db.collection<User>("users");
export const groups = db.collection<Group>("groups");
export const people = db.collection<Person>("people");
export const outings = db.collection<Outing>("outings");
export const expenses = db.collection<Expense>("expenses");
export const payments = db.collection<Payment>("payments");
export const botState = db.collection<BotState>("bot_state");

export async function ensureIndexes() {
  try {
    await Promise.all([
      users.createIndex({ email: 1 }, { unique: true }),
      groups.createIndex({ "members.userId": 1 }),
      groups.createIndex({ inviteToken: 1 }, { unique: true, sparse: true }),
      people.createIndex({ groupId: 1 }),
      people.createIndex(
        { groupId: 1, userId: 1 },
        {
          unique: true,
          partialFilterExpression: { userId: { $exists: true } },
        },
      ),
      outings.createIndex({ groupId: 1 }),
      expenses.createIndex({ groupId: 1, deletedAt: 1, date: -1 }),
      payments.createIndex({ groupId: 1, deletedAt: 1, date: -1 }),
    ]);
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new Error(
        "Há registros duplicados no banco (ex.: e-mails repetidos em users ou duas pessoas ligadas à mesma conta no grupo). Corrija e reinicie.",
      );
    }
    throw err;
  }
}

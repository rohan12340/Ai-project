// Data store: DynamoDB when USERS_TABLE / OTP_TABLE are set (AWS), in-memory otherwise (local dev).
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, DeleteCommand, UpdateCommand, QueryCommand, ScanCommand,
} from "@aws-sdk/lib-dynamodb";

const USERS_TABLE = () => process.env.USERS_TABLE;
const OTP_TABLE = () => process.env.OTP_TABLE;
const dynamoEnabled = () => Boolean(USERS_TABLE() && OTP_TABLE());
const nowSec = () => Math.floor(Date.now() / 1000);

let doc = null;
const ddb = () => (doc ??= DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
}));

/* ── in-memory fallback ── */
const memUsers = new Map();
const memKv = new Map();
const memAlive = (rec) => rec && (!rec.ttl || rec.ttl > nowSec());

/* ── users ── */
export async function getUser(id) {
  if (!dynamoEnabled()) return memUsers.get(id) || null;
  const out = await ddb().send(new GetCommand({ TableName: USERS_TABLE(), Key: { id } }));
  return out.Item || null;
}

export async function findUserByPhone(phone) {
  if (!dynamoEnabled()) return [...memUsers.values()].find((u) => u.phone === phone) || null;
  const out = await ddb().send(new QueryCommand({
    TableName: USERS_TABLE(), IndexName: "phone-index",
    KeyConditionExpression: "phone = :p", ExpressionAttributeValues: { ":p": phone }, Limit: 1,
  }));
  return out.Items?.[0] || null;
}

/** Returns false if a user with this id already exists. */
export async function createUser(user) {
  if (!dynamoEnabled()) {
    if (memUsers.has(user.id)) return false;
    memUsers.set(user.id, { ...user });
    return true;
  }
  try {
    await ddb().send(new PutCommand({
      TableName: USERS_TABLE(), Item: user, ConditionExpression: "attribute_not_exists(id)",
    }));
    return true;
  } catch (e) {
    if (e.name === "ConditionalCheckFailedException") return false;
    throw e;
  }
}

/* ── short-lived key/value (OTP codes, rate limits, verification markers) ── */
export async function kvGet(k) {
  if (!dynamoEnabled()) { const r = memKv.get(k); return memAlive(r) ? r.v : null; }
  const out = await ddb().send(new GetCommand({ TableName: OTP_TABLE(), Key: { k } }));
  const item = out.Item;
  return item && item.ttl > nowSec() ? item.v : null; // DynamoDB TTL deletion is lazy
}

export async function kvPut(k, v, ttlSec) {
  const ttl = nowSec() + ttlSec;
  if (!dynamoEnabled()) { memKv.set(k, { v, ttl }); return; }
  await ddb().send(new PutCommand({ TableName: OTP_TABLE(), Item: { k, v, ttl } }));
}

export async function kvDelete(k) {
  if (!dynamoEnabled()) { memKv.delete(k); return; }
  await ddb().send(new DeleteCommand({ TableName: OTP_TABLE(), Key: { k } }));
}

/** Atomically adds `by` to a counter that expires after ttlSec (fixed window). Returns the new value. */
export async function kvIncr(k, ttlSec, by = 1) {
  if (!dynamoEnabled()) {
    const r = memKv.get(k);
    const next = memAlive(r) ? { v: r.v + by, ttl: r.ttl } : { v: by, ttl: nowSec() + ttlSec };
    memKv.set(k, next);
    return next.v;
  }
  const out = await ddb().send(new UpdateCommand({
    TableName: OTP_TABLE(), Key: { k },
    UpdateExpression: "ADD v :by SET #t = if_not_exists(#t, :ttl)",
    ExpressionAttributeNames: { "#t": "ttl" },
    ExpressionAttributeValues: { ":by": by, ":ttl": nowSec() + ttlSec },
    ReturnValues: "ALL_NEW",
  }));
  const { v, ttl } = out.Attributes;
  if (ttl <= nowSec()) { // window expired but item not yet reaped: start a new window
    await kvPut(k, by, ttlSec);
    return by;
  }
  return v;
}

/** Reads a counter value (0 when missing or expired). */
export async function kvCount(k) {
  const v = await kvGet(k);
  return typeof v === "number" ? v : 0;
}

/* ── users: profile updates and admin count ── */
export async function updateUser(id, patch) {
  if (!dynamoEnabled()) {
    const u = memUsers.get(id);
    if (!u) return null;
    const next = { ...u, ...patch };
    for (const [key, value] of Object.entries(patch)) if (value === undefined) delete next[key];
    memUsers.set(id, next);
    return next;
  }
  const sets = [], removes = [], names = {}, values = {};
  Object.entries(patch).forEach(([key, value], i) => {
    names[`#f${i}`] = key;
    if (value === undefined) removes.push(`#f${i}`);
    else { sets.push(`#f${i} = :v${i}`); values[`:v${i}`] = value; }
  });
  const expr = [sets.length ? `SET ${sets.join(", ")}` : "", removes.length ? `REMOVE ${removes.join(", ")}` : ""].join(" ").trim();
  const out = await ddb().send(new UpdateCommand({
    TableName: USERS_TABLE(), Key: { id }, UpdateExpression: expr,
    ExpressionAttributeNames: names, ...(Object.keys(values).length ? { ExpressionAttributeValues: values } : {}),
    ConditionExpression: "attribute_exists(id)", ReturnValues: "ALL_NEW",
  }));
  return out.Attributes;
}

export async function countUsers() {
  if (!dynamoEnabled()) return memUsers.size;
  let count = 0, start;
  do {
    const out = await ddb().send(new ScanCommand({ TableName: USERS_TABLE(), Select: "COUNT", ExclusiveStartKey: start }));
    count += out.Count || 0;
    start = out.LastEvaluatedKey;
  } while (start);
  return count;
}

/* ── per-user application data (pk = user id, sk = "<TYPE>#<id>") ── */
const APP_TABLE = () => process.env.APP_TABLE;
const appDynamo = () => Boolean(APP_TABLE());
const memApp = new Map(); // userId -> Map(sk -> item)
const memUserApp = (u) => { if (!memApp.has(u)) memApp.set(u, new Map()); return memApp.get(u); };

export async function appGet(u, sk) {
  if (!appDynamo()) { const it = memUserApp(u).get(sk); return memAlive(it) ? { ...it } : null; }
  const out = await ddb().send(new GetCommand({ TableName: APP_TABLE(), Key: { u, sk } }));
  return out.Item && memAlive(out.Item) ? out.Item : null;
}

export async function appPut(u, sk, item) {
  const full = { ...item, u, sk };
  if (!appDynamo()) { memUserApp(u).set(sk, structuredClone(full)); return full; }
  await ddb().send(new PutCommand({ TableName: APP_TABLE(), Item: full }));
  return full;
}

export async function appDelete(u, sk) {
  if (!appDynamo()) { memUserApp(u).delete(sk); return; }
  await ddb().send(new DeleteCommand({ TableName: APP_TABLE(), Key: { u, sk } }));
}

/**
 * Lists items whose sort key starts with `prefix` (or lies between `from` and `to`).
 * Newest-first when `desc` (sort keys embed ISO timestamps for time-ordered types).
 */
export async function appQuery(u, { prefix, from, to, desc = false, limit = 1000 } = {}) {
  const lo = from ?? prefix;
  const hi = to ?? `${prefix}\uffff`;
  if (!appDynamo()) {
    const items = [...memUserApp(u).values()]
      .filter((it) => it.sk >= lo && it.sk <= hi && memAlive(it))
      .sort((a, b) => (a.sk < b.sk ? -1 : a.sk > b.sk ? 1 : 0));
    if (desc) items.reverse();
    return items.slice(0, limit).map((it) => ({ ...it }));
  }
  const items = [];
  let start;
  do {
    const out = await ddb().send(new QueryCommand({
      TableName: APP_TABLE(),
      KeyConditionExpression: "u = :u AND sk BETWEEN :lo AND :hi",
      ExpressionAttributeValues: { ":u": u, ":lo": lo, ":hi": hi },
      ScanIndexForward: !desc, ExclusiveStartKey: start, Limit: Math.min(limit - items.length, 500),
    }));
    for (const it of out.Items || []) if (memAlive(it)) items.push(it);
    start = out.LastEvaluatedKey;
  } while (start && items.length < limit);
  return items;
}

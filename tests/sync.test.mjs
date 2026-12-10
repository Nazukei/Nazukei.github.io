import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {copy,migrate} from "../app/data.mjs";
import {SyncClient,syncPayload} from "../app/sync.mjs";
import {OLD} from "./fixture.mjs";

const A = "00000000-0000-4000-8000-000000000001";
const B = "00000000-0000-4000-8000-000000000002";
const configuredUrl = "https://formation.invalid";
const configuredKey = "sb_publishable_fictif";
const payload = syncPayload(migrate(OLD));

test("schéma PostgreSQL, RLS en lecture/écriture et contrôle des révisions",async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as 'select nullif(current_setting(''app.fixture_user'', true), '''')::uuid';
      grant usage on schema auth to authenticated;
      insert into auth.users values ('${A}'), ('${B}');
    `);
    await db.exec(await readFile(new URL("../sync/schema.sql",import.meta.url),"utf8"));
    await db.exec(await readFile(new URL("../sync/schema.sql",import.meta.url),"utf8"));
    const as = async (id) => {
      await db.exec("reset role");
      await db.query("select set_config('app.fixture_user',$1,false)",[id]);
      await db.exec("set role authenticated");
    };
    const insert = (user,rev = 1) => db.query(
      "insert into public.training_snapshots(user_id,revision,payload) values ($1,$2,$3)",
      [user,rev,payload]);
    const read = () => db.query("select user_id,revision from public.training_snapshots order by user_id");
    await as(A);
    await assert.rejects(() => insert(A,2),/Initial revision/);
    await assert.rejects(() => insert(B),/row-level security/);
    await insert(A);
    assert.deepEqual((await read()).rows,[{user_id:A,revision:1}]);
    await assert.rejects(() => db.query("update public.training_snapshots set revision=3 where user_id=$1",[A]),/Invalid revision/);
    assert.equal((await db.query("update public.training_snapshots set revision=2 where user_id=$1 and revision=1",[A])).affectedRows,1);
    assert.equal((await db.query("update public.training_snapshots set revision=2 where user_id=$1 and revision=1",[A])).affectedRows,0);
    await as(B);
    assert.deepEqual((await read()).rows,[]);
    assert.equal((await db.query("update public.training_snapshots set revision=3 where user_id=$1",[A])).affectedRows,0);
    assert.equal((await db.query("delete from public.training_snapshots where user_id=$1",[A])).affectedRows,0);
    await insert(B);
    assert.deepEqual((await read()).rows,[{user_id:B,revision:1}]);
    await db.exec("reset role; set role anon");
    await assert.rejects(read,/permission denied/);
    await as(A);
    assert.equal((await db.query("delete from public.training_snapshots where user_id=$1",[A])).affectedRows,1);
    assert.deepEqual((await read()).rows,[]);
  } finally { await db.close(); }
});

function storage() {
  const values = new Map();
  return {getItem:(key) => values.get(key) ?? null,setItem:(key,v) => values.set(key,v),removeItem:(key) => values.delete(key)};
}

function fakeServer() {
  let row, offline = false, loseUpdate = false, changes = 0;
  const json = (body,status = 200) => Response.json(body,{status});
  return {
    online:(value) => { offline = !value; },
    loseNextUpdate:() => { loseUpdate = true; },
    revision:() => row?.revision,
    changes:() => changes,
    fetch:async (url,{method,headers,body}) => {
      if (offline) throw Error("offline");
      const path = new URL(url);
      if (path.pathname.endsWith("/verify")) return json({user:{id:A},access_token:"fixture-access",refresh_token:"fixture-refresh",expires_in:3600});
      if (path.pathname.endsWith("/logout")) return json({});
      if (headers.Authorization !== "Bearer fixture-access") return json({},401);
      if (method === "GET") return json(row ? [row] : []);
      if (method === "DELETE") { row = undefined; return json(null); }
      const updated = JSON.parse(body);
      if (loseUpdate) {
        loseUpdate = false;
        row.revision++;
        row.payload.profiles[1].name = "Profil fictif B ailleurs";
      }
      if (method === "PATCH" && path.searchParams.get("revision") !== "eq." + row?.revision) return json([]);
      if (method === "POST" && row) return json({},409);
      changes++;
      row = {...updated,updated_at:"2026-12-09T14:00:00Z"};
      return json([row]);
    },
  };
}

function device(server, initial) {
  let state = migrate(initial);
  const local = storage();
  const client = new SyncClient(local,() => state,(next) => { state = next; },() => {},server.fetch);
  client.configure(configuredUrl,configuredKey);
  return {client,get state() { return state; }};
}

test("deux appareils simulés, mode hors ligne, CAS et conflit conservé", async () => {
  const server = fakeServer();
  const first = device(server,copy(OLD));
  const second = device(server,{profiles:[]});
  await first.client.verify("exemple@example.invalid","000000");
  await second.client.verify("exemple@example.invalid","000000");
  assert.equal(first.state.profiles[0].history.length,2);
  assert.equal(second.state.profiles[0].history.length,2);
  assert.equal(server.revision(),1);
  first.state.profiles[0].history[0].note = "Note fictive A";
  second.state.profiles[0].history[0].note = "Note fictive B";
  server.online(false);
  await assert.rejects(() => first.client.sync(),/offline/);
  assert.equal(first.state.profiles[0].history[0].note,"Note fictive A");
  server.online(true);
  await first.client.sync();
  server.loseNextUpdate();
  await second.client.sync();
  assert.equal(second.state.profiles[0].history.length,2);
  assert.equal(second.state.profiles[0].history[0].note,"Note fictive B");
  assert.equal(second.state.profiles[1].name,"Profil fictif B ailleurs");
  assert.equal(second.state.conflicts.length,1);
  assert.equal(second.state.conflicts[0].remote,"Note fictive A");
  await first.client.sync();
  assert.equal(first.state.conflicts.length,1);
  const changes = server.changes();
  await first.client.sync();
  assert.equal(server.changes(),changes);
});

test("clé administrateur refusée, et suppression distante sans recréation depuis un appareil déjà synchronisé",async () => {
  const server = fakeServer();
  const first = device(server,OLD);
  const second = device(server,{profiles:[]});
  assert.throws(() => first.client.configure(configuredUrl,"sb_secret_faux"),/clé publique/);
  await first.client.verify("exemple@example.invalid","000000");
  await second.client.verify("exemple@example.invalid","000000");
  await first.client.removeRemote();
  assert.equal(first.client.session,null);
  assert.equal(first.state.profiles.length,2);
  await assert.rejects(() => second.client.sync(),/supprimée/);
  assert.equal(server.revision(),undefined);
});

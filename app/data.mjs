import {hybridProgram, isHybrid, movementId, repsPat, targetSets} from "./training.mjs";

export const LEGACY = "suivi-muscu-v1";
export const KEY = "suivi-muscu-v2";
export const ORIGINAL = KEY + ":original";
export const LEGACY_PROGRAM = "programme-historique";
export const uid = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
export const copy = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const plain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const validId = (id) => typeof id === "string" && id.length > 0;
const unsafe = new Set(["__proto__", "constructor", "prototype"]);

export function parseJSON(raw) {
  return JSON.parse(raw, (key, value) => {
    if (unsafe.has(key)) throw new Error("Clé JSON réservée");
    return value;
  });
}

function requireShape(condition) {
  if (!condition) throw new Error("Structure ou identifiants de sauvegarde invalides.");
}

function records(items, validate) {
  requireShape(Array.isArray(items));
  const ids = new Set();
  for (const item of items) {
    requireShape(plain(item) && validId(item.id) && !ids.has(item.id));
    ids.add(item.id);
    validate?.(item);
  }
}

function validateSessions(items) {
  records(items, (session) => {
    requireShape(typeof session.name === "string");
    records(session.exercises, (ex) => requireShape(typeof ex.name === "string"));
  });
}

function validSet(x) {
  const numeric = (n) => n === "" || n == null || (["number","string"].includes(typeof n) && Number.isFinite(+n));
  requireShape(plain(x) && numeric(x.w) && numeric(x.r));
}

function validateProfile(p, version) {
  requireShape(typeof p.name === "string");
  records(p.history, (entry) => {
    requireShape(Number.isFinite(entry.date) && Array.isArray(entry.items));
    for (const it of entry.items) {
      requireShape(plain(it) && typeof it.name === "string" && Array.isArray(it.sets));
      it.sets.forEach(validSet);
    }
  });
  if (version === 1) return validateSessions(p.sessions);
  records(p.programs, (program) => {
    requireShape(typeof program.name === "string" && ["rotation", "calendar"].includes(program.mode));
    validateSessions(program.sessions);
    records(program.events ?? []);
  });
  records(p.runs, (run) => requireShape(Number.isFinite(run.date) && Number.isFinite(run.seconds)));
  requireShape(plain(p.drafts) && plain(p.runDrafts));
  for (const draft of Object.values(p.drafts)) {
    requireShape(plain(draft) && validId(draft.id) && Array.isArray(draft.items));
    records(draft.items, (item) => {
      requireShape(typeof item.name === "string");
      records(item.sets, validSet);
    });
  }
  for (const run of Object.values(p.runDrafts)) {
    requireShape(plain(run) && validId(run.id) && plain(run.fields) && plain(run.config)
      && Array.isArray(run.phases) && run.phases.every((phase) => plain(phase) && Number.isFinite(phase.seconds)));
  }
}

export function migrate(input) {
  requireShape(plain(input));
  const version = input.schemaVersion ?? 1;
  if (version !== 1 && version !== 2) throw new Error("Version de sauvegarde non prise en charge.");
  records(input.profiles, (p) => validateProfile(p, version));
  const state = copy(input);
  state.schemaVersion = 2;
  for (const p of state.profiles) {
    p.settings ??= {};
    p.settings.autoChrono ??= true;
    p.settings.step ??= 2.5;
    p.settings.rest ??= 90;
    p.settings.theme ??= "auto";
    p.settings.restSound ??= true;
    p.settings.restVibration ??= true;
    p.settings.runVoice ??= true;
    p.settings.runSound ??= true;
    p.settings.runVibration ??= true;
    if (!p.brands?.length) p.brands = ["Matrix", "Technogym"];
    requireShape(Array.isArray(p.brands) && p.brands.every((b) => typeof b === "string"));
    if (!p.brands.includes(p.lastBrand)) p.lastBrand = p.brands[0];
    p.setups ??= {};
    p.goals ??= {};
    p.aliases ??= {};
    p.drafts ??= {};
    p.runDrafts ??= {};
    p.runs ??= [];
    if (version === 1) {
      p.programs = [{
        id:LEGACY_PROGRAM, name:"Programme historique", mode:"rotation", sessions:p.sessions,
        rotation:p.rotation ?? 0, events:[], adjustments:{}, weeks:{},
      }, hybridProgram()];
      p.activeProgram = LEGACY_PROGRAM;
      delete p.sessions;
      delete p.rotation;
      for (const program of p.programs) {
        for (const s of program.sessions) {
          for (const ex of s.exercises) {
            ex.movementId ??= movementId(ex.name);
            if (program.id !== LEGACY_PROGRAM) continue;
            // Keep the historical weight in the model. Its original brand is unknown, so it
            // cannot be proposed until the user assigns a weight to a specific brand.
            if (ex.reps != null && typeof ex.reps === "string") {
              const old = ex.reps.split(/[^0-9]+/).filter(Boolean);
              if (old.length > 1 && !ex.reps.includes(",")) {
                ex.legacyReps = ex.reps;
                ex.reps = old.join(",");
              }
            }
          }
        }
      }
      for (const h of p.history) {
        h.programId ??= LEGACY_PROGRAM;
        for (const it of h.items) it.movementId ??= movementId(it.name);
      }
    }
    const available = p.programs.find((prog) => prog.id === p.activeProgram && !prog.archived)
      ?? p.programs.find((prog) => !prog.archived);
    requireShape(Boolean(available));
    p.activeProgram = available.id;
  }
  if (!state.profiles.some((p) => p.id === state.active)) state.active = state.profiles[0]?.id ?? null;
  state.conflicts ??= [];
  return state;
}

export function newProfile(name) {
  return migrate({profiles:[{
    id:uid(), name, sessions:[], rotation:0, history:[], days:Array(7).fill(true),
  }]}).profiles[0];
}

export function readState(storage) {
  const raw = storage.getItem(KEY);
  if (raw !== null) return {state:migrate(parseJSON(raw)), raw};
  const old = storage.getItem(LEGACY);
  if (old === null) return {state:migrate({profiles:[], active:null}), raw:null};
  const state = migrate(parseJSON(old));
  if (storage.getItem(ORIGINAL) === null) storage.setItem(ORIGINAL, old);
  const serialized = JSON.stringify(state);
  storage.setItem(KEY, serialized);
  return {state, raw:serialized};
}

export const programFor = (p) => p.programs.find((program) => program.id === p.activeProgram);
export const allSessions = (p) => p.programs.flatMap((program) => program.sessions);
export const setupKey = (brand, name) => brand + "§" + name;
export const draftKey = (programId, sessionId, brand, occurrence = "") => JSON.stringify([programId, sessionId, brand, occurrence]);
export const goalKey = (ex, brand) => JSON.stringify([ex.id, ex.movementId ?? movementId(ex.name), brand]);

export function resolveMovement(profile, id) {
  const visited = new Set();
  while (profile.aliases[id] && !visited.has(id)) {
    visited.add(id);
    id = profile.aliases[id];
  }
  return id;
}

export function lastPerf(p, ex, brand, excludeId) {
  const requested = resolveMovement(p, ex.movementId ?? movementId(ex.name));
  let last = null;
  for (const h of p.history) {
    if (h.brand !== brand || h.id === excludeId || (last && last.date > h.date)) continue;
    const it = h.items.find((item) => item.sets.length && resolveMovement(p, item.movementId ?? movementId(item.name)) === requested);
    if (it) last = {it, date:h.date, brand, id:h.id};
  }
  return last;
}

export function goalFor(profile, exercise, brand) {
  return {...exercise, weight:null, ...(profile.goals[goalKey(exercise, brand)] ?? {})};
}

export function newSet(goal, index, history, suggestHistory = false) {
  const pattern = repsPat(goal);
  return {
    id:uid(), w:"", r:"", rir:"", drop:false, done:false,
    suggestedW:goal.weight ?? (suggestHistory ? history?.w : null) ?? "",
    suggestedR:(pattern[index] ?? pattern[0])?.min ?? "",
  };
}

export function makeItem(p, ex, brand, program, light = false) {
  const goal = goalFor(p, ex, brand);
  const last = lastPerf(p, ex, brand)?.it.sets.filter((set) => !set.drop);
  const count = light ? Math.max(1, targetSets(goal) - 1) : targetSets(goal);
  return {
    id:uid(), templateId:ex.id, movementId:ex.movementId ?? movementId(ex.name),
    name:ex.name, note:"", technique:"", link:!!ex.link, pains:[],
    setup:goal.setup ?? p.setups[setupKey(brand, ex.name)] ?? "",
    sets:Array.from({length:count}, (_, index) => newSet(goal, index, last?.[index], !isHybrid(program))),
  };
}

export function makeDraft(profile, program, session, brand, entry, short = false) {
  const exercises = short ? session.exercises.slice(0, 3) : session.exercises;
  return {
    id:uid(), sessionId:session.id, programId:program.id, eventId:entry?.id ?? null,
    brand, note:"", startedAt:Date.now(), pains:[], short, light:Boolean(entry?.light),
    items:exercises.map((ex) => makeItem(profile, ex, brand, program, entry?.light)),
  };
}

export function progression(item, goal) {
  if (!item || item.technique !== "good" || item.pains?.some((pain) => +pain.level > 0)) return null;
  const sets = item.sets.filter((set) => !set.drop);
  const pattern = repsPat(goal);
  if (!pattern.length || sets.length < targetSets(goal)) return null;
  const expected = sets.slice(0, targetSets(goal));
  if (!sets.every((set) => set.done && set.rir !== "" && set.rir != null && +set.rir >= 2 && set.w !== "" && set.w != null)) return null;
  if (!expected.every((set, i) => +set.r >= (pattern[i] ?? pattern[0]).min)) return null;
  return expected.some((set, i) => +set.r < (pattern[i] ?? pattern[0]).max) ? "reps" : "weight";
}

export function finishStrength(profile, program, session, draft, now) {
  if (profile.history.some((entry) => entry.id === draft.id)) return null;
  const items = draft.items.map((it) => ({...it, sets:it.sets.filter((set) => set.done)}))
    .filter((it) => it.sets.length || it.note || it.setup || it.pains.length || it.technique);
  const partial = draft.short || draft.removed || !draft.items.length ||
    draft.items.some((it) => !it.sets.length || it.sets.some((set) => !set.drop && !set.done));
  const entry = {
    id:draft.id, date:now, startedAt:draft.startedAt, sessionId:session.id, sessionName:session.name,
    programId:program.id, eventId:draft.eventId, brand:draft.brand, note:draft.note, pains:draft.pains,
    items, minutes:Math.round(Math.max(0, now - draft.startedAt) / 60000), partial:Boolean(partial),
  };
  profile.history.push(entry);
  return entry;
}

export function equal(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => equal(value, b[i]));
  if (!plain(a) || !plain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => own(b, key) && equal(a[key], b[key]));
}

const keyed = (value) => Array.isArray(value) && value.every((item) => plain(item) && validId(item.id));

// Three-way merge retains both alternatives in the conflict list when edits overlap.
export function mergeStates(base, local, remote, conflictId = uid) {
  const conflicts = [];
  function merge(before, left, right, path) {
    if (equal(left, right) || equal(right, before)) return copy(left);
    if (equal(left, before)) return copy(right);
    if (plain(left) && plain(right) && (before === undefined || plain(before))) {
      return Object.fromEntries([...new Set([...Object.keys(left), ...Object.keys(right), ...Object.keys(before ?? {})])]
        .map((key) => [key, merge(before?.[key], left[key], right[key], path.concat(key))])
        .filter(([, value]) => value !== undefined));
    }
    if (keyed(left) && keyed(right) && (before === undefined || keyed(before))) {
      const maps = [before ?? [], left, right].map((list) => new Map(list.map((item) => [item.id, item])));
      const existing = (list) => list.filter((item) => maps[0].has(item.id) && maps[1].has(item.id) && maps[2].has(item.id)).map((item) => item.id);
      const baseOrder = existing(before ?? []), leftOrder = existing(left), rightOrder = existing(right);
      const remoteReordered = !equal(rightOrder, baseOrder);
      const localReordered = !equal(leftOrder, baseOrder);
      const order = remoteReordered && !localReordered ? [right, left] : [left, right];
      if (remoteReordered && localReordered && !equal(rightOrder, leftOrder)) {
        conflicts.push({id:conflictId(), path, order:true, local:left.map((x) => x.id), remote:right.map((x) => x.id)});
      }
      return [...new Set(order.flat().map((item) => item.id))]
        .map((id) => merge(maps[0].get(id), maps[1].get(id), maps[2].get(id), path.concat({id})))
        .filter((item) => item !== undefined);
    }
    conflicts.push({id:conflictId(), path, local:copy(left), remote:copy(right),
      localMissing:left === undefined, remoteMissing:right === undefined});
    return copy(left === undefined ? right : left);
  }
  const state = merge(base, local, remote, []);
  state.conflicts = [...(state.conflicts ?? []), ...conflicts];
  return {state, conflicts};
}

export function resolveConflict(state, conflict, side) {
  const path = conflict.path;
  const parent = path.slice(0, -1).reduce((node, key) => typeof key === "string" ? node?.[key] : node?.find((item) => item.id === key.id), state);
  const key = path.at(-1);
  if (parent) {
    const index = typeof key === "object" ? parent.findIndex((item) => item.id === key.id) : key;
    if (conflict.order) {
      const items = parent[index];
      const positions = new Map(conflict[side].map((id, i) => [id, i]));
      items?.sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
    } else if (conflict[side + "Missing"]) {
      if (typeof key === "string") delete parent[index];
      else if (index >= 0) parent.splice(index, 1);
    } else if (index === -1) parent.push(copy(conflict[side]));
    else parent[index] = copy(conflict[side]);
  }
  state.conflicts = state.conflicts.filter((item) => item.id !== conflict.id);
}

export function previewImport(state) {
  return state.profiles.map((profile) => {
    const dates = [...profile.history, ...profile.runs].map((entry) => entry.date).sort((a,b) => a-b);
    return {name:profile.name, strength:profile.history.length, running:profile.runs.length,
      programs:profile.programs.map((program) => program.name), first:dates[0], last:dates.at(-1)};
  });
}

import test from "node:test";
import assert from "node:assert/strict";
import {OLD} from "./fixture.mjs";
import {
  KEY, LEGACY, ORIGINAL, copy, draftKey, finishStrength, goalFor, goalKey, lastPerf, makeDraft,
  mergeStates, migrate, previewImport, progression, readState, resolveConflict,
} from "../app/data.mjs";
import {RACE, RUN_DEFAULTS, START, addDays, daysBetween, movementId, parseReps, phasesFor,
  planConflict, planEntries, repsPat, runConfig, targetSets, totalSeconds} from "../app/training.mjs";
import {advanceRun,changeRest,changeRun,restRemaining,runElapsed,startRest} from "../app/timers.mjs";

const memory = (values = []) => {
  const store = new Map(values);
  return {getItem:(key) => store.get(key) ?? null, setItem:(key,value) => store.set(key,value)};
};

test("migration idempotente et sauvegarde originale octet pour octet", () => {
  const raw = JSON.stringify(OLD,null,2);
  const local = memory([[LEGACY,raw]]);
  const first = readState(local);
  assert.equal(local.getItem(ORIGINAL),raw);
  assert.equal(local.getItem(LEGACY),raw);
  assert.equal(local.getItem(KEY),first.raw);
  assert.deepEqual(readState(local).state,first.state);
  assert.deepEqual(migrate(first.state),first.state);
  assert.equal(first.state.profiles.length,2);
  const a = first.state.profiles[0];
  assert.deepEqual(a.programs[0].sessions.map((s) => s.id),OLD.profiles[0].sessions.map((s) => s.id));
  assert.equal(a.programs[0].sessions[0].exercises[0].link,true);
  assert.deepEqual(a.history.map((h) => h.id),["historique-1","historique-2"]);
  assert.deepEqual(a.history[0].items[0].sets,OLD.profiles[0].history[0].items[0].sets);
  assert.deepEqual(a.setups,OLD.profiles[0].setups);
  assert.deepEqual(a.days,OLD.profiles[0].days);
  assert.equal(a.settings.rest,98);
});

test("une erreur de lecture ou d’écriture laisse le contenu brut en place", () => {
  const raw = "{ données tronquées";
  const local = memory([[KEY,raw],[LEGACY,JSON.stringify(OLD)]]);
  assert.throws(() => readState(local));
  assert.equal(local.getItem(KEY),raw);
  const full = memory([[LEGACY,JSON.stringify(OLD)]]);
  const write = full.setItem;
  full.setItem = (key,value) => { if (key === KEY) throw Error("quota"); write(key,value); };
  assert.throws(() => readState(full),/quota/);
  assert.equal(full.getItem(ORIGINAL),JSON.stringify(OLD));
  assert.equal(full.getItem(KEY),null);
});

test("objectifs par marque et aucune charge issue d’une autre marque", () => {
  const [p] = migrate(OLD).profiles;
  const prog = p.programs[0], s = prog.sessions[0], ex = s.exercises[0];
  p.goals[goalKey(ex,"Matrixx")] = {sets:3,reps:"8–12",rest:175};
  const a = makeDraft(p,prog,s,"Technogym");
  const b = makeDraft(p,prog,s,"Matrixx");
  assert.equal(a.items[0].sets.length,4);
  assert.equal(a.items[0].sets[0].suggestedW,42);
  assert.equal(a.items[0].sets[0].w,"");
  assert.equal(b.items[0].sets.length,3);
  assert.equal(b.items[0].sets[0].suggestedW,"");
  assert.equal(b.items[0].setup,"Siège fictif 2");
  assert.notEqual(draftKey(prog.id,s.id,a.brand),draftKey(prog.id,s.id,b.brand));
  assert.equal(goalFor(p,ex,"Matrixx").rest,175);
});

test("historique transversal, ancien nom exact et alias explicite", () => {
  const [p] = migrate(OLD).profiles;
  const move = {name:"Presse à cuisses"};
  assert.equal(lastPerf(p,move,"Technogym").id,"historique-1");
  assert.equal(lastPerf(p,{name:"Développé couché à la barre"},"Matrixx"),null);
  const alias = movementId("Presse inclinée identique");
  p.aliases[alias] = movementId(move.name);
  assert.equal(lastPerf(p,{movementId:alias},"Technogym").id,"historique-1");
  assert.equal(lastPerf(p,{movementId:alias},"Matrixx"),null);
});

test("plages, suites et objectifs fixes restent distincts", () => {
  assert.deepEqual(repsPat({reps:"8–12"}),[{min:8,max:12}]);
  assert.equal(parseReps("8 - 12, 9, 7–8"),"8–12,9,7–8");
  assert.deepEqual(repsPat({reps:"7,7,6,6"}).map((range) => range.min),[7,7,6,6]);
  assert.equal(targetSets({sets:6,reps:"8–12,10–11"}),2);
  assert.throws(() => parseReps("12–8"));
});

test("seules les séries validées sont enregistrées, une seule fois", () => {
  const [p] = migrate(OLD).profiles;
  const prog = p.programs[0], s = prog.sessions[0];
  const draft = makeDraft(p,prog,s,"Technogym");
  draft.items[0].sets[0] = {...draft.items[0].sets[0],done:true,r:7,w:47,rir:2};
  draft.note = "Saisie fictive";
  const result = finishStrength(p,prog,s,draft,Date.now());
  assert.equal(result.note,draft.note);
  assert.equal(result.items[0].sets.length,1);
  assert.equal(result.items[0].sets[0].rir,2);
  assert.equal(result.partial,true);
  assert.equal(finishStrength(p,prog,s,draft,Date.now()),null);
  assert.equal(p.history.length,3);
});

test("progression en répétitions, en charge et suspension en cas de douleur", () => {
  const item = {technique:"good",pains:[],sets:[{done:true,r:8,w:20,rir:2},{done:true,r:7,w:20,rir:3},{drop:true,r:4}]};
  const goal = {sets:2,reps:"8–10,7"};
  assert.equal(progression(item,goal),"reps");
  item.sets[0].r = 10;
  assert.equal(progression(item,goal),"weight");
  item.pains.push({level:2});
  assert.equal(progression(item,goal),null);
});

test("repos absolu, pause/reprise et expiration", () => {
  const original = startRest(115,1000);
  assert.equal(restRemaining(original,12000),104000);
  const paused = changeRest(original,"pause",12000);
  assert.equal(restRemaining(paused,901000),104000);
  const resumed = changeRest(paused,"resume",901000);
  const adjusted = changeRest(resumed,"adjust",901000,15);
  assert.equal(restRemaining(adjusted,901000),119000);
  assert.equal(changeRest(adjusted,"tick",1021000).state,"elapsed");
  assert.equal(changeRest(startRest(175,0),"restart",1000).end,176000);
});

test("fractionné absolu, pauses, sauts, extensions et arrêt partiel", () => {
  const phases = phasesFor({type:"Fractionné",warm:10,cool:8,count:4,work:3,recovery:2});
  const ready = {phases,status:"ready",index:0,elapsed:0};
  const run = changeRun(ready,"start",1000);
  const recovered = advanceRun(run,1000 + (10+3+2)*60000 + 23000);
  assert.equal(recovered.index,3);
  assert.equal(recovered.phases[3].interval,2);
  const paused = changeRun(recovered,"pause",924000);
  assert.equal(runElapsed(paused,6000000),923000);
  const resumed = changeRun(changeRun(paused,"extend",1000000),"resume",1200000);
  assert.equal(resumed.end-1200000,187000);
  const prev = changeRun(resumed,"prev",1201000);
  assert.equal(prev.phases[prev.index].name,"Récupération");
  assert.equal(changeRun(prev,"stop",1201100).status,"stopped");
  const opened = changeRun({status:"ready",phases:phasesFor({type:"Test 5 km",minutes:0,open:true})},"start",1000);
  assert.equal(runElapsed(opened,33000),32000);
});

test("16 semaines exactes et compétition le samedi", () => {
  const [,hybrid] = migrate(OLD).profiles[0].programs;
  const entries = planEntries(hybrid);
  assert.equal(entries.filter((x) => x.slot === "quality").length,16);
  assert.equal(entries.find((x) => x.race).date,RACE);
  assert.equal(new Date(RACE + "T12:00:00Z").getUTCDay(),6);
  assert.equal(entries.find((x) => x.week === 1 && x.slot === "quality").date,"2026-12-15");
  assert.equal(addDays(START,7*15),"2027-03-29");
  assert.equal(daysBetween(START,RACE),110);
  assert.equal(entries.filter((x) => x.week === 16 && x.slot === "legs").length,0);
  const expected = [[20,0,25],[20,0,25],[20,15,30],[20,20,30],[[5,1],20,35],[[6,1],25,35],[[5,2],25,40],
    [20,20,35],[[4,3],25,45],[[3,5],25,45],[[5,3],25,50],[20,20,40],[[3,6],25,55],[[3,8],25,60],
    [[2,10],25,[60,65]],[20,0,0]];
  for (const [i,specs] of expected.entries()) {
    for (const [j,slot] of ["quality","easy","long"].entries()) {
      const entry = entries.find((x) => x.week === i + 1 && x.slot === slot);
      assert.deepEqual(entry?.spec ?? 0,specs[j]);
    }
  }
  const config = runConfig(entries.find((x) => x.week === 9 && x.interval),RUN_DEFAULTS);
  assert.equal(totalSeconds(config),36*60);
  assert.equal(phasesFor(config).filter((x) => x.name === "Récupération").length,3);
});

test("reports, espacement, journées modifiées, répétition et volume réduit", () => {
  const [,prog] = migrate(OLD).profiles[0].programs;
  const entry = planEntries(prog).find((x) => x.id === "w5-quality");
  assert.equal(planConflict(prog,entry,"2027-01-13").slot,"legs");
  prog.adjustments[entry.id] = {date:"2027-01-11"};
  assert.equal(planEntries(prog).find((x) => x.id === entry.id).date,"2027-01-11");
  assert.equal(planEntries(prog).find((x) => x.id === entry.id + ":origine").status,"moved");
  prog.weeks[6] = {repeat:5,factor:0.6};
  assert.equal(runConfig(planEntries(prog).find((x) => x.id === "w6-quality"),RUN_DEFAULTS).count,3);
  prog.days.legs = 2;
  assert.equal(planEntries(prog).find((x) => x.id === "w5-legs").date,"2027-01-13");
});

test("export V2 et fusion de profils/versions sans doublonner l’historique", () => {
  const local = migrate(OLD);
  const remote = migrate(JSON.parse(JSON.stringify(local)));
  remote.profiles[0].history[0].note = "Note fictive fusionnée";
  const merged = mergeStates(undefined,local,remote).state;
  assert.equal(merged.profiles[0].history.length,2);
  assert.equal(merged.conflicts.length,1);
  resolveConflict(merged,merged.conflicts[0],"remote");
  assert.equal(merged.profiles[0].history[0].note,remote.profiles[0].history[0].note);
  assert.equal(previewImport(merged)[0].strength,2);
});

test("fusion à trois versions et suppression simultanée avec édition", () => {
  const base = migrate(OLD), local = copy(base), remote = copy(base);
  local.profiles[0].history[0].note = "Modification locale fictive";
  remote.profiles[0].history.splice(0,1);
  remote.profiles[1].name = "Profil fictif distant";
  const result = mergeStates(base,local,remote);
  assert.equal(result.state.profiles[1].name,"Profil fictif distant");
  assert.equal(result.conflicts.length,1);
  assert.equal(result.conflicts[0].remoteMissing,true);
  resolveConflict(result.state,result.conflicts[0],"remote");
  assert.equal(result.state.profiles[0].history.length,1);
});

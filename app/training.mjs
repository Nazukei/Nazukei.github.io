export const HYBRID = "hybride-10km-2027";
export const START = "2026-12-14";
export const RACE = "2027-04-03";
export const HYBRID_NAME = "Hybride — Musculation + 10 km — Avril 2027";

export const WEEK_PLAN = [
  [20, 0, 25], [20, 0, 25], [20, 15, 30], [20, 20, 30],
  [[5, 1], 20, 35], [[6, 1], 25, 35], [[5, 2], 25, 40], [20, 20, 35],
  [[4, 3], 25, 45], [[3, 5], 25, 45], [[5, 3], 25, 50], [20, 20, 40],
  [[3, 6], 25, 55], [[3, 8], 25, 60], [[2, 10], 25, [60, 65]], [20, 0, 0],
];

export const RUN_DEFAULTS = {
  warm: 10, cool: 8, recovery1: 1, recovery2: 2, recovery5: 2, recovery10: 3,
};
export const HYBRID_DAYS = {upperA: 0, quality: 1, legs: 3, upperB: 4, easy: 4, long: 6};
export const STATUS = {
  planned: "Prévue", done: "Réalisée", partial: "Partielle",
  moved: "Reportée", skipped: "Ignorée", missed: "Manquée", rest: "Repos",
};

export function isoDate(timestamp = Date.now()) {
  const d = new Date(timestamp);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

export function addDays(date, count) {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((Date.parse(to + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400000);
}

export function monday(date) {
  const offset = (new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7;
  return addDays(date, -offset);
}

export function movementId(name) {
  return "m:" + String(name).normalize("NFC").trim().toLocaleLowerCase("fr");
}

function hybridExercise(session, index, [name, sets, reps, alternatives = []]) {
  return {
    id: HYBRID + ":" + session + ":" + index,
    movementId: movementId(name), name, sets, reps,
    variants: alternatives.map((name) => ({name, movementId: movementId(name)})),
  };
}

export function hybridProgram() {
  const templates = {
    upperA: ["Haut du corps A", [
      ["Développé couché à la barre", 3, "8–10", ["Chest press"]],
      ["Rowing barre", 3, "8–10", ["Rowing machine"]],
      ["Élévations latérales", 2, "12–20"], ["Curl barre EZ", 2, "10–15"],
      ["Extension triceps à la poulie haute", 2, "10–15"],
    ]],
    legs: ["Jambes", [
      ["Presse à cuisses", 3, "6–10"], ["Leg curl assis", 3, "8–12"],
      ["Hip thrust", 2, "8–12", ["Pont fessier", "Extension de hanche à la poulie"]],
      ["Leg extension", 2, "8–12"], ["Mollets presse", 3, "10–15"], ["Mollets assis", 2, "12–20"],
    ]],
    upperB: ["Haut du corps B", [
      ["Chest press", 3, "8–12", ["Développé haltères prise neutre"]],
      ["Tirage vertical prise confortable", 3, "8–12"], ["Tirage horizontal à la poulie", 2, "8–12"],
      ["Oiseau (élévations postérieures)", 2, "12–15"], ["Curl marteau", 2, "10–15"],
      ["Extension triceps à la poulie haute", 2, "10–15"],
    ]],
  };
  return {
    id: HYBRID, template: HYBRID, name: HYBRID_NAME, mode: "calendar", rotation: 0,
    days: {...HYBRID_DAYS}, start: START,
    sessions: Object.entries(templates).map(([slot, [name, exercises]]) => ({
      id: HYBRID + ":" + slot, slot, name,
      exercises: exercises.map((exercise, index) => hybridExercise(slot, index, exercise)),
    })),
    adjustments: {}, weeks: {}, events: [],
  };
}

export function isHybrid(program) {
  return program.template === HYBRID;
}

export function repsPat(ex) {
  const values = String(ex.reps ?? "").trim().split(/[,;·]+|\s+(?=\d+(?:\s|$))/);
  return values.flatMap((value) => {
    const m = value.trim().match(/^(\d+)(?:\s*[-–—]\s*(\d+))?$/);
    if (!m) return [];
    const min = +m[1], max = +(m[2] ?? min);
    return min > 0 && max >= min ? [{min, max}] : [];
  });
}

export function parseReps(value) {
  if (!value.trim()) return null;
  const tokens = value.trim().replace(/\s*[-–—]\s*/g, "–").split(/\s*[,;·]\s*|\s+/);
  const pattern = repsPat({reps: tokens.join(",")});
  if (tokens.length !== pattern.length) throw new Error("Indiquez un nombre, une plage (8–12) ou une suite (7,7,6,6).");
  return pattern.map(({min, max}) => min === max ? min : min + "–" + max).join(",");
}

export function targetSets(ex) {
  const pattern = repsPat(ex);
  return pattern.length > 1 ? pattern.length : Math.min(100, Math.max(1, Math.trunc(+ex.sets) || 3));
}

export function targetLabel(ex) {
  const pattern = repsPat(ex).map(({min, max}) => min === max ? min : min + "–" + max);
  return pattern.length > 1 ? pattern.join(" · ") + " reps" : targetSets(ex) + " × " + (pattern[0] ?? "—");
}

export function planEntries(program) {
  const entries = [];
  if (isHybrid(program)) {
    const days = {...HYBRID_DAYS, ...program.days};
    WEEK_PLAN.forEach((week, n) => {
      const weekStart = addDays(START, 7 * n);
      const last = n === 15;
      const change = last ? {} : program.weeks?.[n + 1] ?? {};
      const source = change.repeat ? WEEK_PLAN[change.repeat - 1] ?? week : week;
      const factor = change.factor ?? 1;
      const strength = (slot, day, extra = {}) => {
        const session = program.sessions.find((s) => s.slot === slot);
        if (session) push(slot + (extra.optional ? "-optional" : ""), day, {kind:"strength", sessionId:session.id, label:session.name, ...extra});
      };
      const run = (slot, day, label, spec, extra = {}) => {
        if (spec) push(slot, day, {kind:"run", label, spec, factor, ...extra});
      };
      function push(slot, day, entry) {
        entries.push({id:"w" + (n + 1) + "-" + slot, slot, week:n + 1, date:addDays(weekStart, day), ...entry});
      }
      if (last) {
        strength("upperA", 0, {light:true});
        run("quality", 1, "Footing facile", 20);
        strength("upperB", 2, {light:true, optional:true});
        run("optional", 3, "Footing facultatif", 15, {optional:true});
        push("race", 5, {kind:"run", label:"Compétition 10 km", race:true});
        push("recovery", 6, {kind:"rest", label:"Récupération"});
      } else {
        strength("upperA", days.upperA);
        strength("legs", days.legs);
        strength("upperB", days.upperB, {shortOption: Boolean(source[1])});
        run("quality", days.quality, Array.isArray(source[0]) ? "Fractionné" : "Footing facile", source[0], {interval:Array.isArray(source[0])});
        run("easy", days.easy, "Footing facile", source[1]);
        run("long", days.long, "Sortie longue", source[2], {long:true});
      }
      // Rest days follow the chosen schedule, including the Friday rest before the race.
      for (let d=0; d<7; d++) {
        const date = addDays(weekStart, d);
        if (!entries.some((entry) => entry.date === date && !entry.optional)) push("rest-" + d, d, {kind:"rest", label:"Repos"});
      }
    });
  }
  for (const event of program.events ?? []) {
    if (event.kind === "run" && event.preparatory) {
      entries.push(event);
      continue;
    }
    const session = program.sessions.find((s) => s.id === event.sessionId);
    if (session) entries.push({...event, kind:"strength", label:session.name});
  }
  return entries.flatMap((entry) => {
    const adjustment = program.adjustments?.[entry.id] ?? {};
    const date = adjustment.date ?? entry.date;
    const originalDate = adjustment.origin ?? entry.date;
    const updated = {...entry, ...adjustment, date, originalDate};
    return date === originalDate || (adjustment.fixed && !adjustment.origin) ? [updated] : [
      {...entry, date:originalDate, id:entry.id + ":origine", status:"moved", movedTo:date}, updated,
    ];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export function runConfig(entry, settings = RUN_DEFAULTS) {
  const factor = entry.factor ?? 1;
  if (entry.race) return {type:"Compétition 10 km", minutes:0, open:true};
  if (entry.interval) {
    const [count, work] = entry.spec;
    return {
      type:"Fractionné", count:Math.max(1, Math.floor(count * factor)), work,
      recovery: settings[work === 1 ? "recovery1" : work <= 3 ? "recovery2" : work <= 8 ? "recovery5" : "recovery10"],
      warm:settings.warm, cool:settings.cool,
    };
  }
  const [min, max] = Array.isArray(entry.spec) ? entry.spec : [entry.spec ?? 20, entry.spec ?? 20];
  return {type:entry.long ? "Sortie longue" : "Footing facile", minutes:Math.round(min * factor), max:Math.round(max * factor)};
}

export function phasesFor(config) {
  const phase = (name, minutes, intensity, extra) => ({name, seconds:Math.round(minutes * 60), intensity, ...extra});
  if (!config.count) return [phase(config.type === "Compétition 10 km" ? "Compétition" : "Course facile", config.minutes, config.open ? "À l’effort prévu" : "3–4 / 10 · conversation possible", {open:config.open})];
  const phases = [phase("Échauffement", config.warm, "3–4 / 10")];
  const intensity = config.work <= 2 ? "7–8 / 10 · sans sprint maximal" : "6–7 / 10";
  for (let i=1;i<=config.count;i++) {
    phases.push(phase("Effort rapide", config.work, intensity, {interval:i, count:config.count}));
    if (i !== config.count) phases.push(phase("Récupération", config.recovery, "3–4 / 10", {interval:i, count:config.count}));
  }
  phases.push(phase("Retour au calme", config.cool, "3–4 / 10"));
  return phases.filter((p) => p.seconds > 0);
}

export function totalSeconds(config) {
  return phasesFor(config).reduce((total, phase) => total + phase.seconds, 0);
}

export function planConflict(program, entry, date) {
  const hard = (e) => e.slot === "legs" || e.interval || e.long || e.race;
  return hard(entry) && planEntries(program).find((e) => e.id !== entry.id && hard(e) &&
    !["moved", "skipped"].includes(e.status) && Math.abs(daysBetween(date, e.date)) < 2);
}

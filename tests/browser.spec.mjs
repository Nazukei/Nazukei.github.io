import {test, expect} from "@playwright/test";
import {OLD} from "./fixture.mjs";
import {KEY,LEGACY,LEGACY_PROGRAM,ORIGINAL,draftKey} from "../app/data.mjs";
import {HYBRID,phasesFor,planEntries} from "../app/training.mjs";

const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)),KEY);
const go = (page,label) => page.getByRole("navigation").getByRole("button",{name:label}).click();

async function seed(page) {
  await page.addInitScript(({key,fixture}) => {
    if (localStorage.getItem(key) === null) localStorage.setItem(key,JSON.stringify(fixture));
  },{key:LEGACY,fixture:OLD});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Ischio",exact:true})).toBeVisible();
}

function strength(page) {
  return page.locator("[data-exercise]").filter({has:page.getByRole("heading",{name:"Presse à cuisses",exact:true})});
}

async function start(page) {
  await page.getByRole("button",{name:"Démarrer la musculation",exact:true}).click();
  await expect(strength(page)).toBeVisible();
}

test("migration, récupération après fermeture, champs saisis et isolation de marque/profil",async ({page,context}) => {
  await seed(page);
  await start(page);
  const card = strength(page);
  await card.getByLabel("Charge série 1",{exact:true}).fill("45.5");
  await card.getByLabel("Répétitions série 1",{exact:true}).fill("8");
  await card.getByLabel("RIR série 1",{exact:true}).fill("4");
  await card.getByLabel("Réglages machine").fill("Siège test 6");
  await card.getByLabel("Ressenti sur cet exercice").fill("Ressenti fictif");
  const started = page.getByLabel("Début de séance");
  await started.fill("2026-12-09T14:00");
  await page.locator("#sNote").fill("Observation générale fictive");
  await card.locator("summary").filter({hasText:"Douleurs"}).click();
  await card.getByRole("button",{name:"+ Signaler une douleur"}).click();
  await card.getByLabel("Zone",{exact:true}).selectOption("Épaule droite");
  await card.getByLabel("Moment",{exact:true}).selectOption("Après");
  await card.getByLabel("Intensité (0–10)").fill("3");
  await card.getByRole("button",{name:"+ Série",exact:true}).click();
  await card.getByRole("button",{name:"+ Drop set",exact:true}).click();
  const handle = (dialog) => dialog.type() === "prompt" ? dialog.accept("Exercice fictif temporaire") : dialog.dismiss();
  page.on("dialog",handle);
  await page.getByRole("button",{name:"+ Ajouter un exercice à cette séance"}).click();
  page.off("dialog",handle);
  await expect(page.getByRole("heading",{name:"Exercice fictif temporaire"})).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key),ORIGINAL)).toBe(JSON.stringify(OLD));
  await page.reload();
  await expect(card.getByLabel("Charge série 1",{exact:true})).toHaveValue("45.5");
  await expect(card.getByLabel("Répétitions série 1",{exact:true})).toHaveValue("8");
  await expect(card.getByLabel("RIR série 1",{exact:true})).toHaveValue("4");
  await expect(card.getByLabel("Réglages machine")).toHaveValue("Siège test 6");
  await expect(card.getByLabel("Ressenti sur cet exercice")).toHaveValue("Ressenti fictif");
  await expect(started).toHaveValue("2026-12-09T14:00");
  await expect(page.locator("#sNote")).toHaveValue("Observation générale fictive");
  await expect(card.locator(".training-set[data-set]")).toHaveCount(6);
  await card.locator("summary").filter({hasText:"Douleurs"}).click();
  await expect(card.getByLabel("Intensité (0–10)")).toHaveValue("3");
  await expect(card.getByLabel("Zone",{exact:true})).toHaveValue("Épaule droite");
  await page.getByRole("button",{name:"Matrixx",exact:true}).click();
  await start(page);
  await expect(card.getByLabel("Charge série 1",{exact:true})).toHaveAttribute("placeholder","");
  await card.getByLabel("Charge série 1",{exact:true}).fill("88");
  await page.getByRole("button",{name:"Technogym",exact:true}).click();
  await expect(card.getByLabel("Charge série 1",{exact:true})).toHaveValue("45.5");
  await page.getByLabel("Programme actif").selectOption(HYBRID);
  await page.getByLabel("Programme actif").selectOption("programme-historique");
  await expect(page.locator("#sNote")).toHaveValue("Observation générale fictive");
  await page.getByLabel("Profil",{exact:true}).selectOption("profil-fictif-2");
  await expect(page.getByRole("heading",{name:"Ischio",exact:true})).toHaveCount(0);
  await page.getByLabel("Profil",{exact:true}).selectOption("profil-fictif-1");
  await page.close();
  const next = await context.newPage();
  await next.goto("/");
  await expect(next.locator("#sNote")).toHaveValue("Observation générale fictive");
  await expect(next.getByRole("heading",{name:"Exercice fictif temporaire"})).toBeVisible();
});

test("validation individuelle, superset, drop set, retrait et historique partiel sans doublon",async ({page}) => {
  await seed(page);
  await start(page);
  const card = strength(page);
  const second = page.locator("[data-exercise]").filter({has:page.getByRole("heading",{name:"Leg curl assis",exact:true})});
  await card.getByLabel("Charge série 1",{exact:true}).fill("45");
  await card.getByLabel("Répétitions série 1",{exact:true}).fill("7");
  await expect(page.locator("#fabLabel")).toHaveText("Repos");
  await card.getByRole("button",{name:"Valider la série 1",exact:true}).click();
  await expect(page.locator("#fabLabel")).toHaveText("Repos");
  await second.getByRole("button",{name:"Valider la série 1",exact:true}).click();
  await expect(page.locator("#fabLabel")).not.toHaveText("Repos");
  expect((await stored(page)).profiles[0].restClock.seconds).toBe(80);
  await second.getByRole("button",{name:"Annuler la validation de la série 1",exact:true}).click();
  await expect(second.getByRole("button",{name:"Valider la série 1",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Chronomètre de repos"}).click();
  await page.getByRole("button",{name:"Arrêter",exact:true}).click();
  await page.getByRole("button",{name:"Fermer",exact:true}).click();
  await second.getByRole("button",{name:"+ Drop set",exact:true}).click();
  await second.getByRole("button",{name:"Valider la série 2",exact:true}).click();
  await expect(page.locator("#fabLabel")).toHaveText("Repos");
  await second.getByLabel("Répétitions série ↳",{exact:true}).fill("7");
  await second.getByRole("button",{name:"Valider la série ↳",exact:true}).click();
  expect((await stored(page)).profiles[0].restClock.seconds).toBe(80);
  await card.getByRole("button",{name:"Supprimer la série 4",exact:true}).click();
  await page.locator("#sNote").fill("Fin partielle fictive");
  await page.getByRole("button",{name:"Terminer la séance",exact:true}).dblclick({force:true});
  await page.reload();
  const histories = (await stored(page)).profiles[0].history;
  expect(histories).toHaveLength(3);
  expect(histories[2].partial).toBe(true);
  expect(histories[2].note).toBe("Fin partielle fictive");
  expect(histories[2].items.map((it) => it.sets.length)).toEqual([1,2]);
  expect(histories[2].items[1].sets[1].drop).toBe(true);
});

test("objectifs différents par marque, ajout et suppression immédiats et reprise hors connexion",async ({page,context}) => {
  await seed(page);
  await start(page);
  const card = strength(page);
  await card.getByRole("button",{name:"Objectifs · Technogym"}).click();
  await page.getByLabel("Répétitions",{exact:true}).fill("5,5,4,4");
  await page.getByLabel("Charge cible (kg)").fill("61");
  await page.getByLabel("Repos (s)").fill("115");
  await page.getByRole("button",{name:"Enregistrer les objectifs"}).click();
  await expect(card.getByLabel("Charge série 1",{exact:true})).toHaveAttribute("placeholder","61");
  await page.getByRole("button",{name:"Matrixx",exact:true}).click();
  await start(page);
  await card.getByRole("button",{name:"Objectifs · Matrixx"}).click();
  await page.getByLabel("Séries",{exact:true}).fill("3");
  await page.getByLabel("Répétitions",{exact:true}).fill("8–10");
  await page.getByLabel("Repos (s)").fill("175");
  await page.getByRole("button",{name:"Enregistrer les objectifs"}).click();
  await expect(card.locator(".training-set[data-set]")).toHaveCount(3);
  await expect(card.getByLabel("Charge série 1",{exact:true})).toHaveAttribute("placeholder","");
  await expect(card.getByLabel("Répétitions série 1",{exact:true})).toHaveAttribute("placeholder","8");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  await card.getByLabel("Charge série 1",{exact:true}).fill("42");
  await page.reload();
  await expect(card.getByLabel("Charge série 1",{exact:true})).toHaveValue("42");
  await expect(card.locator(".training-set[data-set]")).toHaveCount(3);
});

test("raccourcis 115 et 175, pause et reprise, expiration après suspension",async ({page}) => {
  await seed(page);
  await page.clock.install({time:new Date("2026-12-09T15:00:00")});
  await page.getByRole("button",{name:"Repos 115 secondes"}).click();
  expect((await stored(page)).profiles[0].restClock.seconds).toBe(115);
  await page.getByRole("button",{name:"Repos 175 secondes"}).click();
  expect((await stored(page)).profiles[0].restClock.seconds).toBe(175);
  await page.getByRole("button",{name:"Chronomètre de repos"}).click();
  await page.getByRole("button",{name:"Pause",exact:true}).click();
  const paused = (await stored(page)).profiles[0].restClock;
  expect(paused.state).toBe("paused");
  await page.clock.fastForward(20000);
  await page.reload();
  await expect(page.locator("#fabLabel")).toContainText("Pause");
  await page.getByRole("button",{name:"Chronomètre de repos"}).click();
  await page.getByRole("button",{name:"+15 s"}).click();
  const extended = (await stored(page)).profiles[0].restClock;
  expect(extended.remaining - paused.remaining).toBe(15000);
  await page.getByRole("button",{name:"Reprendre",exact:true}).click();
  await page.clock.fastForward(210000);
  await expect(page.locator("#fabLabel")).toHaveText("0:00 · Terminé");
});

test("agenda 16 semaines, report, course avec reprise de phase et sauvegarde",async ({page}) => {
  await page.clock.install({time:new Date("2027-01-12T12:00:00")});
  await seed(page);
  await page.getByLabel("Programme actif").selectOption(HYBRID);
  await go(page,"Agenda");
  await page.getByLabel("Semaine de préparation").selectOption("2027-03-29");
  await expect(page.locator(".agenda-forecast").filter({hasText:"Compétition 10 km"})).toContainText("sam. 3 avr. 2027");
  await expect(page.locator(".agenda-forecast").getByText("Jambes",{exact:true})).toHaveCount(0);
  await page.getByLabel("Semaine de préparation").selectOption("2027-01-11");
  const interval = page.locator(".agenda-entry").filter({hasText:"Fractionné"});
  await expect(interval).toContainText("27:00");
  await interval.getByRole("button",{name:"Replanifier"}).click();
  await page.getByLabel("Nouvelle date").fill("2027-01-12");
  await page.getByRole("button",{name:"Confirmer le report"}).click();
  await interval.getByRole("button",{name:"Ouvrir",exact:true}).click();
  const run = page.locator(".run-card");
  await run.getByRole("button",{name:"Démarrer la course",exact:true}).click();
  await expect(run.locator(".runner-phase")).toHaveText("Échauffement");
  await page.clock.fastForward(615000);
  await page.reload();
  await expect(run.locator(".runner-phase")).toHaveText("Effort rapide");
  await expect(run.locator(".runner-meta")).toContainText("Intervalle 1 / 5");
  await run.getByRole("button",{name:"Phase suivante"}).click();
  await expect(run.locator(".runner-phase")).toHaveText("Récupération");
  await run.getByRole("button",{name:"Phase précédente"}).click();
  await expect(run.locator(".runner-phase")).toHaveText("Effort rapide");
  await run.getByRole("button",{name:"Arrêter et préparer l’enregistrement"}).click();
  await run.getByLabel("Distance (km)").fill("2");
  await run.getByLabel("Temps de déplacement (min)").fill("9");
  await run.getByLabel("Effort perçu (0–10)").fill("7");
  await run.getByLabel("Observations de course").fill("Sortie fictive");
  await page.reload();
  const partial = page.getByRole("button",{name:"Reprendre · Fractionné"});
  if (await partial.count()) await partial.click();
  await expect(run.getByLabel("Observations de course")).toHaveValue("Sortie fictive");
  await run.getByRole("button",{name:"Enregistrer la sortie"}).click();
  const runs = (await stored(page)).profiles[0].runs;
  expect(runs).toHaveLength(1);
  expect(runs[0]).toMatchObject({partial:true,distance:2,moving:540,rpe:7,note:"Sortie fictive"});
  await go(page,"Progression");
  await expect(page.getByRole("heading",{name:"Records sur 5 km et 10 km"})).toBeVisible();
});

test("course programmée depuis la rotation et navigation jusqu’à la compétition",async ({page}) => {
  await page.clock.install({time:new Date("2027-01-12T12:00:00")});
  await seed(page);
  const upcoming = page.getByRole("region",{name:"Prochaine course programmée"});
  await expect(upcoming).toContainText("Fractionné · Aujourd’hui");
  await page.getByRole("button",{name:"Course programmée",exact:true}).click();
  const panel = page.getByRole("dialog",{name:"Course programmée"});
  const week = panel.getByLabel("Semaine de préparation");
  await expect(panel).toContainText("Semaine actuelle 5 sur 16");
  await expect(panel).toContainText("81 jours avant le 10 km");
  await expect(week).toHaveValue("2027-01-11");
  await expect(week.locator("option").filter({hasText:/^Semaine \d/})).toHaveCount(16);
  await week.selectOption("2027-03-22");
  await expect(panel.getByRole("article").filter({hasText:"Sortie longue"})).toContainText("60:00–65:00");
  await week.selectOption("2027-03-29");
  const race = panel.getByRole("article").filter({hasText:"Compétition 10 km"});
  await expect(race).toContainText("sam. 3 avr. 2027");
  await expect(race.getByRole("button",{name:"Reporter à aujourd’hui"})).toHaveCount(0);
  await race.getByRole("button",{name:"Ouvrir",exact:true}).click();
  const run = page.locator(".run-card");
  await expect(run).toContainText("Durée libre");
  await run.getByText("Données de la sortie",{exact:true}).click();
  await expect(run.getByLabel("Distance (km)")).toHaveValue("10");
  await page.getByRole("button",{name:"Course libre",exact:true}).click();
  await expect(run).toContainText("Course libre");
  await expect(run.getByLabel("Durée (min)",{exact:true})).toHaveValue("20");
  await expect(page.getByLabel("Programme actif")).toHaveValue(LEGACY_PROGRAM);
});

test("report individuel, choix explicite pour un ancien brouillon et sauvegarde des données V2",async ({page}) => {
  await page.clock.install({time:new Date("2027-01-13T12:00:00")});
  await seed(page);
  const key = draftKey(HYBRID,"run","","w5-quality");
  const oldConfig = {type:"Fractionné",count:2,work:6,recovery:3,warm:8,cool:4};
  const before = await stored(page);
  const profile = before.profiles[0];
  const hybrid = profile.programs.find((prog) => prog.id === HYBRID);
  profile.runDrafts[key] = {id:"ancien-fractionne",programId:HYBRID,eventId:"w5-quality",
    config:oldConfig,phases:phasesFor(oldConfig),status:"ready",index:0,since:null,end:null,
    elapsed:0,remaining:0,pains:[],fields:{date:"2027-01-12",surface:"Tapis",distance:"",duration:"",
      moving:"",hr:"",hrMax:"",rpe:"",note:"Note du brouillon V2"}};
  await page.evaluate(({storageKey,backup}) => localStorage.setItem(storageKey,JSON.stringify(backup)),{storageKey:KEY,backup:before});
  await page.reload();
  await page.getByRole("button",{name:"Course libre",exact:true}).click();
  const run = page.locator(".run-card");
  await run.getByLabel("Durée (min)",{exact:true}).fill("32");
  await page.getByRole("button",{name:"Course programmée",exact:true}).click();
  const panel = page.getByRole("dialog",{name:"Course programmée"});
  const interval = panel.getByRole("article").filter({hasText:"Fractionné"});
  await expect(interval).toContainText("Manquée");
  page.once("dialog",(dialog) => dialog.accept());
  await interval.getByRole("button",{name:"Reporter à aujourd’hui"}).click();
  await expect(run).toContainText("Les paramètres de ce brouillon diffèrent");
  await expect(run).toContainText("Effort rapide · 5 × 1:00 · 7–8 / 10");
  await expect(run.getByRole("button",{name:"Démarrer la course"})).toHaveCount(0);
  expect((await stored(page)).profiles[0].runDrafts[key].config).toEqual(oldConfig);
  await run.getByRole("button",{name:"Utiliser les paramètres du brouillon"}).click();
  await expect(run.getByLabel("Intervalles",{exact:true})).toHaveValue("2");
  await run.getByRole("button",{name:"Recharger les paramètres programmés"}).click();
  for (const [label,value] of [["Échauffement (min)","10"],["Intervalles","5"],["Effort (min)","1"],
    ["Récupération (min)","1"],["Retour au calme (min)","8"]]) {
    await expect(run.getByLabel(label,{exact:true})).toHaveValue(value);
  }
  await expect(run).toContainText("Durée totale · 27:00");
  await expect(run).toContainText("Retour au calme · 3–4 / 10");
  await run.getByText("Données de la sortie",{exact:true}).click();
  await expect(run.getByLabel("Observations de course")).toHaveValue("Note du brouillon V2");
  await expect(run.getByLabel("Terrain")).toHaveValue("Tapis");
  await expect(run.getByLabel("Date",{exact:true})).toHaveValue("2027-01-13");
  const after = await stored(page);
  const updated = after.profiles[0].programs.find((prog) => prog.id === HYBRID);
  expect(updated.adjustments).toEqual({"w5-quality":{date:"2027-01-13",origin:"2027-01-12"}});
  expect(planEntries(updated).filter((entry) => entry.week > 5)).toEqual(planEntries(hybrid).filter((entry) => entry.week > 5));
  expect(after.profiles[0].history).toEqual(profile.history);
  expect(after.profiles[1]).toEqual(before.profiles[1]);
  expect(after.profiles[0].runDrafts.libre.config.minutes).toBe(32);
  expect(await page.evaluate((storageKey) => localStorage.getItem(storageKey),ORIGINAL)).toBe(JSON.stringify(OLD));
  await page.reload();
  const upcoming = page.getByRole("region",{name:"Prochaine course programmée"});
  await expect(upcoming).toContainText("Fractionné · Aujourd’hui");
  await upcoming.getByRole("button",{name:"Voir dans le programme"}).click();
  await expect(interval).toContainText("Reportée du mar. 12 janv. 2027");
  await interval.getByRole("button",{name:"Ouvrir",exact:true}).click();
  await expect(run.getByLabel("Intervalles",{exact:true})).toHaveValue("5");
});

test("séance préparatoire indépendante du plan, petits écrans et enregistrement hors connexion",async ({page,context}) => {
  await page.setViewportSize({width:320,height:740});
  await page.clock.install({time:new Date("2026-12-11T12:00:00")});
  await seed(page);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await context.setOffline(true);
  const before = await stored(page);
  await page.getByRole("button",{name:"Course programmée",exact:true}).click();
  const panel = page.getByRole("dialog",{name:"Course programmée"});
  await expect(panel).toContainText("Début du programme le lun. 14 déc. 2026");
  await panel.getByRole("button",{name:"+ Ajouter une séance préparatoire"}).click();
  const form = page.getByRole("dialog",{name:"Ajouter une séance préparatoire"});
  const date = form.getByLabel("Date",{exact:true});
  await expect(date).toHaveAttribute("max","2026-12-13");
  await date.fill("2026-12-14");
  await form.getByRole("button",{name:"Ajouter au planning"}).click();
  await expect(form).toBeVisible();
  await date.fill("2026-12-11");
  await form.getByLabel("Type de sortie").selectOption("Fractionné");
  await form.getByLabel("Intervalles",{exact:true}).fill("3");
  await form.getByLabel("Effort (min)",{exact:true}).fill("1.5");
  await form.getByRole("button",{name:"Ajouter au planning"}).click();
  await expect(panel.getByLabel("Semaine de préparation")).toHaveValue("preparation");
  const entry = panel.getByRole("article").filter({hasText:"Fractionné"});
  await expect(entry).toContainText("3 × 1.5 min");
  expect(await panel.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(await panel.evaluate((node) => node.clientWidth));
  await page.reload();
  await expect(page.getByRole("region",{name:"Prochaine course programmée"})).toContainText("Séance préparatoire");
  await page.getByRole("button",{name:"Voir dans le programme"}).click();
  await entry.getByRole("button",{name:"Ouvrir",exact:true}).click();
  const run = page.locator(".run-card");
  await expect(run).toContainText("Course programmée · Séance préparatoire");
  await expect(run.getByLabel("Récupération (min)",{exact:true})).toHaveValue("2");
  await run.getByText("Données de la sortie",{exact:true}).click();
  await run.getByLabel("Durée réelle (min)").fill("25");
  await run.getByRole("button",{name:"Enregistrer la sortie"}).click();
  await expect(page.getByRole("region",{name:"Prochaine course programmée"})).toContainText("mar. 15 déc. 2026");
  const after = (await stored(page)).profiles[0];
  const hybrid = after.programs.find((prog) => prog.id === HYBRID);
  expect(after.activeProgram).toBe(LEGACY_PROGRAM);
  expect(after.runs).toMatchObject([{programId:HYBRID,eventId:hybrid.events[0].id,seconds:1500}]);
  expect(planEntries(hybrid).filter((item) => item.week)).toEqual(
    planEntries(before.profiles[0].programs.find((prog) => prog.id === HYBRID)));
});

test("export et import fichier/texte, confirmation, thèmes et dimensions",async ({page}) => {
  await seed(page);
  await go(page,"Réglages");
  await page.getByLabel("Thème").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark");
  await page.reload();
  await go(page,"Réglages");
  await expect(page.getByLabel("Thème")).toHaveValue("dark");
  await page.getByLabel("Thème").selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme","light");
  const download = page.waitForEvent("download");
  await page.getByRole("button",{name:"Exporter",exact:true}).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^suivi-sportif-.+\.json$/);
  await page.getByRole("button",{name:"Importer",exact:true}).click();
  await page.locator("input[type=file]").setInputFiles(await file.path());
  await expect(page.getByText("Aperçu de la sauvegarde",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Fusionner avec mes données"}).click();
  expect((await stored(page)).profiles[0].history).toHaveLength(2);
  await page.getByRole("button",{name:"Importer",exact:true}).click();
  await page.locator("#ijson").fill(JSON.stringify(OLD));
  await page.getByRole("button",{name:"Afficher l’aperçu"}).click();
  page.once("dialog",(dialog) => dialog.accept());
  await page.getByRole("button",{name:"Remplacer les données locales"}).click();
  expect(await page.evaluate((key) => Boolean(localStorage.getItem(key + ":avant-remplacement")),KEY)).toBe(true);
  expect((await stored(page)).profiles[0].programs[0].sessions).toHaveLength(5);
  for (const name of ["Aujourd’hui","Agenda","Historique","Progression","Réglages"]) {
    await go(page,name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  }
});

test("création, duplication et archivage d’un programme, ouverture et synchronisation locale des onglets",async ({page,context}) => {
  await seed(page);
  await start(page);
  await page.locator("#sNote").fill("Notes onglet A");
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.locator("#sNote")).toHaveValue("Notes onglet A");
  await other.locator("#sNote").fill("Notes onglet B");
  await expect(page.locator("#sNote")).toHaveValue("Notes onglet B");
  await other.close();
  await go(page,"Réglages");
  page.once("dialog",(dialog) => dialog.accept("Programme fictif C"));
  await page.getByRole("button",{name:"+ Nouveau programme"}).click();
  await page.getByLabel("Mode",{exact:true}).selectOption("calendar");
  await page.getByRole("button",{name:"Dupliquer",exact:true}).click();
  await expect(page.getByLabel("Nom du programme")).toHaveValue("Programme fictif C (copie)");
  page.once("dialog",(dialog) => dialog.accept());
  await page.getByRole("button",{name:"Archiver",exact:true}).click();
  const profile = (await stored(page)).profiles[0];
  expect(profile.programs.find((prog) => prog.name === "Programme fictif C (copie)")).toMatchObject({archived:true,mode:"calendar"});
  expect(profile.programs[0].sessions).toHaveLength(5);
  await go(page,"Aujourd’hui");
  await expect(page.locator("#sNote")).toHaveValue("Notes onglet B");
});

test("stockage illisible et petits écrans",async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.addInitScript((key) => { if (!localStorage.getItem(key)) localStorage.setItem(key,"{illisible"); },KEY);
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Sauvegarde locale à récupérer"})).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key),KEY)).toBe("{illisible");
  await page.getByRole("button",{name:"Importer une sauvegarde",exact:true}).click();
  await page.locator("#ijson").fill(JSON.stringify(OLD));
  await page.getByRole("button",{name:"Afficher l’aperçu"}).click();
  page.once("dialog",(dialog) => dialog.accept());
  await page.getByRole("button",{name:"Remplacer les données locales"}).click();
  await expect(page.getByRole("heading",{name:"Ischio",exact:true})).toBeVisible();
  await start(page);
  for (const name of ["Aujourd’hui","Agenda","Historique","Progression","Réglages"]) {
    await go(page,name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  }
});

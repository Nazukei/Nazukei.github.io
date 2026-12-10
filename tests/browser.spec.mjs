import {test, expect} from "@playwright/test";
import {OLD} from "./fixture.mjs";
import {KEY,LEGACY,ORIGINAL} from "../app/data.mjs";
import {HYBRID} from "../app/training.mjs";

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

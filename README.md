# Suivi Sportif V2

Application de musculation et de course pour navigateur mobile et ordinateur. Les données sont enregistrées dans le navigateur. La synchronisation sur un projet Supabase est facultative.

## Versions publiées

Le raccourci de l’écran d’accueil qui ouvre la racine du site charge la V2 à la même adresse. À la première ouverture en ligne, la V2 migre les données V1 présentes dans ce navigateur sur ce domaine. [Ouvrir Suivi Sportif V2](https://nazukei.github.io/)

La V1 est conservée à l’identique sous `/v1/` et utilise son stockage V1. Pour récupérer dans la V2 une séance saisie ensuite dans la V1, exportez-la depuis la V1 et fusionnez la sauvegarde dans la V2. [Ouvrir Suivi Muscu V1](https://nazukei.github.io/v1/)

## Démarrer

Sur GitHub Pages, l’application se lance depuis la racine du site. Aucun build ni compte ne sont nécessaires. Sur Android, ouvrez le site dans Chrome, puis choisissez **Installer l’application** ou **Ajouter à l’écran d’accueil**. Après une première ouverture réussie en ligne, l’application et ses ressources sont utilisables hors connexion.

Pour démarrer une copie de développement avec Node.js 22 ou supérieur, lancez `npm run serve` et ouvrez `http://127.0.0.1:4173`. Cette copie utilise son propre stockage. Testez-y avec une sauvegarde fictive.

## S’entraîner

- **Aujourd’hui** affiche la rotation active ou les séances prévues à la date du jour. Commencez la musculation ou la course d’un toucher. Les brouillons se retrouvent en revenant au profil, au programme, à la séance et à la marque concernés.
- **Musculation** distingue objectifs, dernière performance sur la même marque, propositions et séries validées. Touchez ✓ pour enregistrer une série et ↶ pour annuler. Une modification de la charge, des répétitions ou du RIR d’une série validée demande de la valider à nouveau. Les raccourcis 1:55 et 2:55 lancent directement le repos choisi.
- **Course** propose le footing, les sorties longues et le fractionné. Modifiez au besoin les durées avant le départ. La fiche de sortie permet de compléter ou de saisir manuellement une activité, même sans GPS. Les bips, la voix et les vibrations sont réglables séparément.
- **Course programmée**, à côté de **Course libre** dans **Aujourd’hui**, affiche la semaine actuelle et le compte à rebours du 10 km. Choisissez une des 16 semaines pour charger une séance ou la reporter à aujourd’hui. La prochaine course est aussi visible depuis la rotation historique. Les séances préparatoires s’ajoutent aux dates antérieures au début officiel du programme.
- **Agenda** conserve le calendrier des séances de musculation et affiche le planning prévisionnel du programme calendaire. Un report ne décale pas la suite de la préparation. Les sessions intenses sont signalées quand elles sont rapprochées.
- **Progression** regroupe les statistiques de course, les performances musculaires par mouvement et marque, et l’évolution des douleurs. Les records sont calculés sur la distance totale saisie pour la sortie, avec la durée réelle. L’estimation 10 km s’appuie sur un 5 km récent et utilise un intervalle indicatif.
- **Réglages** permet de choisir ou de dupliquer un programme, de personnaliser les marques, les objectifs, les variantes et les alias d’exercices, et d’exporter les données.

Le programme **Hybride — Musculation + 10 km — Avril 2027** débute le 14 décembre 2026 et se termine le week-end du 10 km du samedi 3 avril 2027. Le volume de course d’une semaine peut être réduit ou repris d’une semaine précédente. Les jours de la semaine de compétition restent fixes. La version courte du vendredi retient trois exercices et garde leurs repos habituels.

## Migration et restauration

1. Sur le même domaine et le même navigateur, la V2 lit `suivi-muscu-v1`, conserve sa copie brute sous `suivi-muscu-v2:original`, puis écrit l’état versionné sous `suivi-muscu-v2`. La clé V1 reste disponible. L’ordre de rotation, les historiques, les profils et les anciens réglages sont conservés.
2. Les anciennes charges cibles génériques sont conservées et visibles dans l’éditeur d’objectifs. Affectez-les à une marque si vous souhaitez les réutiliser. Seules des performances antérieures de la marque sélectionnée peuvent servir de propositions pour la rotation historique.
3. En cas d’erreur de lecture ou de quota au premier lancement, l’écran de récupération donne accès aux copies brutes. Exportez-les avant d’importer une copie. Les séances qui n’avaient encore jamais été écrites par la V1 ne peuvent pas être récupérées depuis son stockage local.
4. Dans **Réglages → Sauvegarde**, ouvrez **Importer**, sélectionnez un fichier ou collez le JSON, puis vérifiez l’aperçu. **Fusionner** rattache les enregistrements à leurs identifiants. Les versions incompatibles sont consultables dans **Modifications en conflit**. **Remplacer** demande confirmation et crée une copie locale exportable de l’état précédent.
5. Pour changer de navigateur ou d’appareil, exportez le JSON, transférez-le par un moyen privé et importez-le dans le nouveau navigateur. Gardez une copie séparée, car le navigateur peut effacer son stockage. Si un ancien onglet V1 était resté ouvert après la migration, exportez ses nouvelles entrées depuis cet onglet et fusionnez-les dans la V2.

Les exportations incluent les profils et les brouillons, sans les identifiants de connexion Supabase. Les données sont privées et ne doivent pas être ajoutées au dépôt.

## Synchronisation

Le [guide Supabase](sync/README.md) décrit le schéma, l’authentification par code e-mail, les tests de séparation des comptes, et l’export ou la suppression à distance.

## Tests

```sh
npm ci
npx playwright install chromium
npm test
npm run test:browser
```

Le runner accepte `TRAINING_CHROMIUM=/chemin/vers/chromium` pour utiliser Chromium installé. Les tests utilisent des profils fictifs et une instance PostgreSQL locale en mémoire. La préparation, les minuteries, la migration, la fusion des révisions et le refus des accès entre comptes sont couverts. Playwright vérifie notamment les saisies, la restauration après fermeture et rechargement, les séries et les reports, les deux marques, les thèmes et le fonctionnement hors connexion sur Android émulé et Chromium desktop.

Les sorties réelles, l’installation sur l’écran d’accueil, le son, les vibrations et la reprise après verrouillage restent à vérifier sur un téléphone physique. Le système peut suspendre les signaux en arrière-plan. Au retour, le navigateur recalcule la phase en fonction des échéances sans rejouer les anciennes annonces. Le module distant a été testé avec des réponses HTTP simulées ainsi qu’avec les politiques SQL exécutées localement. Un projet Supabase réel reste à configurer et à vérifier.

## Publier une mise à jour

Publiez la racine du dépôt sous HTTPS en conservant la même origine. Incrémentez l’identifiant du cache dans `sw.js` lors d’une publication qui modifie les ressources mises en cache. La nouvelle version est proposée après la séance. Le service worker nettoie uniquement ses anciens caches de ressources.

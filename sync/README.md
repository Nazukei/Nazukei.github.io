# Connecter Supabase

La V2 fonctionne avec les données locales dès l’installation. Activez cette option si vous souhaitez partager vos données entre plusieurs appareils.

## Configurer le projet

1. Créez un projet Supabase. Exécutez [schema.sql](schema.sql) dans l’éditeur SQL. Le script crée une table contenant une copie versionnée par compte et active la sécurité au niveau des lignes. La table est la seule ressource publique utilisée par l’application.
2. Activez l’authentification par e-mail. Dans le modèle **Magic Link**, incluez `{{ .Token }}` pour recevoir le code à saisir dans l’application. Configurez la livraison e-mail et les quotas selon les besoins du projet. Les inscriptions sont demandées via Supabase Auth et suivent les paramètres du projet.
3. Dans **Réglages → Synchronisation PC / smartphone**, enregistrez l’URL HTTPS du projet et sa clé cliente **Publishable** ou **anon**, puis saisissez l’adresse e-mail. Demandez un code et saisissez-le. La clé publique sert à identifier le projet. Un jeton Auth du compte autorise l’accès à sa propre ligne. Les clés serveur et `service_role` sont réservées au serveur.
4. Reprenez la configuration dans le second navigateur et connectez le même compte. Si ce navigateur contient déjà ses propres données, elles sont fusionnées. Avec des données locales et un navigateur déjà associé à un autre compte, utilisez un autre profil de navigateur. Déconnectez-vous après utilisation d’un appareil partagé et conservez vos exports en lieu sûr.

## Vérifier un projet réel avec des données fictives

- Avec le compte A, créez un profil fictif et synchronisez. Connectez A sur un second navigateur et vérifiez que le profil apparaît.
- Connectez B dans un profil de navigateur distinct. B doit recevoir uniquement ses propres profils. Vérifiez avec les rôles `anon` et `authenticated` que la lecture, l’insertion, la modification et la suppression sont soumises aux politiques livrées. Le test `tests/sync.test.mjs` exécute ces assertions sur PostgreSQL local.
- Passez hors connexion sur un appareil, modifiez un brouillon et ouvrez la même séance sur le second appareil. Au retour en ligne, vérifiez que les modifications disjointes sont réunies et que deux valeurs concurrentes restent disponibles dans **Modifications en conflit**.
- Testez l’export distant et sa suppression avec le compte fictif avant d’activer l’option pour votre historique sportif.

## Révisions et conflits

L’état local et la dernière révision échangée constituent la file persistante. L’application consulte la révision distante au retour en ligne, à la reprise de l’onglet et régulièrement au premier plan. La comparaison à trois versions rapproche les éléments munis d’identifiants. Des valeurs incompatibles sont conservées avec leur chemin et proposées à l’utilisateur. Le filtre de révision et le contrôle côté base garantissent qu’une écriture concurrente ne remplace pas une nouvelle révision.

**Exporter la copie distante** télécharge les données visibles par le compte. **Supprimer les données distantes** supprime sa ligne et déconnecte cet appareil, tout en conservant sa copie locale. Un autre appareil ayant déjà synchronisé la copie supprimée s’arrête en signalant l’absence de la révision. Une nouvelle connexion avec des données locales peut créer une nouvelle copie. Si Supabase conserve des sauvegardes du projet, leur rétention dépend des réglages du projet.

Les jetons Auth restent dans le stockage local du navigateur pour permettre la reconnexion. Ils sont retirés à la déconnexion et sont exclus des exports. La synchronisation n’est pas chiffrée de bout en bout. La confidentialité de la copie distante repose sur HTTPS, Supabase Auth, les politiques RLS et la protection du compte. Aucun projet, jeton ou historique réel n’est inclus.

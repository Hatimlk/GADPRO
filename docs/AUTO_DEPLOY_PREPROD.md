# Déploiement automatique de préproduction

Le workflow déploie uniquement `main` vers `preprod.gadimat.pro`. Il compile avec Node 24 sur GitHub, conserve l'environnement sur OVH et applique les migrations Logistique manquantes avant la bascule. Il ne lance aucun seed. Sur le VPS, seules les dépendances d'exécution de l'API sont installées ; les dépendances frontend sont déjà intégrées au build. Les archives sont envoyées par une commande SSH forcée; les clés d'hôte sont épinglées. Un échec du contrôle API après bascule rétablit le lien et redémarre l'ancienne version.

Avant la bascule, le script vérifie les variables obligatoires et les connexions aux bases. Si la dernière migration Logistique manque, elle est appliquée transactionnellement depuis la nouvelle release, puis sa présence est contrôlée avant le changement de release.

## Installer une seule fois sur OVH

Depuis `/var/www/gadpro-preprod/app`, vérifier que `git status --short` ne montre aucune modification à préserver. Récupérer la branche contenant ces fichiers (ou `main` après intégration), puis :

```bash
sudo bash deploy/prepare-preprod-releases.sh
curl --fail http://127.0.0.1:4100/api/health
```

## Nginx et le bundle statique (bloquant, corrigé le 14/12/2026)

Un onglet déjà ouvert avant un déploiement référence d'anciens fichiers `/assets/*.js` dont le hash change à chaque
build. S'ils ont disparu, le serveur ne doit jamais répondre `index.html` à leur place : le navigateur recevrait une
page HTML sous un `import()` JavaScript et afficherait une page blanche (« Failed to fetch dynamically imported
module »). La configuration `deploy/nginx/preprod.gadimat.pro.conf` (absente de ce dépôt avant cette date — la
configuration vivait uniquement sur le VPS) corrige ceci :
- `/assets/` répond toujours `404` quand le fichier n'existe pas, jamais `index.html` ;
- avant ce `404`, le chunk est d'abord cherché dans la release précédente (`/var/www/gadpro-preprod/previous`),
  que `gadpro-preprod-deploy.sh` maintient désormais à jour juste avant chaque bascule — ce qui couvre la plupart
  des onglets restés ouverts pendant un déploiement ;
- `index.html` est servi avec `Cache-Control: no-cache` (toujours revalidé) ; les fichiers `/assets/*` avec
  `public, max-age=31536000, immutable` (ils ont un hash dans leur nom, donc jamais réutilisés pour un contenu différent).

Installer ou mettre à jour cette configuration sur le VPS (accès root requis, non disponible depuis ce dépôt) :

```bash
sudo install -m 644 -o root -g root deploy/nginx/preprod.gadimat.pro.conf /etc/nginx/sites-available/preprod.gadimat.pro.conf
sudo ln -sf /etc/nginx/sites-available/preprod.gadimat.pro.conf /etc/nginx/sites-enabled/preprod.gadimat.pro.conf
sudo nginx -t && sudo systemctl reload nginx
```

Après une modification de `gadpro-preprod-deploy.sh` dans Git, réinstaller le script root-owned après revue (voir
« Entretien » plus bas) : la commande SSH forcée ne se met pas à jour toute seule. Le symlink `previous` n'existe
qu'après le premier déploiement effectué avec le script mis à jour ; tant qu'il n'existe pas, `@previous_assets`
retombe directement en `404`, ce qui reste correct.

Côté application, le bundle front (`ChunkErrorBoundary`, livré dans ce même correctif) recharge la page une seule
fois si un chunk ne charge pas, puis affiche un message en français avec un bouton « Recharger » si l'erreur
persiste — indépendamment de la configuration Nginx, en secours.

## Préparer la base Logistique dédiée

Le module ne réutilise aucune base ERP/Open-Prod. Avant de déployer une release contenant le module, créer une base PostgreSQL isolée, ajouter son URL dans `/var/www/gadpro-preprod/shared/.env`, puis appliquer les migrations depuis une release vérifiée :

```bash
# Dans shared/.env :
LOGISTICS_DATABASE_URL=postgresql://UTILISATEUR:MOT_DE_PASSE@HOTE:5432/gadimat_logistique

cd /var/www/gadpro-preprod/app
npm run migrate:logistics
```

Le rôle de l'URL doit posséder les droits sur cette base dédiée. Ne pas utiliser les identifiants SQL d'Open-Prod. Vérifier ensuite que la table `schema_migrations` contient la dernière migration livrée.

Pour charger volontairement les données synthétiques de démonstration sur la préproduction, après migration et depuis la release active :

```bash
cd /var/www/gadpro-preprod/app
LOGISTICS_DEMO_SEED_TARGET=preprod.gadimat.pro npm run seed:logistics:demo
```

Le script est idempotent, ne supprime aucune donnée et refuse toute cible autre que `preprod.gadimat.pro` ou toute base dont le nom n'est pas `gadimat_logistique`. Les enregistrements de démonstration portent des identifiants ou références préfixés par `DEMO-` afin de rester reconnaissables.

Pour retirer exclusivement ces données de démonstration tout en conservant le « Suivi des vidanges » importé, exécuter depuis la release active :

```bash
cd /var/www/gadpro-preprod/app
LOGISTICS_DEMO_CLEANUP_TARGET=preprod.gadimat.pro npm run cleanup:logistics:demo
```

Le nettoyage est transactionnel, refuse toute autre cible et vérifie avant validation que le nombre de fiches et le total kilométrique du Suivi des vidanges sont inchangés.

Le répertoire `app` devient un lien vers une release initiale. Les chemins Nginx, service API et service de rappels restent identiques. Le `.env` est déplacé vers `shared/.env` avec le mode 600, et chaque release utilise un lien vers ce fichier. `shared` n'est pas servi par Nginx. Le service de sauvegarde ne change pas.

Créer une clé dédiée (ne pas écraser un fichier déjà existant) :

```bash
mkdir -p ~/.ssh
chmod 700 ~/.ssh
ssh-keygen -t ed25519 -f ~/.ssh/gadpro_actions -N '' -C gadpro-preprod-actions
touch ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
printf 'restrict,command="/usr/local/sbin/gadpro-preprod-deploy" %s\n' "$(cat ~/.ssh/gadpro_actions.pub)" >> ~/.ssh/authorized_keys
```

Le script tourne en tant que `ubuntu` et utilise `sudo -n /usr/bin/systemctl restart gadpro-preprod.service`. Vérifier que cette commande exacte est autorisée sans mot de passe avant d'activer le workflow. Ne pas ajouter une règle sudo globale. Pour un compte sans cette permission, un administrateur doit autoriser uniquement la commande exacte avec `visudo`.

## Secrets GitHub

Dans le dépôt, Settings > Secrets and variables > Actions > New repository secret, ajouter :

| Secret | Valeur |
|---|---|
| PREPROD_SSH_HOST | IP publique du VPS (actuellement 192.99.43.204) |
| PREPROD_SSH_USER | ubuntu |
| PREPROD_SSH_KEY | Contenu de la clé privée dédiée |
| PREPROD_SSH_KNOWN_HOSTS | Ligne composée de l'IP, du type et de la clé publique d'hôte SSH |

Pour copier la clé privée vers le champ secret, consulter `~/.ssh/gadpro_actions` uniquement dans son propre terminal. Ne pas la partager dans un chat ou Git. Aucune variable SQL/SMTP/ERP du `.env` ne doit être copiée dans GitHub.

Pour obtenir la clé d'hôte depuis le VPS déjà authentifié :

```bash
sudo awk '{print "192.99.43.204 "$1" "$2}' /etc/ssh/ssh_host_ed25519_key.pub
```

Ne pas remplacer la validation de clé d'hôte par `StrictHostKeyChecking=no` ni par un scan non vérifié pendant le workflow.

## Activer

Après préparation d'OVH et ajout des secrets, intégrer les fichiers dans `main`. GitHub Actions lance les tests et le déploiement. `workflow_dispatch` permet également un lancement manuel depuis l'onglet Actions. Une seule exécution est autorisée à la fois; une exécution déjà commencée n'est pas annulée.

L'entrée SSH force la commande installée; le workflow doit envoyer `deploy <SHA>` et l'archive sur stdin. Ne pas utiliser cette clé avec `scp` ou un shell interactif : ils sont volontairement bloqués.

Vérifier le job, le health check HTTPS et la modification attendue dans l'interface. L'activation et les contrôles doivent être testés sur le VPS : la validation locale des scripts ne constitue pas une validation SSH réelle.

## Retour arrière manuel

Lister les releases sans supprimer les anciennes. Choisir explicitement une release connue et saine, remplacer atomiquement le lien `app`, puis redémarrer le service API. Les données ne sont pas restaurées par ce mécanisme.

Le rollback automatique traite une erreur du redémarrage ou du health check, lequel contrôle les bases centrale et Logistique. Il ne détecte pas tous les problèmes fonctionnels; faire une recette des modules après un changement métier. Si le contrôle HTTPS final échoue, vérifier également Nginx, DNS et le réseau.

## Entretien

Les releases et sauvegardes ne sont pas supprimées automatiquement. Surveiller l'espace disque et définir ensuite une rétention. Une modification du script de déploiement dans Git ne met pas à jour automatiquement la commande root-owned : un administrateur doit la réinstaller après revue avec `sudo install -m 755 -o root -g root deploy/gadpro-preprod-deploy.sh /usr/local/sbin/gadpro-preprod-deploy`. Après le premier déploiement, la release active n'est plus un checkout Git; les mises à jour doivent passer par Actions.

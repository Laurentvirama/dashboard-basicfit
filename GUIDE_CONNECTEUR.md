# Brancher Claude (l'appli, y compris en vocal) sur le dashboard

Une fois en place, tu dis par exemple à Claude, dans l'appli ou en voiture :
- « Mets la priorité de Meaux sur : contrôle des sanitaires toutes les heures »
- « Crée une note sur Marie : formation sécurité faite ce matin »
- « Rappelle-moi demain à 10 h de faire signer le contrat de Paul »
- « Qu'est-ce que j'ai comme rappels ouverts ? »

Claude lit et modifie directement le dashboard. Le changement apparaît tout de suite sur le PC et l'iPhone (« 🔄 Mis à jour depuis un autre appareil »).

## Ce que Claude peut faire

| Outil | Rôle |
|---|---|
| vue_ensemble | Clubs, équipe, rappels ouverts, dernières modifs |
| lire / chercher | Lire n'importe quelle partie, retrouver un agent ou un sujet |
| modifier | Changer n'importe quel champ (fiche agent, club, ticket, intégration, dossier RH…) |
| ajouter / supprimer | Ajouter ou retirer un élément d'une liste |
| creer_rappel / terminer_rappel | Rappels avec notification |
| creer_note | Note dans l'onglet Notes RH |
| annuler_derniere_modif | Revenir en arrière |

Sécurités :
- Chaque modification est notée dans l'onglet **Historique** avec « 🤖 Claude (appli) ».
- Les 20 dernières versions du dashboard sont sauvegardées dans Firebase (collection `dashboards_backups`). « Annule » remet la version d'avant, sauf si tu as modifié le dashboard entre-temps : dans ce cas, rien n'est écrasé.
- Ta clé Google n'est jamais lue ni modifiable. On ne peut pas supprimer une section entière.
- L'accès est protégé par un jeton secret, caché dans l'adresse du connecteur. **Ne partage jamais cette adresse.**

## Installation (une fois, environ 10 minutes, dans Google Cloud Shell)

1. Ouvre https://console.cloud.google.com, choisis le projet **dashboard-basicfit**, puis clique sur l'icône **Cloud Shell** (en haut à droite, `>_`).
2. Dans Cloud Shell, menu **⋮ → Importer**, puis envoie le fichier **connecteur-claude.zip**.
3. Va dans le dossier où tu as déployé askClaude la dernière fois (`ls` pour le retrouver), par exemple :
   ```
   cd ~/dashboard-basicfit
   unzip -o ~/connecteur-claude.zip
   node functions-mcp/ajouter-au-firebase-json.js
   ```
   Le zip ajoute le dossier `functions-mcp`, et la seconde commande ajoute le connecteur dans `firebase.json` sans toucher au reste. Ton dossier `functions` (askClaude, Smartsheet) n'est pas modifié.
4. Crée le jeton secret et enregistre-le dans Firebase :
   ```
   openssl rand -hex 24
   ```
   Copie la suite de lettres et chiffres affichée (garde-la de côté), puis :
   ```
   firebase functions:secrets:set MCP_TOKEN
   ```
   Colle le jeton et appuie sur Entrée (rien ne s'affiche pendant que tu colles, c'est normal).
5. Installe et déploie :
   ```
   cd functions-mcp && npm install && cd ..
   firebase deploy --only functions:mcp
   ```
   Si Firebase demande d'activer une API, réponds **Oui**. À la fin, il affiche une **Function URL**, du type :
   `https://mcp-xxxxxxxx-ew.a.run.app` ou `https://europe-west1-dashboard-basicfit.cloudfunctions.net/mcp`
6. Ton adresse de connecteur, c'est cette URL suivie de `/` et du jeton :
   `https://europe-west1-dashboard-basicfit.cloudfunctions.net/mcp/TON_JETON`

## Vérifier que ça répond

```
curl -s -X POST "TON_ADRESSE_COMPLETE" -H "content-type: application/json" -H "accept: application/json, text/event-stream" -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | head -c 200
```
Tu dois voir `"tools"` et `vue_ensemble`. Si tu vois `unauthorized`, le jeton de l'adresse ne correspond pas à celui enregistré à l'étape 4.

## Ajouter le connecteur dans Claude

1. Sur claude.ai (navigateur, PC) : **Paramètres → Connecteurs → Ajouter un connecteur personnalisé**.
2. Nom : **Dashboard cluster**. URL : ton adresse complète de l'étape 6. Pas besoin de remplir les réglages OAuth.
3. Le connecteur est alors disponible sur ton compte, y compris dans l'appli iPhone. Dans une conversation, vérifie qu'il est activé dans le menu des outils (+ ou ⚙ sous la zone de texte).
4. Premier test : « Fais-moi la vue d'ensemble du dashboard ».

## Si besoin

- **Couper l'accès immédiatement** : `firebase functions:secrets:set MCP_TOKEN` avec un nouveau jeton, puis `firebase deploy --only functions:mcp`. L'ancienne adresse ne marche plus ; mets la nouvelle dans Claude.
- **Coût** : la fonction ne s'exécute que quand tu parles à Claude du dashboard. Pour ton usage, ça reste dans le quota gratuit de l'offre Blaze. Elle n'utilise pas ta clé API Anthropic : c'est ton abonnement Claude qui fait le travail.

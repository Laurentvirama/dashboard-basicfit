# Activer l'assistant IA dans le dashboard (Claude, Gemini, Mistral, ChatGPT, Azure/Copilot)

À faire **une seule fois, sur ton PC** (environ 20 minutes). Ensuite, l'assistant marche aussi sur l'iPhone.

## Comment ça marche

- Le bouton **🤖 Claude** du dashboard envoie ta question avec un résumé des données (clubs, intégration, gels, congés, arrêts, tickets, rappels, avis).
- La question passe par une **fonction Firebase** (dossier `functions/`). C'est elle qui détient la clé API du fournisseur choisi : la clé n'apparaît jamais dans la page publique GitHub.
- Seuls les emails que tu autorises peuvent l'utiliser, avec un plafond de 40 appels par jour (modifiable).
- Les noms des agents sont envoyés en clair. Tu peux activer l'anonymisation (« Agent 1, Agent 2… ») dans ⚙ du panneau.

## Ce que Claude peut faire dans le dashboard

| Action | Seul (mode par défaut) | Avec ta validation |
|---|---|---|
| Réorganiser les modules du tableau de bord et l'ordre des onglets | ✅ | |
| Créer ou terminer des rappels, mettre à jour la priorité d'un club, ouvrir un onglet | ✅ | |
| Modifier une fiche d'intégration, cocher une formation ou une étape, replanifier une formation | | ✅ |
| Mettre à jour le dossier RH (statut, date, lien), ajouter une période de gel, archiver une fiche | | ✅ |

- **⚙ Mode** : « je valide tout », « automatique pour l'organisation » (par défaut) ou « tout automatique quand je discute ».
- **Revue du matin** : à la première ouverture du dashboard de la journée (après 6 h), Claude analyse tout, réorganise le tableau de bord, crée les rappels utiles et écrit un brief dans « Aujourd'hui ». Ce qui touche aux agents reste en attente de ta validation (✅ / ✕). La revue ne tourne qu'une fois par jour, même si tu ouvres le dashboard sur l'iPhone et sur le PC.
- **↩ Annuler** : chaque série d'actions peut être annulée tant que la page reste ouverte. Toutes les actions de Claude sont aussi notées dans l'onglet Historique (🤖).
- Claude ne coche jamais une formation ou un document « signé » sans que tu le lui aies dit ou que les données le montrent.

## Commandes vocales

- **🎤** (à gauche de la zone de texte) : tu parles, puis Claude applique **directement** la modification et te lit sa réponse à voix haute. Par exemple : « Marie a fait sa formation sécurité » ou « Rappelle-moi demain 10 h de faire signer le contrat de Paul ».
- **🎙 Mains libres** : après chaque réponse, Claude se remet à écouter. Dis « stop » pour arrêter.
- Les commandes vocales sont appliquées sans validation, mais chaque série garde son bouton **↩ Annuler**. Tu peux remettre la validation dans ⚙ (« Commandes vocales appliquées directement »).
- Le micro marche dans Safari ou Chrome. Si la dictée directe ne s'active pas (selon la version d'iOS ou si le dashboard est installé en app), utilise le micro du clavier de l'iPhone dans la zone de texte, puis ➤.

## 0. Choisir le fournisseur d'IA

L'assistant marche avec plusieurs fournisseurs. Tu en choisis **un** (réglage AI_PROVIDER), et tu peux en changer plus tard en redéployant.

| AI_PROVIDER | Fournisseur | Où créer la clé | Modèle par défaut (économique) |
|---|---|---|---|
| `anthropic` (défaut) | Claude | https://platform.claude.com | `claude-haiku-5-5` |
| `gemini` | Google Gemini | https://aistudio.google.com (Get API key) | `gemini-3.8-flash` |
| `mistral` | Mistral AI (français) | https://console.mistral.ai | `mistral-small-latest` |
| `openai` | ChatGPT | https://platform.openai.com | à indiquer dans AI_MODEL |
| `azure` | Azure OpenAI (les modèles GPT de Microsoft, base de Copilot) | portail Azure | à indiquer dans AI_MODEL + AI_BASE_URL |

À savoir :
- **Copilot** (l'assistant de Microsoft) ne se branche pas directement dans une page web. Ce qui s'en rapproche le plus, c'est **Azure OpenAI**, qui demande un abonnement Azure.
- **Gemini gratuit** : en Europe, les conditions de Google imposent l'offre payante pour une application utilisée dans l'UE, et sur l'offre gratuite Google peut utiliser les données envoyées pour améliorer ses produits. Avec des noms d'agents, prends donc l'offre payante, qui reste très peu chère, ou active l'anonymisation (⚙).
- Les noms des modèles évoluent. Si un modèle par défaut n'existe plus, indique-en un autre dans AI_MODEL.
- Les fonctions de base (questions, actions, revue du matin, vocal) marchent avec tous les fournisseurs. Seul Claude profite de la mise en cache des consignes.

## 1. Passer Firebase en offre Blaze

Les fonctions serveur l'exigent. L'offre Blaze garde un quota gratuit, et pour ton usage la fonction elle-même ne devrait rien coûter ou presque.

1. Ouvre https://console.firebase.google.com puis le projet **dashboard-basicfit**.
2. En bas à gauche, clique sur **Mettre à niveau**, choisis **Blaze** et associe une carte.
3. Ajoute une **alerte de budget** à 5 € : Google Cloud → Facturation → Budgets et alertes.

## 2. Créer la clé API (exemple avec Claude)

1. Va sur https://platform.claude.com et connecte-toi (ce compte est distinct de ton abonnement Claude).
2. Dans Billing, ajoute un **crédit prépayé** (par exemple 5 $). Tu ne peux jamais dépenser plus que ce crédit.
3. Dans API Keys, clique sur **Create Key**, nomme-la « dashboard-basicfit » et **copie la clé**. Elle n'est affichée qu'une fois.

Coût : l'assistant utilise **Claude Haiku 5.5**, le modèle le moins cher (à partir de 0,10 $ par million de tokens en entrée et 0,50 $ en sortie). Une question coûte une fraction de centime. La revue du matin et un usage normal coûtent **quelques centimes par mois**. En plus, les consignes et la liste des outils sont mises en cache. Un crédit de 5 $ suffit pour démarrer. Ton abonnement Claude Pro ne couvre pas l'API : c'est un compte à part.

## 3. Installer les outils sur le PC

1. Installe **Node.js LTS** depuis https://nodejs.org.
2. Ouvre un terminal (PowerShell) et tape :
   ```
   npm install -g firebase-tools
   firebase login
   ```
   Connecte-toi avec le compte Google du projet Firebase.

## 4. Déployer la fonction

1. Télécharge le dépôt depuis GitHub : **Code → Download ZIP**, puis dézippe-le. Ou utilise le zip que Claude t'a envoyé.
2. Dans le terminal, place-toi dans le dossier, puis :
   ```
   cd functions
   npm install
   cd ..
   firebase functions:secrets:set AI_API_KEY
   ```
   Colle la clé API quand elle est demandée (rien ne s'affiche pendant que tu colles, c'est normal), puis appuie sur Entrée.
3. Lance le déploiement :
   ```
   firebase deploy --only functions
   ```
   Au premier déploiement, Firebase te pose quelques questions :
   - **ALLOWED_EMAILS** : l'email avec lequel tu te connectes au dashboard. S'il y en a plusieurs, sépare-les par des virgules.
   - **AI_PROVIDER** : appuie sur Entrée pour garder `anthropic` (Claude), ou tape `gemini`, `mistral`, `openai` ou `azure`.
   - **AI_MODEL** : appuie sur Entrée pour garder le modèle économique par défaut (obligatoire pour `openai` et `azure`).
   - **AI_BASE_URL** : appuie sur Entrée (seulement pour `azure` : l'adresse de ton déploiement, terminée par `/chat/completions`).
   - **DAILY_LIMIT** : appuie sur Entrée pour garder 40.

   Si Firebase demande d'activer des API (Cloud Functions, Cloud Build, Secret Manager…), réponds **Oui**.

## 5. Mettre en ligne la page

Sur GitHub, fais **Add file → Upload files** et dépose les fichiers du zip (`index.html`, `app.js`, `integration.js`, `claude-assistant.js`, `sw.js`). Valide avec **Commit**, puis recharge le dashboard deux fois.

Ne mets **pas** sur GitHub le dossier `functions/node_modules`, ni le fichier `functions/.env.dashboard-basicfit` (il contient tes emails) : le dépôt est public.

## 6. Tester

Clique sur **🤖 Claude** (en bas à gauche), puis sur « 📅 Mes priorités du jour ».

| Message affiché | Ce qu'il faut faire |
|---|---|
| « la fonction n'est peut-être pas encore déployée » | Refais l'étape 4. |
| « Ce compte n'est pas autorisé » | Redéploie et corrige ALLOWED_EMAILS. Le fichier est `functions/.env.dashboard-basicfit`, créé au premier déploiement. |
| « Limite journalière atteinte » | Attends le lendemain, ou augmente DAILY_LIMIT dans ce même fichier puis redéploie. |
| Erreur de crédit | Recharge ton crédit sur platform.claude.com. |

## Smartsheet (facultatif)

Le dashboard peut lire tes feuilles Smartsheet (planning, remplacements…) : il affiche un onglet **📋 Smartsheet** et te signale chaque changement, surtout ceux qui concernent un agent.

1. Dans Smartsheet, clique sur ton profil, puis **Apps & Integrations → API Access → Generate new access token**. Copie le jeton.
   - Si l'option n'apparaît pas, c'est que l'accès API est fermé sur le compte Basic-Fit. Il faudra demander à l'administrateur Smartsheet. Vérifie aussi que l'usage de ces données dans un outil personnel est accepté.
2. Dans le terminal :
   ```
   firebase functions:secrets:set SMARTSHEET_TOKEN
   firebase deploy --only functions
   ```
   À la question **SMARTSHEET_API**, appuie sur Entrée. Si ton adresse Smartsheet est en `.eu` (app.smartsheet.eu), tape `https://api.smartsheet.eu/2.0`.
   - Le déploiement demande ce secret même si tu n'utilises pas Smartsheet. Dans ce cas, mets `aucun` comme valeur.
3. Dans le dashboard, ouvre l'onglet 📋 Smartsheet, puis **⚙ Feuilles suivies**, et coche tes feuilles.

Comment ça marche ensuite :
- Le dashboard se synchronise à l'ouverture puis toutes les heures. La première synchro sert de référence.
- Il signale chaque ligne ajoutée, modifiée (avec le détail « avant → après ») ou supprimée.
- Il repère un agent qui n'apparaît plus dans le planning, et un nom inconnu de ton équipe (nouvel agent, intérimaire, remplaçant…).
- Ce sont des **faits à vérifier**, jamais des conclusions. Les arrêts maladie et la vie personnelle ne sont jamais utilisés comme signal.
- L'assistant IA les voit aussi : il peut chercher dans tes feuilles (« Qui ouvre Noisiel mercredi ? ») et les mentionne dans la revue du matin.

## Dossier d'imports automatique (PC, Chrome ou Edge)

Dans l'onglet **📥 Import Excel**, clique sur **📂 Choisir le dossier**, par exemple ton dossier Téléchargements ou un dossier « Exports Workday ». Ensuite :
- Chaque nouveau fichier Excel ou CSV déposé dans ce dossier est repéré (à l'ouverture du dashboard, puis toutes les 5 minutes).
- Son type est reconnu tout seul : absences Workday, liste d'agents ou documents des agents.
- L'aperçu d'import s'ouvre, tu n'as plus qu'à valider. S'il y a plusieurs fichiers, ils s'enchaînent.
- Par sécurité, le navigateur peut redemander l'autorisation d'accès au dossier. Un bouton **🔓 Réautoriser** apparaît alors dans « Aujourd'hui ».
- Sur iPhone, ce n'est pas possible : le navigateur n'y donne pas accès aux dossiers.

## Ce que l'assistant décide seul, et ce qu'il te laisse

- **Seul** : l'organisation (ordre du tableau de bord et des onglets, rappels, priorités, préparation des dossiers).
- **Jamais à ta place** : les décisions RH (renouveler ou non un CDD, une sanction, un avertissement, un changement d'affectation). Il te présente les faits, les options et le cadre légal, te fait une recommandation, et c'est toi qui décides. C'est aussi ce qu'un BM attend d'un manager.

## Changer plus tard

- **Changer de fournisseur ou de modèle** : modifie AI_PROVIDER / AI_MODEL dans `functions/.env.dashboard-basicfit`, refais `firebase functions:secrets:set AI_API_KEY` avec la clé du nouveau fournisseur, puis `firebase deploy --only functions`.
- **Couper l'assistant** : supprime la clé chez le fournisseur. L'assistant cesse alors immédiatement de répondre.

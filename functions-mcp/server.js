// Serveur MCP : les outils que Claude (appli, vocal, voiture) utilise sur le dashboard.
"use strict";
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { z } = require("zod");
const L = require("./lib");

const ok = (text) => ({ content: [{ type: "text", text }] });
const fail = (e) => ({ content: [{ type: "text", text: "Erreur : " + (e && e.message ? e.message : String(e)) }], isError: true });

function guardWrite(path) {
  const root = L.rootOf(path);
  if (!root) throw new Error("Chemin vide : on ne remplace pas tout le dashboard d'un coup.");
  if (L.READONLY_ROOTS.has(root)) throw new Error("Ce champ est protégé.");
}

// store : { read(): Promise<data>, write(mutator(data) => résultat, résumé): Promise<résultat>, undo(): Promise<string> }
function buildServer(store) {
  const server = new McpServer(
    { name: "dashboard-basicfit", version: "1.0.0" },
    {
      instructions:
        "Dashboard de cluster Basic-Fit de Laurent (6 clubs, Seine-et-Marne). Toutes les données sont dans un seul objet JSON. " +
        "Commence par « vue_ensemble » pour voir clubs, équipe et rappels, puis « chercher » pour trouver un agent ou un sujet. " +
        "Les chemins suivent la forme team[name~loris].note ou clubs[code=BF-4197].priorite. " +
        "Chaque modification est visible tout de suite sur le dashboard (PC et iPhone), notée dans l'Historique, et annulable avec « annuler_derniere_modif ». " +
        "Avant de modifier, lis l'élément pour garder son format. Pour un agent, reste factuel : n'écris que ce que Laurent a dit.",
    }
  );

  server.registerTool("vue_ensemble", {
    title: "Vue d'ensemble du dashboard",
    description: "Résumé du dashboard : clubs (code KP, statut, priorité, nb d'agents), équipe, rappels ouverts, dernières modifications, et liste des sections de données.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => {
    try { return ok(L.toText(L.overview(await store.read()), 40000)); } catch (e) { return fail(e); }
  });

  server.registerTool("lire", {
    title: "Lire une partie du dashboard",
    description: "Lit la valeur à un chemin. Exemples : « team », « team[name~loris] », « clubs[code=BF-4197] », « integrations[nom~léa] », « workday.notes », « reminders », « calEvents ». Sans chemin : liste des sections.",
    inputSchema: { chemin: z.string().optional().describe("Chemin dans les données, ex. team[name~loris]") },
    annotations: { readOnlyHint: true },
  }, async ({ chemin }) => {
    try {
      const data = await store.read();
      if (!chemin) return ok(L.toText(L.overview(data).sections));
      if (L.READONLY_ROOTS.has(L.rootOf(chemin))) return ok("•••• (masqué)");
      return ok(L.toText(L.resolve(data, chemin).value));
    } catch (e) { return fail(e); }
  });

  server.registerTool("chercher", {
    title: "Chercher dans le dashboard",
    description: "Cherche un texte partout (sans tenir compte des accents ni des majuscules) et renvoie les chemins trouvés, à réutiliser avec « lire » ou « modifier ».",
    inputSchema: { texte: z.string().min(1) },
    annotations: { readOnlyHint: true },
  }, async ({ texte }) => {
    try {
      const hits = L.search(await store.read(), texte);
      return ok(hits.length ? L.toText(hits) : "Aucun résultat pour « " + texte + " ».");
    } catch (e) { return fail(e); }
  });

  server.registerTool("modifier", {
    title: "Modifier une valeur",
    description: "Remplace la valeur à un chemin (champ d'une fiche agent, priorité d'un club, statut d'un ticket, étape d'intégration…). « valeur » est du JSON (texte entre guillemets, nombre, true/false, objet) ; un texte simple est aussi accepté. Crée le champ s'il n'existe pas.",
    inputSchema: {
      chemin: z.string().describe("ex. clubs[code=BF-4197].priorite ou team[name~loris].status"),
      valeur: z.string().describe("Nouvelle valeur (JSON ou texte)"),
      resume: z.string().describe("Phrase courte pour l'Historique, ex. « Priorité Meaux mise à jour »"),
    },
    annotations: { destructiveHint: true },
  }, async ({ chemin, valeur, resume }) => {
    try {
      guardWrite(chemin);
      const v = L.parseValue(valeur);
      const res = await store.write((data) => {
        const r = L.resolve(data, chemin, { create: true });
        const avant = r.parent[r.key];
        r.parent[r.key] = v;
        L.logChange(data, resume);
        return "Modifié : " + chemin + "\nAvant : " + L.toText(avant, 1500) + "\nAprès : " + L.toText(v, 1500);
      }, resume);
      return ok(res);
    } catch (e) { return fail(e); }
  });

  server.registerTool("ajouter", {
    title: "Ajouter un élément à une liste",
    description: "Ajoute un élément (objet JSON) à une liste : un agent dans « team », un ticket dans « tickets », un incident, un événement dans « calEvents », une visite… Un id est ajouté s'il manque. Lis d'abord un élément existant de la même liste pour reprendre ses champs.",
    inputSchema: {
      liste: z.string().describe("Chemin de la liste, ex. team, tickets, calEvents, workday.notes"),
      element: z.string().describe("Objet JSON à ajouter"),
      resume: z.string(),
    },
  }, async ({ liste, element, resume }) => {
    try {
      guardWrite(liste);
      const el = L.parseValue(element);
      const res = await store.write((data) => {
        const r = L.resolve(data, liste, { create: true });
        if (r.parent[r.key] == null) r.parent[r.key] = [];
        const arr = r.parent[r.key];
        if (!Array.isArray(arr)) throw new Error(liste + " n'est pas une liste");
        if (el && typeof el === "object" && !Array.isArray(el) && el.id == null) el.id = L.nextId(arr);
        arr.push(el);
        L.logChange(data, resume);
        return "Ajouté à " + liste + (el && el.id != null ? " (id=" + el.id + ")" : "");
      }, resume);
      return ok(res);
    } catch (e) { return fail(e); }
  });

  server.registerTool("supprimer", {
    title: "Supprimer un élément",
    description: "Supprime l'élément ou le champ à un chemin, ex. reminders[id=1733]. Annulable avec « annuler_derniere_modif ».",
    inputSchema: { chemin: z.string(), resume: z.string() },
    annotations: { destructiveHint: true },
  }, async ({ chemin, resume }) => {
    try {
      guardWrite(chemin);
      if (L.parsePath(chemin).length < 2) throw new Error("Par sécurité, on ne supprime pas une section entière.");
      const res = await store.write((data) => {
        const r = L.resolve(data, chemin);
        const old = r.value;
        if (Array.isArray(r.parent)) r.parent.splice(r.key, 1); else delete r.parent[r.key];
        L.logChange(data, resume);
        return "Supprimé : " + chemin + "\n" + L.toText(old, 1500);
      }, resume);
      return ok(res);
    } catch (e) { return fail(e); }
  });

  server.registerTool("creer_rappel", {
    title: "Créer un rappel",
    description: "Crée un rappel dans le dashboard (il déclenche une notification à l'heure prévue).",
    inputSchema: {
      titre: z.string(),
      date: z.string().describe("AAAA-MM-JJ"),
      heure: z.string().optional().describe("HH:MM, 09:00 par défaut"),
      priorite: z.enum(["normale", "haute", "urgent"]).optional(),
      club: z.string().optional().describe("Nom du club tel qu'il apparaît dans le dashboard, ou « Tous »"),
    },
  }, async ({ titre, date, heure, priorite, club }) => {
    try {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date attendue au format AAAA-MM-JJ");
      const res = await store.write((data) => {
        if (!Array.isArray(data.reminders)) data.reminders = [];
        const r = { id: Date.now(), title: titre, datetime: date + "T" + (heure || "09:00"), priority: priorite || "normale", club: club || "Tous", done: false, created: new Date().toISOString() };
        data.reminders.push(r);
        L.logChange(data, "Rappel ajouté : " + titre);
        return "Rappel créé (id=" + r.id + ") pour le " + r.datetime.replace("T", " à ");
      }, "Rappel : " + titre);
      return ok(res);
    } catch (e) { return fail(e); }
  });

  server.registerTool("terminer_rappel", {
    title: "Marquer un rappel comme fait",
    description: "Coche (ou décoche) un rappel. Retrouve son id avec « vue_ensemble ».",
    inputSchema: { id: z.number(), fait: z.boolean().optional() },
  }, async ({ id, fait }) => {
    try {
      const res = await store.write((data) => {
        const r = (data.reminders || []).find(x => x.id === id);
        if (!r) throw new Error("Rappel introuvable : " + id);
        r.done = fait !== false;
        L.logChange(data, "Rappel " + (r.done ? "terminé" : "réouvert") + " : " + r.title);
        return "Rappel « " + r.title + " » " + (r.done ? "terminé" : "réouvert");
      }, "Rappel " + id);
      return ok(res);
    } catch (e) { return fail(e); }
  });

  server.registerTool("creer_note", {
    title: "Créer une note",
    description: "Ajoute une note dans l'onglet Notes RH du dashboard (sur un agent, un club ou un sujet général). N'écris que des faits dits par Laurent.",
    inputSchema: {
      titre: z.string(),
      contenu: z.string(),
      categorie: z.string().optional().describe("ex. Général, Entretien, Recadrage, Formation, Planning"),
      agent: z.string().optional(),
      club: z.string().optional(),
    },
  }, async ({ titre, contenu, categorie, agent, club }) => {
    try {
      const res = await store.write((data) => {
        if (!data.workday || typeof data.workday !== "object") data.workday = { employees: [], notes: [], lastSync: "" };
        if (!Array.isArray(data.workday.notes)) data.workday.notes = [];
        const n = { id: Date.now(), titre, contenu, categorie: categorie || "Général", agent: agent || "", club: club || "", date: new Date().toISOString() };
        data.workday.notes.push(n);
        L.logChange(data, "Note RH: " + titre);
        return "Note créée (id=" + n.id + ") : " + titre;
      }, "Note : " + titre);
      return ok(res);
    } catch (e) { return fail(e); }
  });

  server.registerTool("annuler_derniere_modif", {
    title: "Annuler la dernière modification",
    description: "Remet le dashboard dans l'état d'avant la dernière modification faite par Claude depuis l'appli.",
    inputSchema: {},
    annotations: { destructiveHint: true },
  }, async () => {
    try { return ok(await store.undo()); } catch (e) { return fail(e); }
  });

  return server;
}

module.exports = { buildServer };

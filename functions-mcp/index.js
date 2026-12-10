// Connecteur Claude ↔ dashboard (serveur MCP distant).
// Adresse à coller dans Claude (Paramètres → Connecteurs → Ajouter un connecteur personnalisé) :
//   https://europe-west1-<projet>.cloudfunctions.net/mcp/<MCP_TOKEN>
"use strict";
const crypto = require("crypto");
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { buildServer } = require("./server");

initializeApp();
const db = getFirestore();
const MCP_TOKEN = defineSecret("MCP_TOKEN");

const DOC = db.collection("dashboards").doc("bf_dash_s77_v1"); // même document que le dashboard
const BACKUPS = db.collection("dashboards_backups");
const KEEP_BACKUPS = 20;
const MAX_BYTES = 1000000;

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

const store = {
  async read() {
    const snap = await DOC.get();
    if (!snap.exists || !snap.data().payload) throw new Error("Document du dashboard introuvable");
    return JSON.parse(snap.data().payload);
  },

  async write(mutator, resume) {
    const backupRef = BACKUPS.doc();
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(DOC);
      if (!snap.exists || !snap.data().payload) throw new Error("Document du dashboard introuvable");
      const before = snap.data().payload;
      const data = JSON.parse(before);
      const out = mutator(data);
      const after = JSON.stringify(data);
      if (after === before) return out + " (aucun changement)";
      if (Buffer.byteLength(after) > MAX_BYTES) throw new Error("Le dashboard dépasserait 1 Mo : modification refusée");
      tx.set(backupRef, {
        payload: before, afterHash: sha(after), resume: resume || "",
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(DOC, { payload: after, updatedAt: FieldValue.serverTimestamp() });
      return out;
    });
    prune().catch((e) => console.warn("prune", e));
    return result;
  },

  async undo() {
    const q = await BACKUPS.orderBy("createdAt", "desc").limit(1).get();
    if (q.empty) return "Rien à annuler.";
    const b = q.docs[0];
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(DOC);
      const current = snap.exists ? snap.data().payload || "" : "";
      if (sha(current) !== b.data().afterHash) {
        throw new Error("Le dashboard a été modifié depuis (sur le PC ou l'iPhone) : annulation automatique refusée pour ne rien écraser. Corrige l'élément avec « modifier ».");
      }
      tx.set(DOC, { payload: b.data().payload, updatedAt: FieldValue.serverTimestamp() });
      tx.delete(b.ref);
      return "Annulé : « " + (b.data().resume || "dernière modification") + " ».";
    });
  },
};

async function prune() {
  const q = await BACKUPS.orderBy("createdAt", "desc").offset(KEEP_BACKUPS).get();
  await Promise.all(q.docs.map((d) => d.ref.delete()));
}

function tokenOk(req) {
  const expected = MCP_TOKEN.value() || "";
  if (expected.length < 24) return false; // jeton trop court ou absent : tout est refusé
  const fromPath = (req.path || "").split("/").filter(Boolean)[0] || "";
  const auth = req.get("authorization") || "";
  const fromHeader = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const given = fromPath || fromHeader;
  const a = Buffer.from(sha(given)), b = Buffer.from(sha(expected));
  return crypto.timingSafeEqual(a, b);
}

exports.mcp = onRequest(
  { region: "europe-west1", secrets: [MCP_TOKEN], invoker: "public", timeoutSeconds: 60, memory: "256MiB", maxInstances: 3 },
  async (req, res) => {
    if (!tokenOk(req)) { res.status(401).json({ error: "unauthorized" }); return; }
    if (req.method !== "POST") { res.status(405).set("Allow", "POST").json({ error: "Method not allowed" }); return; }
    const server = buildServer(store);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error("mcp", e);
      if (!res.headersSent) res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Erreur interne" }, id: null });
    }
  }
);

// Outils purs (sans Firebase) : chemins dans les données du dashboard, recherche, aperçu.
"use strict";

// Champs jamais renvoyés à Claude (clés d'API stockées dans le dashboard)
const MASKED_KEYS = new Set(["googleApiKey"]);
// Champs que Claude ne peut pas modifier
const READONLY_ROOTS = new Set(["googleApiKey"]);

function norm(s) {
  return String(s == null ? "" : s)
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().trim();
}

// "clubs[code=BF-4197].priorite" -> [{key:"clubs"},{match:["code","BF-4197"]},{key:"priorite"}]
// "team[3]" -> index 3 ; "team[-1]" -> dernier élément ; "team[name~loris]" -> nom qui contient « loris »
function parsePath(path) {
  if (path == null) return [];
  path = String(path).trim().replace(/^DATA\.?/, "");
  if (path === "" || path === "/") return [];
  const segs = [];
  let i = 0, buf = "";
  const pushKey = () => { if (buf !== "") { segs.push({ key: buf }); buf = ""; } };
  while (i < path.length) {
    const c = path[i];
    if (c === ".") { pushKey(); i++; continue; }
    if (c === "[") {
      pushKey();
      const end = path.indexOf("]", i);
      if (end < 0) throw new Error("Crochet non fermé dans le chemin : " + path);
      const inner = path.slice(i + 1, end).trim();
      const m = inner.match(/^([^=~]+?)\s*(=|~)\s*(.*)$/);
      if (m) {
        segs.push({ match: [m[1].trim(), m[3].trim().replace(/^["']|["']$/g, ""), m[2]] });
      } else if (/^-?\d+$/.test(inner)) {
        segs.push({ index: parseInt(inner, 10) });
      } else {
        segs.push({ key: inner.replace(/^["']|["']$/g, "") });
      }
      i = end + 1;
      continue;
    }
    buf += c; i++;
  }
  pushKey();
  return segs;
}

function findIndex(arr, seg) {
  if (!Array.isArray(arr)) throw new Error("Ce n'est pas une liste à cet endroit du chemin");
  if (seg.index != null) {
    const idx = seg.index < 0 ? arr.length + seg.index : seg.index;
    if (idx < 0 || idx >= arr.length) throw new Error("Index hors limites : " + seg.index);
    return idx;
  }
  const [field, value, op] = seg.match;
  const hits = [];
  arr.forEach((el, idx) => {
    if (!el || typeof el !== "object") return;
    const v = el[field];
    if (v == null) return;
    if (op === "~" ? norm(v).includes(norm(value)) : norm(v) === norm(value)) hits.push(idx);
  });
  if (hits.length === 0) throw new Error(`Aucun élément avec ${field}${op}${value}`);
  if (hits.length > 1) {
    const names = hits.slice(0, 8).map(h => describe(arr[h])).join(" | ");
    throw new Error(`${hits.length} éléments correspondent à ${field}${op}${value} : ${names}. Précise (par exemple avec [id=…]).`);
  }
  return hits[0];
}

function describe(el) {
  if (!el || typeof el !== "object") return String(el);
  const label = el.name || el.nom || el.title || el.titre || el.code || "";
  return (el.id != null ? "id=" + el.id + " " : "") + label;
}

// Renvoie {parent, key, value} pour le dernier segment
function resolve(data, path, { create = false } = {}) {
  const segs = parsePath(path);
  if (segs.length === 0) return { parent: null, key: null, value: data };
  let cur = data;
  for (let s = 0; s < segs.length; s++) {
    const seg = segs[s];
    const last = s === segs.length - 1;
    let key;
    if (seg.key != null) {
      if (Array.isArray(cur) && /^\d+$/.test(seg.key)) key = parseInt(seg.key, 10);
      else {
        if (cur == null || typeof cur !== "object") throw new Error("Chemin invalide à « " + seg.key + " »");
        key = seg.key;
      }
    } else {
      key = findIndex(cur, seg);
    }
    if (last) return { parent: cur, key, value: cur[key] };
    if (cur[key] == null) {
      if (!create) throw new Error("Rien à « " + (seg.key || JSON.stringify(seg)) + " » dans ce chemin");
      cur[key] = segs[s + 1].key != null && !/^\d+$/.test(segs[s + 1].key) ? {} : [];
    }
    cur = cur[key];
  }
}

function rootOf(path) {
  const segs = parsePath(path);
  return segs.length && segs[0].key ? segs[0].key : "";
}

function mask(value) {
  if (Array.isArray(value)) return value.map(mask);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value)) out[k] = MASKED_KEYS.has(k) ? (value[k] ? "•••• (masqué)" : "") : mask(value[k]);
    return out;
  }
  return value;
}

function toText(value, max = 30000) {
  const s = JSON.stringify(mask(value), null, 1);
  if (s === undefined) return "(vide)";
  if (s.length <= max) return s;
  return s.slice(0, max) + `\n… (tronqué : ${s.length} caractères au total. Lis un chemin plus précis, ex. team[id=12] ou clubs[code=BF-4197].)`;
}

// Recherche d'un texte partout ; renvoie des chemins utilisables avec « lire » / « modifier »
function search(data, text, limit = 40) {
  const q = norm(text);
  const hits = [];
  function walk(v, path) {
    if (hits.length >= limit) return;
    if (Array.isArray(v)) {
      v.forEach((el, i) => {
        const p = el && typeof el === "object" && el.id != null ? `${path}[id=${el.id}]` : `${path}[${i}]`;
        walk(el, p);
      });
    } else if (v && typeof v === "object") {
      for (const k of Object.keys(v)) {
        if (MASKED_KEYS.has(k)) continue;
        walk(v[k], path ? path + "." + k : k);
      }
    } else if (v != null && norm(v).includes(q)) {
      const s = String(v);
      const pos = norm(s).indexOf(q);
      const snippet = (pos > 60 ? "…" : "") + s.slice(Math.max(0, pos - 60), pos + q.length + 80) + (s.length > pos + q.length + 80 ? "…" : "");
      hits.push({ chemin: path, extrait: snippet });
    }
  }
  walk(data, "");
  return hits;
}

function nextId(arr) {
  let m = 0;
  for (const el of arr || []) if (el && typeof el.id === "number" && el.id > m && el.id < 1e12) m = el.id;
  return m + 1;
}

function logChange(data, action) {
  if (!Array.isArray(data.changelog)) data.changelog = [];
  data.changelog.unshift({ time: new Date().toISOString(), action: "🤖 Claude (appli) : " + action });
  if (data.changelog.length > 150) data.changelog = data.changelog.slice(0, 150);
}

function parseValue(v) {
  if (typeof v !== "string") return v;
  const t = v.trim();
  if (t === "") return "";
  try { return JSON.parse(t); } catch (e) { return v; }
}

function overview(data) {
  const today = new Date().toISOString().slice(0, 10);
  const team = Array.isArray(data.team) ? data.team : [];
  const clubs = (data.clubs || []).map(c => ({
    id: c.id, code: c.code, nom: c.name, statut: c.status, priorite: c.priorite || "",
    agents: team.filter(a => a.club === c.name).length,
  }));
  const rappelsOuverts = (data.reminders || []).filter(r => !r.done)
    .sort((a, b) => String(a.datetime).localeCompare(String(b.datetime)))
    .slice(0, 25).map(r => ({ id: r.id, titre: r.title, quand: r.datetime, priorite: r.priority, club: r.club }));
  const sections = {};
  for (const k of Object.keys(data)) {
    const v = data[k];
    sections[k] = Array.isArray(v) ? `liste (${v.length})` : v && typeof v === "object" ? "objet" : typeof v;
  }
  return {
    date_du_jour: today,
    clubs,
    equipe: team.map(a => ({ id: a.id, nom: a.name, club: a.club, role: a.role, statut: a.status })),
    rappels_ouverts: rappelsOuverts,
    integrations_en_cours: (data.integrations || []).filter(f => !f.archived && !f.archive).length,
    tickets_ouverts: (data.tickets || []).filter(t => !/r[ée]solu|ferm|clos/i.test(String(t.status || t.statut || ""))).length,
    dernieres_modifs: (data.changelog || []).slice(0, 10),
    sections,
    aide_chemins: "Exemples : team[name~loris].note · clubs[code=BF-4197].priorite · reminders[id=1733] · workday.notes[-1]",
  };
}

module.exports = { parsePath, resolve, rootOf, mask, toText, search, nextId, logChange, parseValue, overview, norm, READONLY_ROOTS };

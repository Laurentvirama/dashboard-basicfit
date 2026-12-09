// ═══════════════════════════════════════════════════════════════════════
// SMARTSHEET + MOUVEMENTS D'AGENTS + DOSSIER D'IMPORTS SURVEILLÉ
// • Smartsheet : lu via la fonction Firebase « smartsheet » (jeton côté serveur).
//   Synchronisation à l'ouverture puis toutes les heures ; chaque changement
//   (ligne ajoutée, supprimée, modifiée) devient un « mouvement ».
// • Mouvements d'agents : changements Smartsheet qui citent un agent, agents
//   présents dans Smartsheet mais absents de l'équipe, agents qui disparaissent.
//   Ce sont des FAITS À VÉRIFIER, jamais des conclusions.
// • Dossier d'imports (PC, Chrome ou Edge) : le dashboard surveille un dossier
//   et importe les nouveaux fichiers Excel (absences Workday, agents, documents).
// ═══════════════════════════════════════════════════════════════════════
let _ssCache={};          // sheetId → {nom, colonnes, lignes, principale, recu}
let _ssBusy=false,_ssErreur="",_ssFiltre="",_ssFeuille="";
const SS_LS="bf_ss_cache_v1"; // copie locale (par appareil) pour afficher et comparer

function ssSettings(){
  if(!DATA.smartsheet)DATA.smartsheet={};
  const s=DATA.smartsheet;
  if(!Array.isArray(s.feuilles))s.feuilles=[];    // [{id, nom}]
  if(!s.sigs)s.sigs={};                            // sheetId → {rowId: signature}
  if(!s.agentsVus)s.agentsVus={};                  // sheetId → [noms d'agents trouvés à la dernière synchro]
  if(!Array.isArray(s.mouvements))s.mouvements=[]; // [{id,date,feuille,type,texte,agent,lu}]
  if(!s.lastSync)s.lastSync={};
  return s;
}
function ssEsc(x){return String(x==null?"":x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
function ssNorm(x){return String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}
function ssHash(str){let h=5381;for(let i=0;i<str.length;i++)h=((h<<5)+h+str.charCodeAt(i))|0;return (h>>>0).toString(36)}
function ssChargerCache(){try{_ssCache=JSON.parse(localStorage.getItem(SS_LS)||"{}")||{}}catch(e){_ssCache={}}}
function ssSauverCache(){try{localStorage.setItem(SS_LS,JSON.stringify(_ssCache))}catch(e){/* quota : on garde en mémoire */}}
ssChargerCache();

// Agents connus (équipe + intégration) → détection dans les lignes Smartsheet
function ssAgentsConnus(){
  const m=new Map();
  (DATA.team||[]).forEach(t=>{if(t.name&&t.name.trim().length>=4)m.set(ssNorm(t.name),t.name.trim())});
  (DATA.integrations||[]).filter(a=>!a.archive).forEach(a=>{if(a.nom&&a.nom.trim().length>=4)m.set(ssNorm(a.nom),a.nom.trim())});
  return m;
}
function ssAgentsDansTexte(txt,connus){
  const t=" "+ssNorm(txt)+" ";const out=[];
  connus.forEach((nom,cle)=>{
    // nom complet, ou « nom prénom » inversé
    const inv=cle.split(" ").reverse().join(" ");
    if(t.includes(" "+cle+" ")||(inv!==cle&&t.includes(" "+inv+" ")))out.push(nom);
  });
  return out;
}

// ─── Appels serveur ─────────────────────────────────────────────────────
async function ssCall(payload){
  const fn=firebase.app().functions("europe-west1").httpsCallable("smartsheet",{timeout:60000});
  const r=await fn(payload);return r.data||{};
}
function ssErreurTexte(e){
  const c=String((e&&e.code)||"");
  if(c.includes("not-found")&&!/feuille/i.test(e.message||""))return "La fonction Smartsheet n'est pas encore déployée (voir GUIDE_CLAUDE.md, partie Smartsheet).";
  if(c.includes("internal")&&/^internal$/i.test(String(e.message||"").trim()))return "La fonction Smartsheet ne répond pas (pas encore déployée ?).";
  return (e&&e.message)||"Erreur Smartsheet";
}

// ─── Synchronisation + détection des mouvements ────────────────────────
async function ssSync(manuel){
  const s=ssSettings();
  if(_ssBusy||!s.feuilles.length)return;
  _ssBusy=true;_ssErreur="";if(activeTab==="smartsheet")render();
  const connus=ssAgentsConnus();
  const nouveaux=[];
  for(const f of s.feuilles){
    try{
      const d=await ssCall({action:"feuille",sheetId:f.id});
      if(d.nom&&f.nom!==d.nom)f.nom=d.nom;
      const ancien=_ssCache[f.id];
      const anciensSigs=s.sigs[f.id];
      const sigs={};
      d.lignes.forEach(l=>{sigs[l.id]=ssHash(l.v.join("|"))});
      const premiere=!anciensSigs;
      if(!premiere){
        const label=l=>{const p=l.v[d.principale]||l.v.find(x=>x)||("ligne "+l.n);return String(p).slice(0,80)};
        const ancMap={};(ancien&&ancien.lignes||[]).forEach(l=>{ancMap[l.id]=l});
        // colonne « agent / nom / collaborateur » : un nom inconnu de l'équipe = peut-être un nouvel agent
        const iAg=d.colonnes.findIndex(c=>/agent|collaborat|salari|employ|^nom|remplaçant|remplacant|intervenant/i.test(c));
        const inconnu=l=>{if(iAg<0)return "";const n=String(l.v[iAg]||"").trim();if(n.length<4||/^(x|-|vacant|à pourvoir|a pourvoir|libre|tbd|\?)$/i.test(n))return "";return ssAgentsDansTexte(n,connus).length?"":n};
        d.lignes.forEach(l=>{
          if(!(l.id in anciensSigs)){
            let ag=ssAgentsDansTexte(l.v.join(" "),connus);
            const nv=inconnu(l);if(nv&&!ag.length){ag=[nv];nouveaux.push({feuille:f.nom,type:"inconnu",texte:"« "+nv+" » apparaît dans le planning mais n'est pas dans ton équipe — nouvel agent, intérimaire ou remplaçant ? Crée sa fiche d'intégration si besoin.",agent:nv});return}
            nouveaux.push({feuille:f.nom,type:"ajout",texte:"Nouvelle ligne : "+label(l)+(l.v.filter(Boolean).length>1?" ("+l.v.filter(Boolean).slice(0,5).join(" · ").slice(0,160)+")":""),agent:ag.join(", ")});
          }else if(anciensSigs[l.id]!==sigs[l.id]){
            const a=ancMap[l.id];let detail="";
            if(a&&a.v){const ch=[];d.colonnes.forEach((c,i)=>{const av=(a.v[(ancien.colonnes||[]).indexOf(c)]||"");if(av!==(l.v[i]||""))ch.push(c+" : "+(av||"∅")+" → "+(l.v[i]||"∅"))});detail=ch.slice(0,4).join(" ; ")}
            const ag=ssAgentsDansTexte(l.v.join(" ")+" "+(a?a.v.join(" "):""),connus);
            nouveaux.push({feuille:f.nom,type:"modif",texte:"Modifié : "+label(l)+(detail?" — "+detail:""),agent:ag.join(", ")});
          }
        });
        Object.keys(anciensSigs).forEach(id=>{if(!(id in sigs)){const a=ancMap[id];const ag=a?ssAgentsDansTexte(a.v.join(" "),connus):[];nouveaux.push({feuille:f.nom,type:"suppr",texte:"Ligne supprimée"+(a?" : "+label(a):""),agent:ag.join(", ")})}});
        // agents qui n'apparaissent plus du tout dans la feuille
        const vus=new Set(ssAgentsDansTexte(d.lignes.map(l=>l.v.join(" ")).join(" \n "),connus));
        (s.agentsVus[f.id]||[]).forEach(n=>{if(!vus.has(n))nouveaux.push({feuille:f.nom,type:"disparu",texte:n+" n'apparaît plus dans la feuille « "+f.nom+" » — départ, changement de club ou simple mise à jour du planning ? À vérifier.",agent:n})});
        s.agentsVus[f.id]=[...vus];
      }else{
        s.agentsVus[f.id]=ssAgentsDansTexte(d.lignes.map(l=>l.v.join(" ")).join(" \n "),connus);
      }
      s.sigs[f.id]=sigs;s.lastSync[f.id]=new Date().toISOString();
      _ssCache[f.id]={nom:d.nom,colonnes:d.colonnes,lignes:d.lignes,principale:d.principale,recu:new Date().toISOString()};
    }catch(e){console.error("smartsheet:",e);_ssErreur=f.nom+" : "+ssErreurTexte(e);if(manuel)showToast("⚠ "+_ssErreur)}
  }
  ssSauverCache();
  if(nouveaux.length){
    const t=new Date().toISOString();
    nouveaux.forEach((m,i)=>s.mouvements.unshift(Object.assign({id:Date.now()+i,date:t,lu:false},m)));
    if(s.mouvements.length>150)s.mouvements=s.mouvements.slice(0,150);
    const agents=nouveaux.filter(m=>m.agent);
    if(agents.length)addNotification("👀 Mouvement agent — "+[...new Set(agents.map(m=>m.agent))].slice(0,4).join(", "),agents.slice(0,3).map(m=>m.texte).join(" · ").slice(0,220),"reminder");
    else addNotification("📋 Smartsheet : "+nouveaux.length+" changement(s)",nouveaux.slice(0,3).map(m=>m.feuille+" — "+m.texte).join(" · ").slice(0,220),"info");
    try{logChange("Smartsheet : "+nouveaux.length+" changement(s) détecté(s)")}catch(e){}
  }
  _ssBusy=false;
  try{saveData()}catch(e){}
  try{render()}catch(e){}
}
function ssSyncAuto(){
  try{
    const s=ssSettings();if(!s.feuilles.length||!firebase.auth().currentUser)return;
    const derniere=Math.min(...s.feuilles.map(f=>s.lastSync[f.id]?new Date(s.lastSync[f.id]).getTime():0));
    if(Date.now()-derniere>55*60*1000)ssSync(false);
  }catch(e){}
}

// ─── Signaux à vérifier sur les agents (faits, jamais des conclusions) ──
function ssSignaux(){
  const out=[];const s=ssSettings();
  // 1. noms trouvés dans Smartsheet qui ne sont ni dans l'équipe ni en intégration : impossible à détecter sans liste → on signale les lignes « nouvel agent » via mouvements
  // 2. agents de l'équipe absents de toutes les feuilles synchronisées depuis au moins une synchro
  if(s.feuilles.length&&Object.keys(s.agentsVus).length){
    const vus=new Set(Object.values(s.agentsVus).flat());
    const equipe=(DATA.team||[]).filter(t=>t.name&&t.name.trim().length>=4);
    const absents=equipe.filter(t=>!vus.has(t.name.trim()));
    if(absents.length&&absents.length<equipe.length)absents.slice(0,15).forEach(t=>out.push({agent:t.name,club:t.club,texte:"N'apparaît dans aucune feuille Smartsheet synchronisée — planning à jour ? départ non signalé ?"}));
  }
  // 3. mouvements non lus qui concernent un agent
  s.mouvements.filter(m=>!m.lu&&m.agent).slice(0,15).forEach(m=>out.push({agent:m.agent,club:"",texte:m.texte,mouvement:m.id}));
  // 4. intégration : fin de CDD sans décision dans 15 jours
  (DATA.integrations||[]).filter(a=>!a.archive&&a.dateSortie&&!a.decision&&/CDD|Étudiant/.test(a.contrat||"")).forEach(a=>{
    const d=Math.round((new Date(a.dateSortie+"T12:00:00")-new Date())/86400000);
    if(d>=0&&d<=15)out.push({agent:a.nom,club:a.club,texte:"Fin de CDD dans "+d+" j sans décision (renouvellement / fin)"});
  });
  // 5. congés sans solde à venir (souvent signe d'un projet personnel → à anticiper pour le planning)
  try{const t=claudeIso?claudeIso(new Date()):new Date().toISOString().slice(0,10);
    (DATA.absences||[]).filter(a=>a.type==="css"&&(a.dateFin||a.dateDebut)>=t&&a.statut!=="refusé").forEach(a=>out.push({agent:a.agentName||"",club:a.club,texte:"Congé sans solde du "+a.dateDebut+" au "+(a.dateFin||a.dateDebut)+" — anticiper le remplacement"}));
  }catch(e){}
  return out;
}

// ─── Onglet Smartsheet ──────────────────────────────────────────────────
function renderSmartsheetTab(){
  const s=ssSettings();
  const nonLus=s.mouvements.filter(m=>!m.lu).length;
  let h=`<div class="panel"><div class="panel-header"><span class="panel-title">📋 Smartsheet</span><div style="display:flex;gap:6px;flex-wrap:wrap">
    <button class="btn-secondary" style="font-size:11px" onclick="ssChoisirFeuilles()">⚙ Feuilles suivies</button>
    <button class="btn-add" onclick="ssSync(true)" ${_ssBusy||!s.feuilles.length?"disabled":""}>${_ssBusy?"⏳ Synchro…":"🔄 Actualiser"}</button></div></div>`;
  if(_ssErreur)h+=`<div style="padding:10px 16px;color:#991B1B;background:#FEF2F2;font-size:12px">⚠ ${ssEsc(_ssErreur)}</div>`;
  if(!s.feuilles.length)h+=`<div class="empty-state" style="padding:24px">Aucune feuille suivie. Clique sur « ⚙ Feuilles suivies » pour choisir tes feuilles Smartsheet (planning, remplacements…).<br><span style="font-size:12px;color:#9CA3AF">Il faut d'abord déployer la fonction Smartsheet (voir GUIDE_CLAUDE.md).</span></div>`;
  else h+=`<div style="padding:8px 16px;font-size:12px;color:#6B7280">${s.feuilles.map(f=>`<span style="margin-right:12px">📄 ${ssEsc(f.nom||f.id)} · ${s.lastSync[f.id]?"synchro "+new Date(s.lastSync[f.id]).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"jamais synchronisée"}</span>`).join("")} · actualisation auto toutes les heures</div>`;
  h+=`</div>`;
  // Signaux
  const sig=ssSignaux();
  h+=`<div class="panel" style="border-left:4px solid ${sig.length?"#F59E0B":"#16A34A"}"><div class="panel-header"><span class="panel-title">👀 Mouvements & signaux à vérifier</span><span class="badge" style="background:${sig.length?"#FEF3C7":"#D1FAE5"};color:${sig.length?"#92400E":"#065F46"}">${sig.length}</span></div>
    <div style="padding:4px 16px 4px;font-size:11px;color:#9CA3AF">Des faits repérés dans les données, à vérifier avec l'agent ou le planning. Ce ne sont jamais des conclusions.</div>
    ${sig.length?sig.map(x=>`<div class="panel-row"><div class="row-left"><div class="dot" style="background:#F59E0B"></div><div><div class="row-name">${ssEsc(x.agent)}${x.club?` <span class="club-code">${ssEsc(x.club)}</span>`:""}</div><div class="row-sub">${ssEsc(x.texte)}</div></div></div>${x.mouvement?`<button class="btn-secondary" style="font-size:10px;padding:3px 8px" onclick="ssMarquerLu(${x.mouvement})">Vu</button>`:""}</div>`).join(""):'<div class="empty-state" style="padding:14px;color:#16A34A">✓ Rien à signaler</div>'}</div>`;
  // Journal des mouvements
  h+=`<div class="panel"><div class="panel-header"><span class="panel-title">🕑 Journal des changements Smartsheet</span><div style="display:flex;gap:6px">${nonLus?`<button class="btn-secondary" style="font-size:11px" onclick="ssToutLu()">Tout marquer vu (${nonLus})</button>`:""}</div></div>
    ${s.mouvements.length?`<div style="max-height:320px;overflow:auto">${s.mouvements.slice(0,80).map(m=>`<div class="panel-row" style="opacity:${m.lu?.6:1}"><div class="row-left"><div class="dot" style="background:${{ajout:"#16A34A",modif:"#3B82F6",suppr:"#DC2626",disparu:"#F59E0B",inconnu:"#8B5CF6"}[m.type]||"#6B7280"}"></div><div><div class="row-name" style="font-size:13px">${ssEsc(m.texte)}</div><div class="row-sub">${ssEsc(m.feuille)} · ${new Date(m.date).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}${m.agent?" · 👤 "+ssEsc(m.agent):""}</div></div></div></div>`).join("")}</div>`:'<div class="empty-state" style="padding:14px">Aucun changement détecté pour l\'instant (la 1re synchro sert de référence).</div>'}</div>`;
  // Tableau de la feuille
  const ids=s.feuilles.map(f=>f.id).filter(id=>_ssCache[id]);
  if(ids.length){
    if(!ids.includes(_ssFeuille))_ssFeuille=ids[0];
    const c=_ssCache[_ssFeuille];const q=ssNorm(_ssFiltre);
    const clubQ=selectedClub!=="all"?ssNorm(selectedClub.split(" ")[0]):"";
    const lignes=c.lignes.filter(l=>{const t=ssNorm(l.v.join(" "));return(!q||t.includes(q))&&(!clubQ||t.includes(clubQ))});
    h+=`<div class="panel"><div class="panel-header"><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">${ids.map(id=>`<button class="filter-btn ${id===_ssFeuille?"active":""}" onclick="_ssFeuille='${id}';render()">${ssEsc(_ssCache[id].nom)}</button>`).join("")}</div>
      <input class="form-input" id="ssSearch" style="padding:6px 10px;font-size:12px;width:200px" placeholder="🔍 Agent, club, date…" value="${ssEsc(_ssFiltre)}" oninput="_ssFiltre=this.value;render();const e=document.getElementById('ssSearch');if(e){e.focus();e.setSelectionRange(e.value.length,e.value.length)}"></div>
      <div style="font-size:11px;color:#9CA3AF;padding:4px 16px">${lignes.length} ligne(s)${clubQ?" · filtre club « "+ssEsc(selectedClub)+" »":""}</div>
      <div style="overflow:auto;max-height:520px"><table class="data-table" style="font-size:12px"><thead><tr>${c.colonnes.map(t=>`<th>${ssEsc(t)}</th>`).join("")}</tr></thead><tbody>${lignes.slice(0,300).map(l=>`<tr>${l.v.map(x=>`<td>${ssEsc(x)}</td>`).join("")}</tr>`).join("")}</tbody></table></div></div>`;
  }
  return h;
}
window.ssMarquerLu=function(id){const m=ssSettings().mouvements.find(x=>x.id===id);if(m){m.lu=true;saveData();render()}};
window.ssToutLu=function(){ssSettings().mouvements.forEach(m=>m.lu=true);saveData();render()};
window.ssSync=ssSync;
window.ssChoisirFeuilles=async function(){
  const s=ssSettings();
  showModal(`<div class="form-title">📋 Feuilles Smartsheet suivies</div><div id="ssListe" style="font-size:13px;color:#6B7280">⏳ Chargement de tes feuilles…</div>
    <div class="form-group" style="margin-top:12px"><label class="form-label">Ou ajouter par identifiant (Smartsheet → Fichier → Propriétés → ID de la feuille)</label><div style="display:flex;gap:6px"><input class="form-input" id="ssIdManuel" placeholder="ex : 4583173393803140"><button class="btn-secondary" onclick="ssAjouterId()">Ajouter</button></div></div>
    <div class="form-actions"><button class="form-cancel" onclick="closeModal();render()">Fermer</button></div>`);
  const zone=()=>document.getElementById("ssListe");
  try{
    const r=await ssCall({action:"liste"});
    const f=(r.feuilles||[]).sort((a,b)=>String(b.modifie).localeCompare(String(a.modifie)));
    if(zone())zone().innerHTML=f.length?`<div style="max-height:45vh;overflow:auto">${f.map(x=>`<label style="display:flex;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid #F3F4F6"><input type="checkbox" ${s.feuilles.some(y=>y.id===x.id)?"checked":""} onchange="ssBasculer('${x.id}',${JSON.stringify(x.nom).replace(/"/g,"&quot;")},this.checked)"> ${ssEsc(x.nom)}</label>`).join("")}</div>`:"Aucune feuille accessible avec ce jeton.";
  }catch(e){if(zone())zone().innerHTML=`<span style="color:#991B1B">⚠ ${ssEsc(ssErreurTexte(e))}</span>`}
  s.feuilles.forEach(()=>{});
};
window.ssBasculer=function(id,nom,on){
  const s=ssSettings();
  if(on&&!s.feuilles.some(f=>f.id===id))s.feuilles.push({id,nom});
  if(!on){s.feuilles=s.feuilles.filter(f=>f.id!==id);delete s.sigs[id];delete s.agentsVus[id];delete _ssCache[id];ssSauverCache()}
  saveData();
};
window.ssAjouterId=function(){
  const v=(document.getElementById("ssIdManuel").value||"").replace(/[^0-9]/g,"");
  if(!v){showToast("⚠ Identifiant invalide");return}
  ssBasculer(v,"Feuille "+v,true);closeModal();render();ssSync(true);
};
// Pour l'assistant IA : recherche dans les feuilles en cache
function ssRecherche(feuille,recherche){
  const s=ssSettings();const q=ssNorm(recherche||"");
  const ids=s.feuilles.map(f=>f.id).filter(id=>_ssCache[id]&&(!feuille||ssNorm(_ssCache[id].nom).includes(ssNorm(feuille))));
  if(!ids.length)return "Aucune feuille Smartsheet synchronisée"+(feuille?" ne correspond à « "+feuille+" »":"")+".";
  const out=[];
  ids.forEach(id=>{const c=_ssCache[id];c.lignes.filter(l=>!q||ssNorm(l.v.join(" ")).includes(q)).slice(0,40-out.length).forEach(l=>out.push(c.nom+" | "+c.colonnes.map((t,i)=>l.v[i]?t+": "+l.v[i]:"").filter(Boolean).join(" ; ")))});
  return out.length?out.join("\n"):"Aucune ligne ne correspond.";
}
function ssResumeContexte(){
  const s=ssSettings();if(!s.feuilles.length)return [];
  const l=[];
  s.feuilles.forEach(f=>{const c=_ssCache[f.id];l.push("Feuille « "+(f.nom||f.id)+" » : "+(c?c.lignes.length+" lignes, colonnes "+c.colonnes.slice(0,12).join(", "):"pas encore synchronisée")+(s.lastSync[f.id]?" · synchro "+s.lastSync[f.id].slice(0,16).replace("T"," "):""))});
  s.mouvements.slice(0,15).forEach(m=>l.push("Changement "+m.date.slice(0,16).replace("T"," ")+" · "+m.feuille+" · "+m.texte+(m.agent?" · agent : "+m.agent:"")+(m.lu?"":" (non vu)")));
  ssSignaux().slice(0,15).forEach(x=>l.push("Signal à vérifier · "+x.agent+" · "+x.texte));
  return l;
}

// ═══ DOSSIER D'IMPORTS SURVEILLÉ (PC : Chrome / Edge) ═══════════════════
let _diHandle=null,_diEtat="",_diFile=[],_diScan=false;
const DI_DB="bf_dossier_imports",DI_LS="bf_di_vus";
function diDispo(){return typeof window.showDirectoryPicker==="function"}
function diIDB(){return new Promise((res,rej)=>{const r=indexedDB.open(DI_DB,1);r.onupgradeneeded=()=>r.result.createObjectStore("h");r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})}
async function diSauverHandle(h){const db=await diIDB();await new Promise(r=>{const tx=db.transaction("h","readwrite");tx.objectStore("h").put(h,"dossier");tx.oncomplete=r;tx.onerror=r})}
async function diLireHandle(){try{const db=await diIDB();return await new Promise(r=>{const tx=db.transaction("h","readonly");const q=tx.objectStore("h").get("dossier");q.onsuccess=()=>r(q.result||null);q.onerror=()=>r(null)})}catch(e){return null}}
function diVus(){try{return JSON.parse(localStorage.getItem(DI_LS)||"{}")}catch(e){return {}}}
function diMarquerVu(cle){const v=diVus();v[cle]=new Date().toISOString();try{localStorage.setItem(DI_LS,JSON.stringify(v))}catch(e){}}
window.diChoisir=async function(){
  if(!diDispo()){showToast("📂 Disponible sur PC avec Chrome ou Edge uniquement");return}
  try{
    const h=await window.showDirectoryPicker({id:"bf-imports",mode:"read"});
    _diHandle=h;await diSauverHandle(h);
    // les fichiers déjà présents ne sont pas réimportés : seuls les nouveaux comptent
    const v=diVus();for await (const [nom,e] of h.entries()){if(e.kind==="file"&&/\.(xlsx|xls|csv)$/i.test(nom)){const f=await e.getFile();v[nom+"|"+f.lastModified]="initial"}}
    try{localStorage.setItem(DI_LS,JSON.stringify(v))}catch(e){}
    _diEtat="ok";showToast("📂 Dossier « "+h.name+" » surveillé : les prochains fichiers Excel seront importés");render();
  }catch(e){if(e&&e.name!=="AbortError")showToast("⚠ "+e.message)}
};
window.diReautoriser=async function(){
  if(!_diHandle)_diHandle=await diLireHandle();if(!_diHandle){diChoisir();return}
  try{const p=await _diHandle.requestPermission({mode:"read"});_diEtat=p==="granted"?"ok":"refus";render();if(_diEtat==="ok")diScanner(true)}catch(e){showToast("⚠ "+e.message)}
};
async function diInit(){
  if(!diDispo())return;
  _diHandle=await diLireHandle();if(!_diHandle){_diEtat="";return}
  try{const p=await _diHandle.queryPermission({mode:"read"});_diEtat=p==="granted"?"ok":"a_reautoriser"}catch(e){_diEtat="a_reautoriser"}
  if(_diEtat==="ok")diScanner(false);
  try{if(activeTab==="imports"||activeTab==="today")render()}catch(e){}
}
// Devine le type d'un fichier d'après ses en-têtes
async function diType(file){
  try{
    if(!window.XLSX){const ok=await loadXLSX();if(!ok)return "inconnu"}
    const wb=XLSX.read(await file.arrayBuffer(),{type:"array",sheetRows:30});
    const txt=ssNorm(wb.SheetNames.map(n=>XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,defval:""}).slice(0,25).map(r=>r.join(" ")).join(" ")).join(" "));
    if(/absence|time off|conge|leave/.test(txt)&&/debut|start|date/.test(txt))return "absences";
    if(/document|piece/.test(txt)&&/statut|status|signe/.test(txt))return "documents";
    if(/(arrivee|entree|embauche|hire)/.test(txt)&&/(nom|name|agent)/.test(txt))return "agents";
    return "inconnu";
  }catch(e){return "inconnu"}
}
async function diScanner(manuel){
  if(_diScan||!_diHandle||_diEtat!=="ok")return;
  _diScan=true;
  try{
    const vus=diVus();const nouveaux=[];
    for await (const [nom,e] of _diHandle.entries()){
      if(e.kind!=="file"||!/\.(xlsx|xls|csv)$/i.test(nom)||nom.startsWith("~$"))continue;
      const f=await e.getFile();const cle=nom+"|"+f.lastModified;
      if(vus[cle]||_diFile.some(x=>x.cle===cle))continue;
      nouveaux.push({cle,nom,file:f,type:await diType(f)});
    }
    if(nouveaux.length){
      _diFile.push(...nouveaux);
      addNotification("📂 "+nouveaux.length+" nouveau(x) fichier(s) à importer",nouveaux.map(n=>n.nom+" ("+{absences:"absences Workday",documents:"documents agents",agents:"agents / intégration",inconnu:"type non reconnu"}[n.type]+")").join(" · "),"info");
      diSuivant();
    }else if(manuel)showToast("📂 Aucun nouveau fichier");
  }catch(e){console.error("dossier imports:",e);if(/permission|denied/i.test(String(e)))_diEtat="a_reautoriser"}
  _diScan=false;try{render()}catch(e){}
}
window.diScanner=diScanner;
// Ouvre l'aperçu d'import du premier fichier en attente (tu valides dans la fenêtre habituelle)
window.diSuivant=function(){
  const x=_diFile.find(f=>!f.ouvert);if(!x)return;
  if(document.querySelector("#modalContainer .form-overlay"))return; // une fenêtre est déjà ouverte
  x.ouvert=true;diMarquerVu(x.cle);
  if(x.type==="absences"&&typeof processAbsencesImport==="function"){activeTab="absences";render();processAbsencesImport(x.file)}
  else if((x.type==="documents"||x.type==="agents")&&typeof integProcessImport==="function"){activeTab="integration";render();integProcessImport(x.file)}
  else showToast("📂 "+x.nom+" : type non reconnu — importe-le depuis l'onglet adapté");
  _diFile=_diFile.filter(f=>f!==x);
};
window.diIgnorer=function(cle){diMarquerVu(cle);_diFile=_diFile.filter(f=>f.cle!==cle);render()};
// Encart (onglet Import et Aujourd'hui)
function diPanneau(){
  if(!diDispo())return `<div class="panel" style="padding:12px 16px;font-size:12px;color:#6B7280">📂 Le dossier d'imports surveillé fonctionne sur PC avec Chrome ou Edge.</div>`;
  const st=_diEtat==="ok"?`✅ Dossier « ${ssEsc(_diHandle&&_diHandle.name)} » surveillé (toutes les 5 min)`:_diEtat==="a_reautoriser"?"⏸ Autorisation à renouveler (sécurité du navigateur)":"Aucun dossier choisi";
  return `<div class="panel" style="border-left:4px solid #0D9488"><div class="panel-header"><span class="panel-title">📂 Dossier d'imports automatique</span><div style="display:flex;gap:6px;flex-wrap:wrap">
    ${_diEtat==="a_reautoriser"?`<button class="btn-add" onclick="diReautoriser()">🔓 Réautoriser</button>`:""}${_diEtat==="ok"?`<button class="btn-secondary" style="font-size:11px" onclick="diScanner(true)">🔄 Vérifier maintenant</button>`:""}<button class="btn-secondary" style="font-size:11px" onclick="diChoisir()">${_diHandle?"Changer de dossier":"📂 Choisir le dossier"}</button></div></div>
    <div style="padding:8px 16px 12px;font-size:12px;color:#6B7280">${st}<br>Dépose tes exports Excel dans ce dossier (absences Workday, liste d'agents, documents) : le dashboard les repère, reconnaît leur type et ouvre l'aperçu d'import. Tu n'as plus qu'à valider.</div>
    ${_diFile.length?_diFile.map(f=>`<div class="panel-row"><div class="row-left"><div><div class="row-name">${ssEsc(f.nom)}</div><div class="row-sub">${{absences:"Absences Workday",documents:"Documents agents",agents:"Agents / intégration",inconnu:"Type non reconnu"}[f.type]}</div></div></div><div style="display:flex;gap:4px"><button class="btn-secondary" style="font-size:11px" onclick="diSuivant()">Importer</button><button class="btn-secondary" style="font-size:11px" onclick="diIgnorer('${ssEsc(f.cle).replace(/'/g,"\\'")}')">Ignorer</button></div></div>`).join(""):""}</div>`;
}

// ─── Démarrage ──────────────────────────────────────────────────────────
(function(){
  setTimeout(()=>{ssSyncAuto();diInit()},6000);
  setInterval(ssSyncAuto,10*60*1000);
  setInterval(()=>{if(_diEtat==="ok")diScanner(false)},5*60*1000);
  // quand une fenêtre d'import se ferme, on enchaîne sur le fichier suivant
  setInterval(()=>{if(_diFile.some(f=>!f.ouvert)&&!document.querySelector("#modalContainer .form-overlay"))diSuivant()},4000);
})();

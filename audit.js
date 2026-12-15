// ═══════════════════════════════════════════════════════════════════════
// AUDITS CLUBS : calendrier des audits (fin de mois), points à corriger
// issus des rapports (ex. rapport de Florian), rappels le 10 et le 20
// ═══════════════════════════════════════════════════════════════════════
function auditData(){
  if(!DATA.audits)DATA.audits={};
  const A=DATA.audits;
  if(!A.clubs)A.clubs={};
  if(!Array.isArray(A.points))A.points=[];
  if(!Array.isArray(A.rapports))A.rapports=[];
  if(!A.rappels)A.rappels={jours:[10,20],heure:"09:00",crees:[]};
  if(!Array.isArray(A.rappels.crees))A.rappels.crees=[];
  return A;
}
function auditIso(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
function auditToday(){return auditIso(new Date())}
function auditFinDeMois(ref){const d=ref?new Date(ref+"T12:00:00"):new Date();return auditIso(new Date(d.getFullYear(),d.getMonth()+1,0,12))}
function auditJoursAvant(iso){if(!iso)return null;const a=new Date(auditToday()+"T12:00:00"),b=new Date(iso+"T12:00:00");return Math.round((b-a)/86400000)}
function auditEsc(s){return typeof otEsc==="function"?otEsc(s):String(s==null?"":s)}
function auditFr(iso){return typeof otFr==="function"?otFr(iso):(iso||"—")}
function auditKP(club){if(!club||club==="Tous")return "Tous les clubs";return typeof otKP==="function"?otKP(club):club}
function auditClubInfo(club){const A=auditData();if(!A.clubs[club])A.clubs[club]={};return A.clubs[club]}
// Prochain audit : la date saisie si elle est à venir, sinon la fin du mois en cours
function auditProchain(club){const c=auditData().clubs[club]||{};if(c.prochain&&c.prochain>=auditToday())return c.prochain;return auditFinDeMois()}
function auditPointsOuverts(club){return auditData().points.filter(p=>p.statut!=="corrige"&&(!club||p.club===club||p.club==="Tous"))}

// ═══ RAPPELS AUTOMATIQUES : le 10 et le 20 de chaque mois, 9h ═══
function auditCheck(){
  try{
    if(typeof DATA==="undefined"||!DATA)return;
    const A=auditData();const R=A.rappels;const now=new Date();
    const y=now.getFullYear(),m=now.getMonth();const auj=auditToday();let cree=0;
    (R.jours||[10,20]).forEach(j=>{
      const d=auditIso(new Date(y,m,j,12));
      if(d<auj||R.crees.includes(d))return;
      if(!DATA.reminders)DATA.reminders=[];
      if(DATA.reminders.some(r=>r.auditKey===d)){R.crees.push(d);return}
      const fin=auditFr(auditFinDeMois(d));
      DATA.reminders.push({id:Date.now()+cree,title:"🔍 Point audits — tous les clubs : vérifier les points à corriger avant l'audit de fin de mois ("+fin+")",datetime:d+"T"+(R.heure||"09:00"),priority:"haute",club:"Tous",done:false,created:new Date().toISOString(),auditKey:d});
      R.crees.push(d);cree++;
    });
    R.crees=R.crees.slice(-24);
    if(cree){if(typeof logChange==="function")logChange("Audits : "+cree+" rappel(s) de point audit créé(s) (10 et 20 du mois)");saveData()}
  }catch(e){console.log("auditCheck",e)}
}

// ═══ ACTIONS ═══
window.auditAjouterPoint=function(id){
  const A=auditData();const p=id?A.points.find(x=>x.id===id):null;
  const clubs=(DATA.clubs||[]).map(c=>c.name);
  const fc=typeof selectedClub!=="undefined"&&selectedClub!=="all"?selectedClub:"";
  const club=p?p.club:(fc||clubs[0]||"Tous");
  showModal(`<div class="form-title">${p?"✏️ Modifier le point d'audit":"➕ Point d'audit à corriger"}</div>
    <div class="form-group"><label class="form-label">Club</label><select class="form-input" id="auClub"><option value="Tous" ${club==="Tous"?"selected":""}>Tous les clubs</option>${clubs.map(c=>`<option value="${auditEsc(c)}" ${c===club?"selected":""}>${auditEsc(auditKP(c))}</option>`).join("")}</select></div>
    <div class="form-group"><label class="form-label">Point à corriger *</label><textarea class="form-input" id="auPoint" rows="3" placeholder="Ex. : affichage des tarifs non à jour à l'accueil">${p?auditEsc(p.point):""}</textarea></div>
    <div class="form-group"><label class="form-label">Catégorie</label><input class="form-input" id="auCat" list="auCats" value="${p?auditEsc(p.categorie||""):""}" placeholder="Hygiène, Sécurité, Accueil, Équipement, Affichage…"><datalist id="auCats"><option>Hygiène</option><option>Sécurité</option><option>Accueil</option><option>Équipement</option><option>Affichage</option><option>Administratif</option></datalist></div>
    <div class="form-group"><label class="form-label">Source</label><input class="form-input" id="auSrc" value="${p?auditEsc(p.source||""):"Rapport d'audit (Florian)"}"></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Date de l'audit</label><input class="form-input" type="date" id="auDate" value="${p?(p.dateAudit||""):""}"></div>
    <div class="form-group" style="flex:1;min-width:140px"><label class="form-label">À corriger avant le</label><input class="form-input" type="date" id="auEch" value="${p?(p.echeance||""):auditFinDeMois()}"></div></div>
    <div class="form-group"><label class="form-label">Priorité</label><select class="form-input" id="auPrio">${["normale","haute","urgent"].map(x=>`<option ${p&&p.priorite===x?"selected":""}>${x}</option>`).join("")}</select></div>
    <div class="form-actions"><button class="btn-secondary" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="auditEnregistrerPoint(${p?`'${p.id}'`:"null"})">Enregistrer</button></div>`);
};
window.auditEnregistrerPoint=function(id){
  const v=k=>(document.getElementById(k)||{}).value||"";
  const point=v("auPoint").trim();if(!point){alert("Indique le point à corriger");return}
  const A=auditData();let p=id?A.points.find(x=>x.id===id):null;
  const champs={club:v("auClub")||"Tous",point,categorie:v("auCat").trim(),source:v("auSrc").trim(),dateAudit:v("auDate"),echeance:v("auEch"),priorite:v("auPrio")||"normale"};
  if(p)Object.assign(p,champs);
  else{p=Object.assign({id:Date.now()+"_"+Math.random().toString(36).slice(2,6),statut:"a_faire",cree:new Date().toISOString()},champs);A.points.unshift(p)}
  logChange("Audit "+(id?"modifié":"ajouté")+" : "+auditKP(p.club)+" — "+point.slice(0,60));
  saveData();closeModal();render();
};
window.auditStatut=function(id,st){
  const p=auditData().points.find(x=>x.id===id);if(!p)return;
  p.statut=st;if(st==="corrige")p.corrigeLe=auditToday();else delete p.corrigeLe;
  logChange("Audit : "+auditKP(p.club)+" — « "+p.point.slice(0,50)+" » → "+({a_faire:"à faire",en_cours:"en cours",corrige:"corrigé"}[st]||st));
  saveData();render();
};
window.auditSupprimer=function(id){if(!confirm("Supprimer ce point d'audit ?"))return;const A=auditData();const p=A.points.find(x=>x.id===id);A.points=A.points.filter(x=>x.id!==id);logChange("Audit supprimé : "+(p?p.point.slice(0,60):""));saveData();render()};
window.auditDatesClub=function(club){
  const c=auditClubInfo(club);
  showModal(`<div class="form-title">📅 Audits — ${auditEsc(auditKP(club))}</div>
    <div class="form-group"><label class="form-label">Dernier audit</label><input class="form-input" type="date" id="auDer" value="${c.dernier||""}"></div>
    <div class="form-group"><label class="form-label">Résultat / score du dernier audit</label><input class="form-input" id="auScore" value="${auditEsc(c.score||"")}" placeholder="Ex. : 82 %"></div>
    <div class="form-group"><label class="form-label">Prochain audit</label><input class="form-input" type="date" id="auProch" value="${c.prochain||auditFinDeMois()}"><div style="font-size:11px;color:#9CA3AF;margin-top:4px">Par défaut : fin du mois en cours</div></div>
    <div class="form-group"><label class="form-label">Note</label><textarea class="form-input" id="auNote" rows="2">${auditEsc(c.note||"")}</textarea></div>
    <div class="form-actions"><button class="btn-secondary" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="auditEnregistrerDates('${club.replace(/'/g,"\\'")}')">Enregistrer</button></div>`);
};
window.auditEnregistrerDates=function(club){
  const v=k=>(document.getElementById(k)||{}).value||"";const c=auditClubInfo(club);
  c.dernier=v("auDer");c.score=v("auScore").trim();c.prochain=v("auProch");c.note=v("auNote").trim();
  logChange("Audit : dates mises à jour pour "+auditKP(club));saveData();closeModal();render();
};
window.auditAjouterRapport=function(){
  const clubs=(DATA.clubs||[]).map(c=>c.name);
  showModal(`<div class="form-title">📄 Rapport d'audit reçu</div>
    <div class="form-group"><label class="form-label">Club</label><select class="form-input" id="arClub"><option value="Tous">Tous les clubs</option>${clubs.map(c=>`<option value="${auditEsc(c)}">${auditEsc(auditKP(c))}</option>`).join("")}</select></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Date du rapport</label><input class="form-input" type="date" id="arDate" value="${auditToday()}"></div>
    <div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Rédigé par</label><input class="form-input" id="arAuteur" value="Florian Gallo"></div></div>
    <div class="form-group"><label class="form-label">Résumé</label><textarea class="form-input" id="arResume" rows="3" placeholder="Points principaux du rapport"></textarea></div>
    <div class="form-group"><label class="form-label">Lien (optionnel)</label><input class="form-input" id="arLien" placeholder="https://…"></div>
    <div class="form-actions"><button class="btn-secondary" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="auditEnregistrerRapport()">Enregistrer</button></div>`);
};
window.auditEnregistrerRapport=function(){
  const v=k=>(document.getElementById(k)||{}).value||"";const A=auditData();
  const r={id:Date.now()+"",club:v("arClub")||"Tous",date:v("arDate")||auditToday(),auteur:v("arAuteur").trim(),resume:v("arResume").trim(),lien:v("arLien").trim()};
  A.rapports.unshift(r);A.rapports=A.rapports.slice(0,50);
  logChange("Rapport d'audit enregistré : "+auditKP(r.club)+" ("+auditFr(r.date)+")");saveData();closeModal();render();
};
window.auditSupprimerRapport=function(id){if(!confirm("Supprimer ce rapport ?"))return;const A=auditData();A.rapports=A.rapports.filter(r=>r.id!==id);saveData();render()};
window.auditVoirCorriges=function(v){window._auditCorr=v;render()};

// ═══ AFFICHAGE ═══
function auditRender(){
  const A=auditData();const auj=auditToday();
  const fc=typeof selectedClub!=="undefined"&&selectedClub!=="all"?selectedClub:null;
  const clubs=(DATA.clubs||[]).filter(c=>!fc||c.name===fc);
  const okClub=p=>!fc||p.club===fc||p.club==="Tous";
  // Prochains rappels 10 / 20
  const now=new Date();const proch=[];
  for(let k=0;k<2&&proch.length<2;k++){(A.rappels.jours||[10,20]).forEach(j=>{const d=auditIso(new Date(now.getFullYear(),now.getMonth()+k,j,12));if(d>=auj&&proch.length<2)proch.push(d)})}
  const ouverts=A.points.filter(p=>p.statut!=="corrige"&&okClub(p));
  const enRetard=ouverts.filter(p=>p.echeance&&p.echeance<auj);
  const entete=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🔍 Audits clubs</span><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn-add" onclick="auditAjouterPoint()">➕ Point à corriger</button><button class="btn-secondary" onclick="auditAjouterRapport()">📄 Rapport reçu</button></div></div>
    <div style="padding:10px 20px;font-size:12px;color:#6B7280;line-height:1.6">Audit complet de chaque club à la fin du mois. Un rappel « Point audits » est créé automatiquement le <strong>10</strong> et le <strong>20</strong> de chaque mois à 9h pour vérifier les points à corriger avant l'audit.${proch.length?` Prochains rappels : <strong>${proch.map(auditFr).join(" et ")}</strong>.`:""}</div>
    <div class="stats-grid" style="padding:0 20px 14px"><div class="stat-card"><div class="stat-label">Points à corriger</div><div class="stat-value" style="color:#F59E0B">${ouverts.length}</div></div><div class="stat-card"><div class="stat-label">En retard</div><div class="stat-value" style="color:${enRetard.length?"#DC2626":"#16A34A"}">${enRetard.length}</div></div><div class="stat-card"><div class="stat-label">Prochain audit</div><div class="stat-value" style="font-size:18px">${auditFr(auditFinDeMois())}</div></div></div></div>`;
  // Calendrier par club
  const lignesClubs=clubs.map(c=>{const i=A.clubs[c.name]||{};const pr=auditProchain(c.name);const j=auditJoursAvant(pr);const n=auditPointsOuverts(c.name).length;
    const coul=j!==null&&j<=5?"#DC2626":j!==null&&j<=12?"#F59E0B":"#16A34A";
    return `<tr><td><strong>${auditEsc(auditKP(c.name))}</strong></td><td>${i.dernier?auditFr(i.dernier):"—"}${i.score?` · ${auditEsc(i.score)}`:""}</td><td><span style="color:${coul};font-weight:600">${auditFr(pr)}</span> <span style="font-size:11px;color:#9CA3AF">(${j===0?"aujourd'hui":j===1?"demain":"J-"+j})</span></td><td>${n?`<span class="tab-badge" style="background:#F59E0B;position:static">${n}</span>`:"✓"}</td><td><button class="btn-secondary" style="font-size:11px" onclick="auditDatesClub('${c.name.replace(/'/g,"\\'")}')">📅 Dates</button></td></tr>`}).join("");
  const calendrier=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">📅 Calendrier des audits</span></div><div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Club</th><th>Dernier audit</th><th>Prochain audit</th><th>Points ouverts</th><th></th></tr></thead><tbody>${lignesClubs}</tbody></table></div></div>`;
  // Points à corriger
  const ordre={urgent:0,haute:1,normale:2};
  const tri=[...ouverts].sort((a,b)=>(a.echeance||"9999").localeCompare(b.echeance||"9999")||(ordre[a.priorite]||2)-(ordre[b.priorite]||2));
  const libSt={a_faire:"À faire",en_cours:"En cours",corrige:"Corrigé"};
  const carte=p=>{const ret=p.echeance&&p.echeance<auj&&p.statut!=="corrige";const coul=p.statut==="corrige"?"#16A34A":ret?"#DC2626":p.statut==="en_cours"?"#3B82F6":"#F59E0B";
    return `<div class="panel-row" style="align-items:flex-start;gap:10px;flex-wrap:wrap"><div class="row-left" style="align-items:flex-start"><div class="dot" style="background:${coul};margin-top:6px"></div><div>
      <div class="row-name">${auditEsc(auditKP(p.club))}${p.categorie?` · ${auditEsc(p.categorie)}`:""}${p.priorite&&p.priorite!=="normale"?` · <span style="color:#DC2626">${auditEsc(p.priorite)}</span>`:""}</div>
      <div style="font-size:13px;margin:2px 0">${auditEsc(p.point)}</div>
      <div class="row-sub">${libSt[p.statut]||p.statut}${p.echeance?` · avant le ${auditFr(p.echeance)}${ret?" (en retard)":""}`:""}${p.dateAudit?` · audit du ${auditFr(p.dateAudit)}`:""}${p.source?` · ${auditEsc(p.source)}`:""}${p.corrigeLe?` · corrigé le ${auditFr(p.corrigeLe)}`:""}</div></div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${p.statut!=="corrige"?`${p.statut==="a_faire"?`<button class="btn-secondary" style="font-size:11px" onclick="auditStatut('${p.id}','en_cours')">▶ En cours</button>`:""}<button class="form-submit" style="padding:5px 10px;font-size:11px" onclick="auditStatut('${p.id}','corrige')">✓ Corrigé</button>`:`<button class="btn-secondary" style="font-size:11px" onclick="auditStatut('${p.id}','a_faire')">↺ Rouvrir</button>`}<button class="btn-secondary" style="font-size:11px" onclick="auditAjouterPoint('${p.id}')">✏️</button><button class="btn-danger" style="font-size:11px;padding:4px 8px" onclick="auditSupprimer('${p.id}')">✕</button></div></div>`};
  const points=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🛠 Points à corriger (${tri.length})</span></div>${tri.map(carte).join("")||'<div class="empty-state" style="padding:16px">Aucun point en attente. Ajoute les points du rapport d\'audit avec « ➕ Point à corriger ».</div>'}</div>`;
  const corr=A.points.filter(p=>p.statut==="corrige"&&okClub(p));const voir=!!window._auditCorr;
  const corriges=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">✅ Corrigés (${corr.length})</span><label style="font-size:12px"><input type="checkbox" ${voir?"checked":""} onchange="auditVoirCorriges(this.checked)"> Afficher</label></div>${voir?corr.map(carte).join(""):""}</div>`;
  const rap=A.rapports.filter(okClub);
  const rapports=`<div class="panel"><div class="panel-header"><span class="panel-title">📄 Rapports d'audit (${rap.length})</span></div>${rap.map(r=>`<div class="panel-row" style="align-items:flex-start;gap:10px"><div class="row-left" style="align-items:flex-start"><div class="dot" style="background:#8B5CF6;margin-top:6px"></div><div><div class="row-name">${auditEsc(auditKP(r.club))} · ${auditFr(r.date)}${r.auteur?` · ${auditEsc(r.auteur)}`:""}</div>${r.resume?`<div class="row-sub" style="white-space:pre-wrap">${auditEsc(r.resume)}</div>`:""}${r.lien?`<div class="row-sub"><a href="${auditEsc(r.lien)}" target="_blank" rel="noopener">Ouvrir le rapport</a></div>`:""}</div></div><button class="btn-danger" style="font-size:11px;padding:4px 8px" onclick="auditSupprimerRapport('${r.id}')">✕</button></div>`).join("")||'<div class="empty-state" style="padding:16px">Aucun rapport enregistré</div>'}</div>`;
  return entete+calendrier+points+corriges+rapports;
}
window.OUTILS_TABS=window.OUTILS_TABS||{};window.OUTILS_TABS.audit=auditRender;
if(typeof otBadge==="function"){const _auBadge=otBadge;otBadge=function(id){if(id==="audit"){try{const auj=auditToday();const n=auditData().points.filter(p=>p.statut!=="corrige").length;const r=auditData().points.some(p=>p.statut!=="corrige"&&p.echeance&&p.echeance<auj);return n?`<span class="tab-badge" style="background:${r?"#DC2626":"#8B5CF6"}">${n}</span>`:""}catch(e){return ""}}return _auBadge(id)}}

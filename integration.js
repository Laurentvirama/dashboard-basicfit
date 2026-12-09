// ═══════════════════════════════════════════════════════════════════════
// MODULE INTÉGRATION — suivi des nouveaux agents (CDD, CDI, saisonniers…)
// Chargé AVANT app.js (index.html). Les fonctions sont appelées après le
// chargement complet : DATA et les helpers d'app.js existent alors.
//
// Données : DATA.integrations[] = {
//   id, nom, club, poste, contrat, heures, dateArrivee, dateSortie, tuteur,
//   ficheposte:{remise, signee, date},
//   formations:[{id,label,echeance,faite,dateFaite}],
//   etapes:[{id,label,faite,date}],
//   documents:[{id,type,statut,date,lien,note}],
//   decision:"" | "renouveler" | "cdi" | "fin",  notes, archive, teamId
// }
// DATA.integSettings = {formations:[{label,jours}], etapes:[label], alerteFinJours:[30,15,7]}
//
// COFFRE-FORT : on n'enregistre PAS les fichiers eux-mêmes dans ce dashboard
// (données RH personnelles → elles restent dans les outils Basic-Fit :
// PeopleDoc / Workday / espace partagé). Ici : statut de signature + date +
// lien vers l'emplacement officiel du document.
// ═══════════════════════════════════════════════════════════════════════

const INTEG_CONTRATS=[
  {id:"CDD",label:"CDD",color:"#F59E0B"},
  {id:"CDD remplacement",label:"CDD de remplacement",color:"#EA580C"},
  {id:"CDI",label:"CDI",color:"#16A34A"},
  {id:"Étudiant",label:"Contrat étudiant",color:"#3B82F6"},
  {id:"Intérim",label:"Intérim (Side…)",color:"#8B5CF6"},
  {id:"Alternance",label:"Alternance / stage",color:"#0EA5E9"},
];
// Formations par défaut — libellés et délais modifiables dans « ⚙ Paramètres » du module
const INTEG_FORMATIONS_DEFAUT=[
  {label:"Consignes de sécurité, incendie & évacuation du club",jours:1},
  {label:"Procédures d'ouverture / fermeture du club",jours:3},
  {label:"Accueil & service aux membres",jours:7},
  {label:"Outils : planning, badgeuse, ticketing",jours:7},
  {label:"Hygiène & contrôle des espaces",jours:14},
  {label:"Formations e-learning obligatoires",jours:30},
];
const INTEG_ETAPES_DEFAUT=[
  "Contrat signé et remis à l'agent (CDD : sous 2 jours ouvrables)",
  "Fiche de poste remise et expliquée",
  "Règlement intérieur remis",
  "Tenue remise (t-shirts / sweat)",
  "Badge, codes et accès outils (Workday, planning)",
  "Visite du club & présentation de l'équipe / du tuteur",
  "Point d'étape à J+7",
  "Point avant la fin de la période d'essai",
  "Visite d'information et de prévention (médecine du travail) — organisée par les RH",
];
const INTEG_DOCS=["Contrat de travail","Avenant / renouvellement","Fiche de poste","Règlement intérieur (accusé de réception)","Charte informatique / outils","Remise de tenue","DPAE (vérifiée par les RH)","Pièce d'identité / titre (vérif. RH)","Visite d'information et de prévention","Autre document"];
const INTEG_DOC_STATUTS=[
  {id:"a_signer",label:"À signer / à fournir",color:"#DC2626"},
  {id:"envoye",label:"Envoyé / en attente",color:"#F59E0B"},
  {id:"signe",label:"Signé",color:"#16A34A"},
  {id:"archive",label:"Signé & classé",color:"#0D9488"},
];
let _integShowArchive=false;
let _integOpen=null;     // id de la fiche dépliée
let _integSearch="";

// ─── Helpers ────────────────────────────────────────────────────────────
function integEsc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;")}
function integToday(){const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().split("T")[0]}
function integAdd(iso,n){const d=new Date(iso+"T12:00:00");d.setDate(d.getDate()+n);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().split("T")[0]}
function integDiff(a,b){return Math.round((new Date(b+"T12:00:00")-new Date(a+"T12:00:00"))/86400000)}
function integFmt(iso){return iso?new Date(iso+"T12:00:00").toLocaleDateString("fr-FR",{day:"2-digit",month:"2-digit",year:"numeric"}):"—"}
function integSettings(){
  if(!DATA.integSettings)DATA.integSettings={};
  const s=DATA.integSettings;
  if(!Array.isArray(s.formations))s.formations=JSON.parse(JSON.stringify(INTEG_FORMATIONS_DEFAUT));
  if(!Array.isArray(s.etapes))s.etapes=[...INTEG_ETAPES_DEFAUT];
  if(!Array.isArray(s.alerteFinJours))s.alerteFinJours=[30,15,7];
  return s;
}
function integList(){if(!DATA.integrations)DATA.integrations=[];return DATA.integrations}
function integGet(id){return integList().find(x=>x.id===id)}
function integContrat(id){return INTEG_CONTRATS.find(c=>c.id===id)||{id,label:id||"—",color:"#6B7280"}}
function integDocStatut(id){return INTEG_DOC_STATUTS.find(s=>s.id===id)||INTEG_DOC_STATUTS[0]}
function integEstCDD(a){return /CDD|Étudiant/.test(a.contrat||"")&&!!a.dateSortie}
function integClubLabel(name){const c=DATA.clubs.find(x=>x.name===name);return c?("KP "+String(c.code||"").replace(/\D/g,"")+" – "+c.name):(name||"—")}

// Période d'essai estimée (CDD, art. L1242-10 C. trav.) : 1 jour par semaine de contrat,
// plafonnée à 2 semaines (contrat ≤ 6 mois) ou 1 mois (> 6 mois). Le contrat fait foi.
function integFinEssai(a){
  if(!a.dateArrivee)return null;
  if(/CDD|Étudiant/.test(a.contrat||"")&&a.dateSortie){
    const duree=integDiff(a.dateArrivee,a.dateSortie)+1;
    const sem=Math.floor(duree/7);
    const plafond=duree<=183?14:31;
    const j=Math.min(Math.max(sem,1),plafond);
    return integAdd(a.dateArrivee,j-1);
  }
  if(a.finEssaiManuelle)return a.finEssaiManuelle;
  return null;
}
function integFinEssaiVal(a){return a.finEssaiManuelle||integFinEssai(a)}

function integProgress(a){
  const f=a.formations||[],e=a.etapes||[];
  const fp=a.ficheposte||{};
  const total=f.length+e.length+1;
  const ok=f.filter(x=>x.faite).length+e.filter(x=>x.faite).length+(fp.signee?1:0);
  return total?Math.round(ok*100/total):0;
}
// Toutes les alertes d'un agent : {niveau:"urgent"|"warn"|"info", texte, cle}
function integAlertes(a){
  const t=integToday();const out=[];const s=integSettings();
  if(a.archive)return out;
  (a.formations||[]).forEach(f=>{
    if(f.faite||!f.echeance)return;
    const d=integDiff(t,f.echeance);
    if(d<0)out.push({niveau:"urgent",texte:"Formation en retard ("+(-d)+" j) : "+f.label,cle:"form_"+f.id});
    else if(d<=2)out.push({niveau:"warn",texte:"Formation à faire d'ici le "+integFmt(f.echeance)+" : "+f.label,cle:"formsoon_"+f.id});
  });
  const fp=a.ficheposte||{};
  if(!fp.signee&&a.dateArrivee&&integDiff(a.dateArrivee,t)>=2)out.push({niveau:"urgent",texte:"Fiche de poste pas encore signée",cle:"fiche"});
  (a.documents||[]).forEach(d=>{if(d.type==="Fiche de poste")return;if(d.statut==="a_signer"||d.statut==="envoye"){const age=d.date?integDiff(d.date,t):0;if(age>=3)out.push({niveau:"warn",texte:d.type+" en attente de signature depuis "+age+" j",cle:"doc_"+d.id})}});
  const essai=integFinEssaiVal(a);
  if(essai){const d=integDiff(t,essai);if(d>=0&&d<=3)out.push({niveau:"warn",texte:"Fin de période d'essai le "+integFmt(essai)+" — faire le point",cle:"essai"})}
  if(integEstCDD(a)){
    const d=integDiff(t,a.dateSortie);
    if(d<0)out.push({niveau:"info",texte:"Contrat terminé le "+integFmt(a.dateSortie)+" — archiver la fiche",cle:"fini"});
    else if(!a.decision){
      const paliers=[...s.alerteFinJours].sort((x,y)=>x-y);
      const palier=paliers.find(p=>d<=p);
      if(palier!==undefined)out.push({niveau:d<=7?"urgent":"warn",texte:"Fin de CDD dans "+d+" j ("+integFmt(a.dateSortie)+") — décision à prendre (renouvellement / fin) en tenant compte des périodes de gel",cle:"fin_"+palier});
    }
  }
  try{gelAlertesAgent(a).forEach(x=>out.push(x))}catch(e){}
  return out;
}
function integActifs(){return integList().filter(a=>!a.archive)}
function integNbAlertes(){return integActifs().reduce((n,a)=>n+integAlertes(a).filter(x=>x.niveau!=="info").length,0)}

// ─── Notifications (appelé par checkReminders toutes les 30 s) ──────────
function checkIntegrationAlerts(){
  checkGelAlerts();
  try{
    const t=integToday();const LS="bf_integ_notif_"+t;
    let done=[];try{done=JSON.parse(localStorage.getItem(LS)||"[]")}catch(e){}
    // les alertes de fin de CDD ne sont envoyées qu'une fois par palier (J-30, J-15, J-7), pas tous les jours
    if(!DATA.integNotifPaliers)DATA.integNotifPaliers=[];
    let changed=false;
    // une seule notification par agent, qui regroupe toutes ses nouvelles alertes
    integActifs().forEach(a=>{
      const nouv=[];
      integAlertes(a).forEach(al=>{
        if(al.niveau==="info")return;
        const k=a.id+"_"+al.cle;
        const unique=al.cle.startsWith("fin_")||al.cle.startsWith("gel");
        if(unique?DATA.integNotifPaliers.includes(k):done.includes(k))return;
        if(unique)DATA.integNotifPaliers.push(k);else{done.push(k);changed=true}
        nouv.push(al);
      });
      if(!nouv.length)return;
      const urgent=nouv.some(x=>x.niveau==="urgent");
      addNotification((urgent?"🚨 ":"🧑‍🎓 ")+"Intégration — "+a.nom+(nouv.length>1?" ("+nouv.length+" points)":""),integClubLabel(a.club)+" · "+nouv.map(x=>x.texte).join(" · "),urgent?"urgent":"reminder");
    });
    if(changed)try{localStorage.setItem(LS,JSON.stringify(done))}catch(e){}
  }catch(e){console.log("integ alerts:",e)}
}

// ─── Encart « Aujourd'hui » ─────────────────────────────────────────────
function renderIntegrationToday(section){
  let gelHtml="";
  try{const cur=gelEnCours(),nxt=gelProchain();
    if(cur)gelHtml=section("🚫","Gel en cours",null,"#DC2626",`<div style="padding:10px 20px;font-size:13px">${gelFmtPeriode(cur)} — pas de renouvellement de CDD ni de modification de contrat.</div>`);
    else if(nxt&&integDiff(integToday(),nxt.debut)<=7)gelHtml=section("❄","Gel dans "+integDiff(integToday(),nxt.debut)+" j",null,"#0EA5E9",`<div style="padding:10px 20px;font-size:13px">${gelFmtPeriode(nxt)} — boucler les avenants et modifications de contrat avant le ${integFmt(integAdd(nxt.debut,-1))}.</div>`);
  }catch(e){}
  let anoHtml="";try{const an=integAnomalies().filter(x=>x.gravite==="haute");if(an.length)anoHtml=section("🔍","Points anormaux à traiter",an.length,"#DC2626",an.slice(0,6).map(x=>`<div class="panel-row" style="cursor:pointer" onclick="${x.a?"_integOpen="+x.a.id+";":""}activeTab='integration';render()"><div class="row-left"><div class="dot" style="background:#DC2626"></div><div><div class="row-name">${x.a?integEsc(x.a.nom)+" — ":""}${integEsc(x.texte)}</div><div class="row-sub">${integEsc(x.conseil)}</div></div></div></div>`).join(""))}catch(e){}
  return gelHtml+anoHtml+renderIntegrationTodayAgents(section);
}
function renderIntegrationTodayAgents(section){
  const rows=[];
  integActifs().forEach(a=>integAlertes(a).filter(x=>x.niveau!=="info").forEach(al=>rows.push({a,al})));
  if(!rows.length)return "";
  rows.sort((x,y)=>(x.al.niveau==="urgent"?0:1)-(y.al.niveau==="urgent"?0:1));
  return section("🧑‍🎓","Intégration nouveaux agents",rows.length,"#0D9488",rows.slice(0,10).map(({a,al})=>`<div class="panel-row" style="cursor:pointer" onclick="_integOpen=${a.id};activeTab='integration';render()"><div class="row-left"><div class="dot" style="background:${al.niveau==="urgent"?"#DC2626":"#F59E0B"}"></div><div><div class="row-name">${integEsc(a.nom)}</div><div class="row-sub">${integEsc(al.texte)} · ${integEsc(integClubLabel(a.club))}</div></div></div></div>`).join(""));
}

// ─── Module du tableau de bord ──────────────────────────────────────────
function renderIntegrationModule(dragAttrs){
  const list=integActifs().filter(a=>selectedClub==="all"||a.club===selectedClub);
  const nb=list.reduce((n,a)=>n+integAlertes(a).filter(x=>x.niveau!=="info").length,0);
  return `<div class="panel draggable" ${dragAttrs}><div class="panel-drag-handle">⋮⋮</div><div class="panel-header"><span class="panel-title">🧑‍🎓 Intégration nouveaux agents</span><div style="display:flex;gap:8px;align-items:center"><span class="badge" style="background:${nb?"#FEE2E2":"#D1FAE5"};color:${nb?"#991B1B":"#065F46"}">${nb} alerte${nb>1?"s":""}</span><button class="btn-secondary" style="font-size:11px" onclick="activeTab='integration';render()">Ouvrir</button></div></div>
    ${list.length?list.map(a=>{const p=integProgress(a);const c=integContrat(a.contrat);return `<div class="panel-row"><div class="row-left"><div><div class="row-name">${integEsc(a.nom)} <span class="badge-sm" style="background:${c.color}22;color:${c.color}">${integEsc(c.label)}</span></div><div class="row-sub">${integEsc(integClubLabel(a.club))} · arrivé le ${integFmt(a.dateArrivee)}${a.dateSortie?" · fin "+integFmt(a.dateSortie):""}</div></div></div><div style="min-width:90px;text-align:right;font-size:12px;font-weight:700;color:${p===100?"#16A34A":"#0D9488"}">${p}%</div></div>`}).join(""):'<div class="empty-state" style="padding:20px">Aucun agent en intégration</div>'}</div>`;
}

// ─── Onglet principal ───────────────────────────────────────────────────
function renderIntegrationTab(){
  integSettings();
  const t=integToday();
  const q=_integSearch.toLowerCase();
  let list=integList().filter(a=>(_integShowArchive?a.archive:!a.archive)&&(selectedClub==="all"||a.club===selectedClub)&&(!q||(a.nom+" "+a.club+" "+(a.poste||"")+" "+(a.contrat||"")).toLowerCase().includes(q)));
  list.sort((a,b)=>(a.dateSortie||"9999").localeCompare(b.dateSortie||"9999")||a.nom.localeCompare(b.nom));
  const actifs=integActifs();
  const cdd=actifs.filter(integEstCDD);
  const fin30=cdd.filter(a=>{const d=integDiff(t,a.dateSortie);return d>=0&&d<=30});
  const formRetard=actifs.reduce((n,a)=>n+(a.formations||[]).filter(f=>!f.faite&&f.echeance&&f.echeance<t).length,0);
  const docsAttente=actifs.reduce((n,a)=>n+(a.documents||[]).filter(d=>d.statut==="a_signer"||d.statut==="envoye").length,0)+actifs.filter(a=>!(a.ficheposte||{}).signee).length;
  const kpi=(v,l,c)=>`<div class="stat-card"><div style="font-size:24px;font-weight:700;color:${c}">${v}</div><div style="font-size:12px;color:#6B7280">${l}</div></div>`;
  let html=gelBandeau()+`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px">
    ${kpi(actifs.length,"Agents en intégration","#0D9488")}${kpi(cdd.length,"CDD en cours","#F59E0B")}${kpi(fin30.length,"Fins de CDD ≤ 30 j",fin30.length?"#DC2626":"#16A34A")}${kpi(formRetard,"Formations en retard",formRetard?"#DC2626":"#16A34A")}${kpi(docsAttente,"Documents à faire signer",docsAttente?"#EA580C":"#16A34A")}${(()=>{const n=integAnomalies().length;return kpi(n,"Points anormaux",n?"#DC2626":"#16A34A")})()}</div>`;

  if(!_integShowArchive)html+=integAnomaliesPanel();
  html+=`<div class="panel"><div class="panel-header"><span class="panel-title">🧑‍🎓 Suivi d'intégration${_integShowArchive?" — archives":""}</span><div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
    <input class="form-input" id="integSearchFocus" style="padding:6px 10px;font-size:12px;width:180px" placeholder="🔍 Rechercher" value="${integEsc(_integSearch)}" oninput="_integSearch=this.value;render();const el=document.getElementById('integSearchFocus');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length)}">
    <button class="btn-secondary" style="font-size:11px" onclick="_integShowArchive=!_integShowArchive;render()">${_integShowArchive?"← En cours":"🗄 Archives"}</button>
    <button class="btn-secondary" style="font-size:11px" onclick="integImportExcel()">📥 Import Excel</button>
    <button class="btn-secondary" style="font-size:11px" onclick="integExportExcel()">📊 Export</button>
    <button class="btn-secondary" style="font-size:11px" onclick="integModeleExcel()" title="Télécharger un modèle Excel à remplir">📄 Modèle</button>
    <button class="btn-secondary" style="font-size:11px" onclick="integCoffreGlobal()">🔐 Coffre-fort</button>
    <button class="btn-secondary" style="font-size:11px" onclick="gelForm()">❄ Gels</button>
    <button class="btn-secondary" style="font-size:11px" onclick="integParamForm()">⚙ Paramètres</button>
    <button class="btn-add" onclick="integForm()">+ Nouvel agent</button></div></div>`;
  if(!list.length)html+=`<div class="empty-state" style="padding:30px">${_integShowArchive?"Aucune fiche archivée":"Aucun agent en intégration — clique sur « + Nouvel agent »"}</div>`;
  list.forEach(a=>{html+=integCard(a)});
  html+=`</div>`;
  return html;
}

function integCard(a){
  const t=integToday();const c=integContrat(a.contrat);const p=integProgress(a);
  const al=integAlertes(a);const open=_integOpen===a.id;
  const essai=integFinEssaiVal(a);
  let fin="";
  if(a.dateSortie){const d=integDiff(t,a.dateSortie);fin=d<0?`<span style="color:#6B7280">terminé</span>`:`<span style="color:${d<=7?"#DC2626":d<=30?"#EA580C":"#6B7280"};font-weight:600">J-${d}</span>`}
  const dec={renouveler:"🔁 Renouvellement prévu",cdi:"✅ Passage en CDI prévu",fin:"🏁 Fin de contrat actée"}[a.decision]||"";
  let h=`<div style="border-top:1px solid #F0F0F3">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px;cursor:pointer;flex-wrap:wrap" onclick="_integOpen=${open?"null":a.id};render()">
      <div style="min-width:220px;flex:1"><div style="font-weight:700;font-size:14px">${open?"▾":"▸"} ${integEsc(a.nom)} <span class="badge-sm" style="background:${c.color}22;color:${c.color}">${integEsc(c.label)}</span>${a.heures?` <span style="font-size:11px;color:#6B7280">${integEsc(a.heures)} h/sem.</span>`:""}</div>
        <div style="font-size:12px;color:#6B7280;margin-top:2px">${integEsc(integClubLabel(a.club))}${a.poste?" · "+integEsc(a.poste):""} · arrivée ${integFmt(a.dateArrivee)} · sortie ${integFmt(a.dateSortie)} ${fin}${dec?" · "+dec:""}</div>
        ${al.length?`<div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap">${al.map(x=>`<span class="badge-sm" style="text-transform:none;background:${x.niveau==="urgent"?"#FEE2E2":x.niveau==="warn"?"#FEF3C7":"#F3F4F6"};color:${x.niveau==="urgent"?"#991B1B":x.niveau==="warn"?"#92400E":"#6B7280"}">${integEsc(x.texte)}</span>`).join("")}</div>`:""}</div>
      <div style="width:140px"><div style="height:8px;background:#F0F0F3;border-radius:6px;overflow:hidden"><div style="height:100%;width:${p}%;background:${p===100?"#16A34A":"#0D9488"}"></div></div><div style="font-size:11px;color:#6B7280;text-align:right;margin-top:2px">${p}% intégré</div></div>
    </div>`;
  if(open){
    const fp=a.ficheposte||{};
    h+=`<div style="padding:0 16px 16px;display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px">`;
    // Infos
    h+=`<div style="border:1px solid #F0F0F3;border-radius:10px;padding:12px"><div style="font-weight:700;margin-bottom:8px">📋 Contrat</div>
      <div style="font-size:13px;line-height:1.7">Arrivée : <strong>${integFmt(a.dateArrivee)}</strong><br>Sortie : <strong>${integFmt(a.dateSortie)}</strong>${a.dateSortie&&a.dateArrivee?` (${integDiff(a.dateArrivee,a.dateSortie)+1} jours)`:""}<br>
      Fin de période d'essai : <strong>${integFmt(essai)}</strong>${a.finEssaiManuelle?"":(essai?' <span style="font-size:11px;color:#9CA3AF">(estimée — le contrat fait foi)</span>':"")}<br>
      Tuteur / référent : <strong>${integEsc(a.tuteur||"—")}</strong>${(()=>{if(!integEstCDD(a)||a.dateSortie<=integToday())return "";const r=gelDateLimite(a.dateSortie);return r&&r.gels.length?`<br>❄ Renouvellement à valider avant le : <strong style="color:#0369A1">${integFmt(r.limite)}</strong> <span style="font-size:11px;color:#9CA3AF">(gel ${gelFmtPeriode(r.gels[r.gels.length-1])})</span>`:""})()}</div>
      ${integEstCDD(a)?`<div style="margin-top:8px"><label class="form-label">Décision fin de contrat</label><select class="form-select" style="padding:6px" onchange="integSetDecision(${a.id},this.value)"><option value="">— à décider —</option><option value="renouveler" ${a.decision==="renouveler"?"selected":""}>Renouveler le CDD</option><option value="cdi" ${a.decision==="cdi"?"selected":""}>Proposer un CDI</option><option value="fin" ${a.decision==="fin"?"selected":""}>Fin de contrat à l'échéance</option></select><div style="font-size:11px;color:#9CA3AF;margin-top:4px">Renouvellement = avenant signé avant la date de fin. Pense aux périodes de gel.</div></div>`:""}
      ${a.notes?`<div style="margin-top:8px;font-size:12px;color:#B45309">📝 ${integEsc(a.notes)}</div>`:""}
      <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap"><button class="btn-secondary" style="font-size:11px" onclick="integForm(${a.id})">✏ Modifier</button><button class="btn-secondary" style="font-size:11px" onclick="integArchive(${a.id})">${a.archive?"↩ Réactiver":"🗄 Archiver"}</button></div></div>`;
    // Fiche de poste
    h+=`<div style="border:1px solid #F0F0F3;border-radius:10px;padding:12px"><div style="font-weight:700;margin-bottom:8px">📄 Fiche de poste</div>
      <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:6px"><input type="checkbox" ${fp.remise?"checked":""} onchange="integFiche(${a.id},'remise',this.checked)"> Remise et expliquée à l'agent</label>
      <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:6px"><input type="checkbox" ${fp.signee?"checked":""} onchange="integFiche(${a.id},'signee',this.checked)"> Signée / prise en compte par l'agent</label>
      <div style="font-size:12px;color:#6B7280">${fp.date?"Signée le "+integFmt(fp.date):"Pas encore signée"}</div>
      <div style="font-weight:700;margin:14px 0 8px">✅ Parcours d'intégration</div>
      ${(a.etapes||[]).map(e=>`<label style="display:flex;gap:8px;align-items:flex-start;font-size:12px;margin-bottom:5px"><input type="checkbox" ${e.faite?"checked":""} onchange="integEtape(${a.id},${e.id},this.checked)"><span style="${e.faite?"color:#9CA3AF;text-decoration:line-through":""}">${integEsc(e.label)}${e.faite&&e.date?` <span style="color:#9CA3AF">(${integFmt(e.date)})</span>`:""}</span></label>`).join("")}</div>`;
    // Formations
    h+=`<div style="border:1px solid #F0F0F3;border-radius:10px;padding:12px"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><span style="font-weight:700">🎓 Formations</span><button class="btn-secondary" style="font-size:11px" onclick="integFormationForm(${a.id})">+ Ajouter</button></div>
      ${(a.formations||[]).length?(a.formations||[]).map(f=>{const late=!f.faite&&f.echeance&&f.echeance<integToday();return `<div style="display:flex;gap:8px;align-items:flex-start;font-size:12px;margin-bottom:6px"><input type="checkbox" ${f.faite?"checked":""} onchange="integFormation(${a.id},${f.id},this.checked)"><div style="flex:1"><div style="${f.faite?"color:#9CA3AF;text-decoration:line-through":""}">${integEsc(f.label)}</div><div style="color:${late?"#DC2626":"#9CA3AF"};font-weight:${late?600:400}">${f.faite?"✓ faite le "+integFmt(f.dateFaite):"⏰ rappel : "+integFmt(f.echeance)+(late?" — en retard":"")}</div></div><button class="btn-secondary" style="font-size:10px;padding:2px 6px" onclick="integFormationForm(${a.id},${f.id})">✏</button></div>`}).join(""):'<div style="font-size:12px;color:#9CA3AF">Aucune formation</div>'}</div>`;
    // Coffre-fort
    h+=`<div style="border:1px solid #F0F0F3;border-radius:10px;padding:12px;grid-column:1/-1"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:6px"><span style="font-weight:700">🗂 Dossier RH & documents signés <span class="badge-sm" style="text-transform:none;background:${integDossierEtat(a).manquantes.length?"#FEF3C7":"#D1FAE5"};color:${integDossierEtat(a).manquantes.length?"#92400E":"#065F46"}">${integDossierEtat(a).ok}/${integDossierEtat(a).total} pièces</span></span><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn-secondary" style="font-size:11px" onclick="integDossierCompleter(${a.id})">🗂 Lister les pièces du dossier</button><button class="btn-secondary" style="font-size:11px" onclick="integImportExcel()">📥 Import Excel</button><button class="btn-secondary" style="font-size:11px" onclick="integDocForm(${a.id})">+ Document</button></div></div>
      ${integDossierEtat(a).manquantes.length?`<div style="font-size:12px;color:#92400E;margin-bottom:6px">Pièces manquantes : ${integDossierEtat(a).manquantes.map(integEsc).join(" · ")}</div>`:""}
      <div style="font-size:11px;color:#9CA3AF;margin-bottom:8px">Le fichier reste dans l'outil officiel (PeopleDoc, Workday, espace partagé Basic-Fit) : ici tu suis le statut de signature et tu gardes le lien.</div>
      ${(a.documents||[]).length?`<div style="overflow-x:auto"><table class="data-table" style="font-size:12px"><thead><tr><th>Document</th><th>Statut</th><th>Date</th><th>Lien</th><th>Note</th><th></th></tr></thead><tbody>${(a.documents||[]).map(d=>{const s=integDocStatut(d.statut);return `<tr><td><strong>${integEsc(d.type)}</strong></td><td><span class="badge-sm" style="text-transform:none;background:${s.color}22;color:${s.color}">${s.label}</span></td><td>${integFmt(d.date)}</td><td>${d.lien?`<a href="${integEsc(d.lien)}" target="_blank" rel="noopener" style="color:#0D9488">Ouvrir ↗</a>`:"—"}</td><td style="color:#6B7280">${integEsc(d.note||"")}</td><td><button class="btn-secondary" style="font-size:10px;padding:3px 6px" onclick="integDocForm(${a.id},${d.id})">✏</button></td></tr>`}).join("")}</tbody></table></div>`:'<div style="font-size:12px;color:#9CA3AF">Aucun document enregistré</div>'}</div>`;
    h+=`</div>`;
  }
  return h+`</div>`;
}

// ─── Actions ────────────────────────────────────────────────────────────
function integSaveRender(msg){if(msg)logChange(msg);saveData();render()}
window.integSetDecision=function(id,v){const a=integGet(id);if(!a)return;a.decision=v;integSaveRender("Intégration "+a.nom+" : décision fin de contrat → "+(v||"à décider"))};
window.integArchive=function(id){const a=integGet(id);if(!a)return;a.archive=!a.archive;_integOpen=null;integSaveRender("Intégration "+a.nom+(a.archive?" archivée":" réactivée"))};
window.integFiche=function(id,k,v){const a=integGet(id);if(!a)return;a.ficheposte=a.ficheposte||{};a.ficheposte[k]=v;if(k==="signee")a.ficheposte.date=v?integToday():"";if(k==="signee"&&v)a.ficheposte.remise=true;integSaveRender("Fiche de poste "+a.nom+" : "+(k==="signee"?"signée":"remise")+(v?"":" (annulé)"))};
window.integEtape=function(id,eid,v){const a=integGet(id);if(!a)return;const e=(a.etapes||[]).find(x=>x.id===eid);if(!e)return;e.faite=v;e.date=v?integToday():"";integSaveRender()};
window.integFormation=function(id,fid,v){const a=integGet(id);if(!a)return;const f=(a.formations||[]).find(x=>x.id===fid);if(!f)return;f.faite=v;f.dateFaite=v?integToday():"";integSaveRender(v?"Formation faite — "+a.nom+" : "+f.label:"")};

window.integForm=function(id){
  const a=id?integGet(id):null;const s=integSettings();
  const v=k=>a?integEsc(a[k]||""):"";
  const teamOpts=(DATA.team||[]).map(t=>`<option value="${t.id}">${integEsc(t.name)} (${integEsc(t.club)})</option>`).join("");
  showModal(`<div class="form-title">${a?"✏ Modifier":"🧑‍🎓 Nouvel agent"} — intégration</div>
    ${!a&&teamOpts?`<div class="form-group"><label class="form-label">Reprendre un agent déjà dans « Équipe & Salles » (facultatif)</label><select class="form-select" id="fIgTeam" onchange="integPickTeam(this.value)"><option value="">—</option>${teamOpts}</select></div>`:""}
    <div class="form-group"><label class="form-label">Nom et prénom *</label><input class="form-input" id="fIgNom" value="${v("nom")}"></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:160px"><label class="form-label">Club *</label><select class="form-select" id="fIgClub">${clubOpts(a?a.club:(selectedClub!=="all"?selectedClub:""))}</select></div>
    <div class="form-group" style="flex:1;min-width:160px"><label class="form-label">Contrat</label><select class="form-select" id="fIgContrat">${INTEG_CONTRATS.map(c=>`<option value="${c.id}" ${(a?a.contrat:"CDD")===c.id?"selected":""}>${c.label}</option>`).join("")}</select></div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Date d'arrivée *</label><input type="date" class="form-input" id="fIgArr" value="${v("dateArrivee")}"></div>
    <div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Date de sortie (fin de contrat)</label><input type="date" class="form-input" id="fIgSort" value="${v("dateSortie")}"></div></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Poste</label><input class="form-input" id="fIgPoste" value="${a?v("poste"):"Agent d'accueil"}"></div>
    <div class="form-group" style="flex:1;min-width:100px"><label class="form-label">Heures / semaine</label><input class="form-input" id="fIgH" value="${v("heures")}" placeholder="ex : 35"></div>
    <div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Tuteur / référent</label><input class="form-input" id="fIgTut" value="${v("tuteur")}"></div></div>
    <div class="form-group"><label class="form-label">Fin de période d'essai (si différente de l'estimation)</label><input type="date" class="form-input" id="fIgEssai" value="${v("finEssaiManuelle")}"></div>
    <div class="form-group"><label class="form-label">Note</label><input class="form-input" id="fIgNote" value="${v("notes")}" placeholder="ex : remplace X pendant son congé"></div>
    ${!a?`<label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:6px"><input type="checkbox" id="fIgAddTeam" ${teamOpts?"":"checked"}> Ajouter aussi l'agent dans « Équipe & Salles »</label>
    <div style="font-size:11px;color:#9CA3AF;margin-bottom:8px">Les ${s.formations.length} formations et ${s.etapes.length} étapes par défaut seront créées avec leurs rappels (modifiables dans ⚙ Paramètres).</div>`:""}
    <div class="form-actions">${a?`<button class="btn-danger" style="margin-right:auto" onclick="if(confirm('Supprimer définitivement la fiche de ${integEsc(a.nom).replace(/'/g,"\\'")} ?')){DATA.integrations=integList().filter(x=>x.id!==${a.id});_integOpen=null;closeModal();integSaveRender('Fiche intégration supprimée')}">Supprimer</button>`:""}<button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="integSave(${a?a.id:0})">Enregistrer</button></div>`);
};
window.integPickTeam=function(tid){
  const t=(DATA.team||[]).find(x=>String(x.id)===String(tid));if(!t)return;
  document.getElementById("fIgNom").value=t.name||"";
  const sel=document.getElementById("fIgClub");if(sel&&t.club)sel.value=t.club;
  const cb=document.getElementById("fIgAddTeam");if(cb)cb.checked=false;
};
window.integSave=function(id){
  const g=k=>(document.getElementById(k)||{}).value||"";
  const nom=g("fIgNom").trim(),club=g("fIgClub"),arr=g("fIgArr"),sort=g("fIgSort");
  if(!nom){showToast("⚠ Nom requis");return}
  if(!arr){showToast("⚠ Date d'arrivée requise");return}
  if(sort&&sort<arr){showToast("⚠ La date de sortie est avant la date d'arrivée");return}
  const f={nom,club,contrat:g("fIgContrat"),dateArrivee:arr,dateSortie:sort,poste:g("fIgPoste").trim(),heures:g("fIgH").trim(),tuteur:g("fIgTut").trim(),finEssaiManuelle:g("fIgEssai"),notes:g("fIgNote").trim()};
  if(id){
    const a=integGet(id);
    // si la date d'arrivée change, on décale les échéances de formation non faites
    if(a.dateArrivee&&a.dateArrivee!==arr){const dec=integDiff(a.dateArrivee,arr);(a.formations||[]).forEach(x=>{if(!x.faite&&x.echeance)x.echeance=integAdd(x.echeance,dec)})}
    Object.assign(a,f);
    closeModal();integSaveRender("Intégration modifiée : "+nom);return;
  }
  const s=integSettings();const base=Date.now();
  const a=Object.assign({id:base,ficheposte:{remise:false,signee:false,date:""},decision:"",archive:false,
    formations:s.formations.map((x,i)=>({id:base+100+i,label:x.label,echeance:integAdd(arr,Math.max(0,(parseInt(x.jours)||0)-1)),faite:false,dateFaite:""})),
    etapes:s.etapes.map((l,i)=>({id:base+300+i,label:l,faite:false,date:""})),
    documents:integDossierPieces().map((p,i)=>({id:base+500+i,type:p,statut:"a_signer",date:"",lien:"",note:""}))
  },f);
  const cb=document.getElementById("fIgAddTeam");
  const tsel=document.getElementById("fIgTeam");
  if(tsel&&tsel.value)a.teamId=parseInt(tsel.value);
  if(cb&&cb.checked){
    const tid=nextId(DATA.team);
    DATA.team.push({id:tid,name:nom,tel:"",club,salle:"Non affecté",role:f.poste||"Agent",status:"présent",rank:99,color:["blue","teal","purple","orange","pink"][DATA.team.length%5],note:"Arrivé le "+integFmt(arr)});
    a.teamId=tid;
  }
  integList().push(a);_integOpen=a.id;
  closeModal();integSaveRender("Nouvel agent en intégration : "+nom+" ("+f.contrat+", "+club+")");
  addNotification("🧑‍🎓 Intégration créée",nom+" — "+integClubLabel(club)+" · arrivée "+integFmt(arr)+(sort?" · sortie "+integFmt(sort):""),"info");
};

window.integFormationForm=function(id,fid){
  const a=integGet(id);if(!a)return;const f=fid?(a.formations||[]).find(x=>x.id===fid):null;
  showModal(`<div class="form-title">${f?"✏ Modifier":"+ Ajouter"} une formation — ${integEsc(a.nom)}</div>
    <div class="form-group"><label class="form-label">Intitulé *</label><input class="form-input" id="fIfL" value="${f?integEsc(f.label):""}"></div>
    <div class="form-group"><label class="form-label">Date de rappel (échéance)</label><input type="date" class="form-input" id="fIfE" value="${f?f.echeance||"":integAdd(integToday(),7)}"></div>
    <div class="form-actions">${f?`<button class="btn-danger" style="margin-right:auto" onclick="integFormationDel(${id},${fid})">Supprimer</button>`:""}<button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="integFormationSave(${id},${fid||0})">Enregistrer</button></div>`);
};
window.integFormationSave=function(id,fid){
  const a=integGet(id);if(!a)return;const label=document.getElementById("fIfL").value.trim();if(!label){showToast("⚠ Intitulé requis");return}
  const ech=document.getElementById("fIfE").value;a.formations=a.formations||[];
  if(fid){Object.assign(a.formations.find(x=>x.id===fid),{label,echeance:ech})}else a.formations.push({id:Date.now(),label,echeance:ech,faite:false,dateFaite:""});
  closeModal();integSaveRender();
};
window.integFormationDel=function(id,fid){const a=integGet(id);if(!a||!confirm("Supprimer cette formation ?"))return;a.formations=a.formations.filter(x=>x.id!==fid);closeModal();integSaveRender()};

window.integDocForm=function(id,did){
  const a=integGet(id);if(!a)return;const d=did?(a.documents||[]).find(x=>x.id===did):null;
  showModal(`<div class="form-title">🔐 ${d?"Modifier":"Ajouter"} un document — ${integEsc(a.nom)}</div>
    <div class="form-group"><label class="form-label">Type de document</label><select class="form-select" id="fIdT">${INTEG_DOCS.map(x=>`<option ${d&&d.type===x?"selected":""}>${x}</option>`).join("")}${d&&!INTEG_DOCS.includes(d.type)?`<option selected>${integEsc(d.type)}</option>`:""}</select></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Statut</label><select class="form-select" id="fIdS">${INTEG_DOC_STATUTS.map(s=>`<option value="${s.id}" ${(d?d.statut:"a_signer")===s.id?"selected":""}>${s.label}</option>`).join("")}</select></div>
    <div class="form-group" style="flex:1;min-width:140px"><label class="form-label">Date (envoi ou signature)</label><input type="date" class="form-input" id="fIdD" value="${d?d.date||"":integToday()}"></div></div>
    <div class="form-group"><label class="form-label">Lien vers le document (PeopleDoc, Workday, SharePoint…)</label><input class="form-input" id="fIdL" value="${d?integEsc(d.lien||""):""}" placeholder="https://…"></div>
    <div class="form-group"><label class="form-label">Note</label><input class="form-input" id="fIdN" value="${d?integEsc(d.note||""):""}"></div>
    <div style="font-size:11px;color:#9CA3AF;margin-bottom:8px">Ne colle pas ici de numéro de sécu, de RIB ou de pièce d'identité : seulement le lien vers l'outil officiel.</div>
    <div class="form-actions">${d?`<button class="btn-danger" style="margin-right:auto" onclick="integDocDel(${id},${did})">Supprimer</button>`:""}<button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="integDocSave(${id},${did||0})">Enregistrer</button></div>`);
};
window.integDocSave=function(id,did){
  const a=integGet(id);if(!a)return;
  const lien=document.getElementById("fIdL").value.trim();
  if(lien&&!/^https?:\/\//i.test(lien)){showToast("⚠ Le lien doit commencer par https://");return}
  const f={type:document.getElementById("fIdT").value,statut:document.getElementById("fIdS").value,date:document.getElementById("fIdD").value,lien,note:document.getElementById("fIdN").value.trim()};
  a.documents=a.documents||[];
  if(did)Object.assign(a.documents.find(x=>x.id===did),f);else a.documents.push(Object.assign({id:Date.now()},f));
  // synchro fiche de poste ↔ document « Fiche de poste »
  if(f.type==="Fiche de poste"&&(f.statut==="signe"||f.statut==="archive")){a.ficheposte=a.ficheposte||{};a.ficheposte.signee=true;a.ficheposte.remise=true;a.ficheposte.date=a.ficheposte.date||f.date||integToday()}
  closeModal();integSaveRender("Document "+f.type+" — "+a.nom+" : "+integDocStatut(f.statut).label);
};
window.integDocDel=function(id,did){const a=integGet(id);if(!a||!confirm("Supprimer ce document de la liste ?"))return;a.documents=a.documents.filter(x=>x.id!==did);closeModal();integSaveRender()};

// Vue globale du coffre-fort (tous les agents)
window.integCoffreGlobal=function(){
  const rows=[];
  integList().filter(a=>selectedClub==="all"||a.club===selectedClub).forEach(a=>(a.documents||[]).forEach(d=>rows.push({a,d})));
  const ordre={a_signer:0,envoye:1,signe:2,archive:3};
  rows.sort((x,y)=>(ordre[x.d.statut]||0)-(ordre[y.d.statut]||0)||x.a.nom.localeCompare(y.a.nom));
  showModal(`<div class="form-title">🔐 Coffre-fort — tous les documents</div>
    <div style="font-size:12px;color:#6B7280;margin-bottom:10px">${rows.filter(r=>r.d.statut==="a_signer"||r.d.statut==="envoye").length} document(s) en attente de signature sur ${rows.length}.</div>
    <div style="max-height:60vh;overflow:auto"><table class="data-table" style="font-size:12px"><thead><tr><th>Agent</th><th>Club</th><th>Document</th><th>Statut</th><th>Date</th><th>Lien</th></tr></thead><tbody>
    ${rows.length?rows.map(({a,d})=>{const s=integDocStatut(d.statut);return `<tr><td><strong>${integEsc(a.nom)}</strong>${a.archive?' <span style="color:#9CA3AF">(archivé)</span>':""}</td><td>${integEsc(integClubLabel(a.club))}</td><td>${integEsc(d.type)}</td><td><span class="badge-sm" style="text-transform:none;background:${s.color}22;color:${s.color}">${s.label}</span></td><td>${integFmt(d.date)}</td><td>${d.lien?`<a href="${integEsc(d.lien)}" target="_blank" rel="noopener" style="color:#0D9488">Ouvrir ↗</a>`:"—"}</td></tr>`}).join(""):'<tr><td colspan="6" style="text-align:center;color:#9CA3AF;padding:20px">Aucun document</td></tr>'}
    </tbody></table></div>
    <div class="form-actions"><button class="btn-secondary" style="margin-right:auto" onclick="closeModal();integImportExcel()">📥 Importer un Excel</button><button class="btn-secondary" onclick="integModeleDocsExcel()">📊 Exporter / modèle Excel</button><button class="form-cancel" onclick="closeModal()">Fermer</button></div>`);
};

// Paramètres : formations par défaut (avec délai de rappel) + étapes du parcours
window.integParamForm=function(){
  const s=integSettings();
  showModal(`<div class="form-title">⚙ Paramètres — intégration</div>
    <div class="form-group"><label class="form-label">Formations par défaut — une par ligne, au format « Intitulé | délai en jours après l'arrivée »</label><textarea class="form-textarea" id="fIpF" rows="7">${integEsc(s.formations.map(f=>f.label+" | "+f.jours).join("\n"))}</textarea></div>
    <div class="form-group"><label class="form-label">Étapes du parcours d'intégration — une par ligne</label><textarea class="form-textarea" id="fIpE" rows="8">${integEsc(s.etapes.join("\n"))}</textarea></div>
    <div class="form-group"><label class="form-label">Pièces du dossier RH — une par ligne</label><textarea class="form-textarea" id="fIpD" rows="6">${integEsc(integDossierPieces().join("\n"))}</textarea></div>
    <div class="form-group"><label class="form-label">Alerte avant fin de CDD (jours, séparés par des virgules)</label><input class="form-input" id="fIpA" value="${s.alerteFinJours.join(", ")}"></div>
    <div style="font-size:11px;color:#9CA3AF;margin-bottom:8px">S'applique aux nouveaux agents créés ensuite. Les fiches existantes ne changent pas.</div>
    <div class="form-actions"><button class="btn-secondary" style="margin-right:auto" onclick="if(confirm('Revenir aux listes par défaut ?')){DATA.integSettings=null;integSettings();closeModal();integSaveRender()}">Réinitialiser</button><button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="integParamSave()">Enregistrer</button></div>`);
};
window.integParamSave=function(){
  const s=integSettings();
  const forms=document.getElementById("fIpF").value.split("\n").map(l=>l.trim()).filter(Boolean).map(l=>{const p=l.split("|");return {label:p[0].trim(),jours:parseInt(p[1])||7}});
  const etapes=document.getElementById("fIpE").value.split("\n").map(l=>l.trim()).filter(Boolean);
  const al=document.getElementById("fIpA").value.split(",").map(x=>parseInt(x)).filter(x=>x>0);
  const dos=document.getElementById("fIpD").value.split("\n").map(l=>l.trim()).filter(Boolean);if(dos.length)s.dossier=dos;
  s.formations=forms;s.etapes=etapes;s.alerteFinJours=al.length?al:[30,15,7];
  closeModal();integSaveRender("Paramètres intégration mis à jour");
};

// ═══ IMPORT / EXPORT EXCEL ══════════════════════════════════════════════
// Colonnes reconnues (ordre libre, en-tête sur n'importe quelle ligne parmi les 25 premières) :
// Nom | Club | Contrat | Date d'arrivée | Date de sortie | Poste | Heures | Tuteur | Note
// + colonnes de documents facultatives : « Contrat signé », « Fiche de poste signée »,
//   « Règlement intérieur », etc. → valeur oui / signé / date = document signé.
let _integImport=null;
const INTEG_COLS=[
  {k:"nom",label:"Nom *",re:/^(nom|name|agent|collaborateur|salari|employ|worker|travailleur)/i},
  {k:"club",label:"Club",re:/club|site|salle|location|lieu|kp/i},
  {k:"contrat",label:"Contrat",re:/^(type de )?contrat|contract|worker type|type d'emploi/i},
  {k:"arrivee",label:"Date d'arrivée *",re:/arriv|entr[ée]e|d[ée]but|embauche|hire|start/i},
  {k:"sortie",label:"Date de sortie",re:/sortie|fin|end|termin/i},
  {k:"poste",label:"Poste",re:/poste|fonction|job|position|intitul/i},
  {k:"heures",label:"Heures / sem.",re:/heure|hours|temps|fte|volume/i},
  {k:"tuteur",label:"Tuteur",re:/tuteur|r[ée]f[ée]rent|parrain|manager/i},
  {k:"notes",label:"Note",re:/note|commentaire|remarque|comment/i},
];
function integParseDate(v){
  if(v==null||v==="")return "";
  if(v instanceof Date&&!isNaN(v))return new Date(v.getTime()-v.getTimezoneOffset()*60000).toISOString().split("T")[0];
  if(typeof v==="number"&&v>20000&&v<80000){const d=new Date(Math.round((v-25569)*86400000));return d.toISOString().split("T")[0]}
  const s=String(v).trim();let m;
  if(m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))return m[1]+"-"+m[2].padStart(2,"0")+"-"+m[3].padStart(2,"0");
  if(m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/)){let y=m[3];if(y.length===2)y="20"+y;return y+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0")}
  return "";
}
function integNormTxt(s){return String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}
function integMatchClub(v){
  const s=integNormTxt(v);if(!s)return "";
  const num=(String(v).match(/\d{4}/)||[])[0];
  const c=DATA.clubs.find(c=>(num&&String(c.code).includes(num))||integNormTxt(c.name)===s||s.includes(integNormTxt(c.name).split(" ")[0]));
  return c?c.name:"";
}
function integMatchContrat(v){
  const s=integNormTxt(v);if(!s)return "CDD";
  if(/remplacement/.test(s))return "CDD remplacement";
  if(/cdi|indetermin|permanent|regular/.test(s))return "CDI";
  if(/etudiant|student/.test(s))return "Étudiant";
  if(/interim|temp|side/.test(s))return "Intérim";
  if(/altern|stage|apprenti|intern/.test(s))return "Alternance";
  return "CDD";
}
function integDocFromHeader(h){
  const s=integNormTxt(h);
  if(!/sign|remis|recu|document|accuse/.test(s)&&!/^(fiche de poste|reglement)/.test(s))return null;
  if(/fiche/.test(s))return "Fiche de poste";
  if(/reglement/.test(s))return "Règlement intérieur (accusé de réception)";
  if(/avenant|renouvel/.test(s))return "Avenant / renouvellement";
  if(/charte|informatique/.test(s))return "Charte informatique / outils";
  if(/tenue/.test(s))return "Remise de tenue";
  if(/contrat/.test(s))return "Contrat de travail";
  return null;
}
function integDocValue(v){
  if(v instanceof Date||typeof v==="number")return {statut:"signe",date:integParseDate(v)};
  const s=integNormTxt(v);if(!s)return null;
  const d=integParseDate(v);if(d)return {statut:"signe",date:d};
  if(/^(oui|yes|ok|x|signe|fait|recu|vrai|true|1)/.test(s))return {statut:"signe",date:""};
  if(/attente|envoye|cours/.test(s))return {statut:"envoye",date:""};
  if(/^(non|no|a signer|faux|false|0)/.test(s))return {statut:"a_signer",date:""};
  return null;
}

window.integImportExcel=function(){
  const inp=document.createElement("input");inp.type="file";inp.accept=".xlsx,.xls,.csv";inp.style.display="none";
  inp.onchange=e=>{if(e.target.files[0])integProcessImport(e.target.files[0])};
  document.body.appendChild(inp);inp.click();
};
window.integProcessImport=async function(file){
  const ok=await loadXLSX();if(!ok)return;
  let wb;try{wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true})}catch(e){showToast("⚠ Fichier illisible : "+file.name);return}
  const score=r=>r.filter(c=>String(c).trim()).length+INTEG_COLS.filter(c=>r.some(x=>c.re.test(String(x).trim()))).length*3;
  let best=null;
  wb.SheetNames.forEach(name=>{
    const aoa=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,defval:"",raw:true});
    let hi=0,hs=-1;aoa.slice(0,25).forEach((r,i)=>{const s=score(r);if(s>hs){hs=s;hi=i}});
    const body=aoa.slice(hi+1).filter(r=>r.some(c=>String(c).trim()));
    if(body.length&&(!best||hs*10+body.length>best.total))best={aoa,hi,body,name,total:hs*10+body.length};
  });
  if(!best){showToast("⚠ Aucun tableau trouvé dans "+file.name);return}
  const headers=best.aoa[best.hi].map(h=>String(h).trim());
  const iDoc=headers.findIndex(h=>/^(type de )?document|^pi[eè]ce|^doc/i.test(h));
  if(iDoc>=0){integDocImportStart(file,wb,best,headers);return}
  const used=new Set();const map={};
  INTEG_COLS.forEach(c=>{const i=headers.findIndex((h,j)=>!used.has(j)&&c.re.test(h)&&!integDocFromHeader(h));map[c.k]=i;if(i>=0)used.add(i)});
  const docCols=headers.map((h,i)=>({i,type:used.has(i)?null:integDocFromHeader(h),h})).filter(x=>x.type);
  _integImport={file:file.name+(wb.SheetNames.length>1?" · feuille « "+best.name+" »":""),headers,body:best.body,map,docCols};
  integImportPreview();
};
function integImportRows(){
  const R=_integImport;const g=(r,k)=>R.map[k]>=0?r[R.map[k]]:"";
  return R.body.map((r,i)=>{
    const nom=String(g(r,"nom")||"").trim().replace(/\s+/g," ");
    const arrivee=integParseDate(g(r,"arrivee")),sortie=integParseDate(g(r,"sortie"));
    const clubRaw=String(g(r,"club")||"").trim();
    const club=integMatchClub(clubRaw)||R.defaultClub||"";
    const docs=R.docCols.map(d=>{const v=integDocValue(r[d.i]);return v?Object.assign({type:d.type},v):null}).filter(Boolean);
    let error="";
    if(!nom)error="nom manquant";else if(!arrivee)error="date d'arrivée manquante ou illisible";else if(!club)error="club non reconnu ("+(clubRaw||"vide")+")";else if(sortie&&sortie<arrivee)error="sortie avant l'arrivée";
    const exist=integList().find(a=>integNormTxt(a.nom)===integNormTxt(nom)&&a.dateArrivee===arrivee);
    const keep=R.keep&&R.keep[i]!==undefined?R.keep[i]:true;
    return {i,nom,arrivee,sortie,club,clubRaw,contrat:integMatchContrat(g(r,"contrat")),poste:String(g(r,"poste")||"").trim(),heures:String(g(r,"heures")||"").trim(),tuteur:String(g(r,"tuteur")||"").trim(),notes:String(g(r,"notes")||"").trim(),docs,error,exist,keep};
  });
}
function integImportPreview(){
  const R=_integImport;const rows=integImportRows();
  const opt=sel=>`<option value="-1">— aucune —</option>`+R.headers.map((h,i)=>`<option value="${i}" ${i===sel?"selected":""}>${integEsc(h||"(colonne "+(i+1)+")")}</option>`).join("");
  const ok=rows.filter(r=>!r.error&&r.keep);
  showModal(`<div class="form-title">📥 Import Excel — intégration</div>
    <div style="font-size:12px;color:#6B7280;margin-bottom:10px">${integEsc(R.file)} · ${rows.length} ligne(s) · ${rows.filter(r=>r.error).length} en erreur · ${rows.filter(r=>r.exist&&!r.error).length} déjà présente(s) (mise à jour)</div>
    <details ${rows.some(r=>r.error)?"open":""} style="margin-bottom:10px"><summary style="cursor:pointer;font-size:13px;font-weight:600">Correspondance des colonnes</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;margin-top:8px">${INTEG_COLS.map(c=>`<div><label class="form-label">${c.label}</label><select class="form-select" style="padding:6px" onchange="_integImport.map['${c.k}']=parseInt(this.value);integImportPreview()">${opt(R.map[c.k])}</select></div>`).join("")}
      <div><label class="form-label">Club par défaut (si colonne vide)</label><select class="form-select" style="padding:6px" onchange="_integImport.defaultClub=this.value;integImportPreview()"><option value="">—</option>${clubOpts(R.defaultClub||"")}</select></div></div>
      <div style="font-size:11px;color:#9CA3AF;margin-top:6px">Colonnes documents détectées : ${R.docCols.length?R.docCols.map(d=>integEsc(d.h)+" → "+integEsc(d.type)).join(" · "):"aucune"}</div></details>
    <div style="max-height:45vh;overflow:auto"><table class="data-table" style="font-size:12px"><thead><tr><th></th><th>Nom</th><th>Club</th><th>Contrat</th><th>Arrivée</th><th>Sortie</th><th>Docs signés</th></tr></thead><tbody>
    ${rows.map(r=>r.error?`<tr style="background:#FEF2F2"><td></td><td colspan="6" style="color:#DC2626">Ligne ${r.i+1} : ${integEsc(r.nom||"—")} — ${integEsc(r.error)}</td></tr>`:`<tr style="${r.keep?"":"opacity:.45"}"><td><input type="checkbox" ${r.keep?"checked":""} onchange="_integImport.keep=_integImport.keep||{};_integImport.keep[${r.i}]=this.checked;integImportPreview()"></td><td><strong>${integEsc(r.nom)}</strong>${r.exist?' <span class="badge-sm" style="text-transform:none;background:#DBEAFE;color:#1E40AF">mise à jour</span>':""}</td><td>${integEsc(integClubLabel(r.club))}</td><td>${integEsc(r.contrat)}</td><td>${integFmt(r.arrivee)}</td><td>${integFmt(r.sortie)}</td><td>${r.docs.length?r.docs.map(d=>integEsc(d.type.split(" (")[0])+" : "+integDocStatut(d.statut).label).join("<br>"):"—"}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="form-actions"><button class="form-cancel" onclick="_integImport=null;closeModal()">Annuler</button><button class="form-submit" ${ok.length?"":"disabled"} onclick="integImportValider()">Importer ${ok.length} agent${ok.length>1?"s":""}</button></div>`);
}
window.integImportPreview=integImportPreview;
window.integImportValider=function(){
  const rows=integImportRows().filter(r=>!r.error&&r.keep);
  const s=integSettings();let crees=0,maj=0;
  rows.forEach((r,n)=>{
    let a=r.exist;
    if(!a){
      const base=Date.now()+n*1000;
      a={id:base,nom:r.nom,club:r.club,contrat:r.contrat,dateArrivee:r.arrivee,dateSortie:r.sortie,poste:r.poste||"Agent d'accueil",heures:r.heures,tuteur:r.tuteur,notes:r.notes,finEssaiManuelle:"",
        ficheposte:{remise:false,signee:false,date:""},decision:"",archive:false,
        formations:s.formations.map((x,i)=>({id:base+100+i,label:x.label,echeance:integAdd(r.arrivee,Math.max(0,(parseInt(x.jours)||0)-1)),faite:false,dateFaite:""})),
        etapes:s.etapes.map((l,i)=>({id:base+300+i,label:l,faite:false,date:""})),
        documents:integDossierPieces().map((p,i)=>({id:base+500+i,type:p,statut:"a_signer",date:"",lien:"",note:""}))};
      integList().push(a);crees++;
    }else{
      ["club","contrat","poste","heures","tuteur","notes"].forEach(k=>{if(r[k])a[k]=r[k]});
      if(r.sortie)a.dateSortie=r.sortie;
      maj++;
    }
    a.documents=a.documents||[];
    r.docs.forEach((d,j)=>{
      const ex=a.documents.find(x=>x.type===d.type);
      const date=d.date||(ex&&ex.date)||integToday();
      if(ex){ex.statut=d.statut;ex.date=date}else a.documents.push({id:Date.now()+n*1000+700+j,type:d.type,statut:d.statut,date,lien:"",note:"Import Excel"});
      if(d.type==="Fiche de poste"&&d.statut==="signe"){a.ficheposte=a.ficheposte||{};a.ficheposte.signee=true;a.ficheposte.remise=true;a.ficheposte.date=a.ficheposte.date||date}
    });
  });
  _integImport=null;closeModal();
  integSaveRender("Import Excel intégration : "+crees+" créé(s), "+maj+" mis à jour");
  addNotification("📥 Import intégration",crees+" agent(s) ajouté(s), "+maj+" mis à jour","info");
};

// Modèle Excel vierge à remplir
window.integModeleExcel=async function(){
  const ok=await loadXLSX();if(!ok)return;
  const rows=[["Nom","Club","Contrat","Date d'arrivée","Date de sortie","Poste","Heures","Tuteur","Contrat signé","Fiche de poste signée","Règlement intérieur","Note"],
    ["DUPONT Marie","KP 7215 – Serris","CDD","05/01/2027","31/03/2027","Agent d'accueil","24","","oui","non","oui","Exemple — à supprimer"]];
  const ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=rows[0].map(h=>({wch:Math.max(14,h.length+2)}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Intégration");
  XLSX.writeFile(wb,"Modele_integration_agents.xlsx");
};
// Export du suivi complet
window.integExportExcel=async function(){
  const ok=await loadXLSX();if(!ok)return;
  const st=d=>d?integDocStatut(d.statut).label+(d.date?" ("+integFmt(d.date)+")":""):"";
  const docTypes=[...new Set(integList().flatMap(a=>(a.documents||[]).map(d=>d.type)))];
  const rows=[["Nom","Club","Contrat","Date d'arrivée","Date de sortie","Fin période d'essai","Poste","Heures","Tuteur","Fiche de poste signée","Formations faites","Formations en retard","Avancement %","Décision fin de contrat","Archivé",...docTypes]];
  const t=integToday();
  integList().filter(a=>selectedClub==="all"||a.club===selectedClub).forEach(a=>{
    const f=a.formations||[];
    rows.push([a.nom,integClubLabel(a.club),a.contrat,integFmt(a.dateArrivee),integFmt(a.dateSortie),integFmt(integFinEssaiVal(a)),a.poste||"",a.heures||"",a.tuteur||"",(a.ficheposte||{}).signee?"Oui":"Non",f.filter(x=>x.faite).length+"/"+f.length,f.filter(x=>!x.faite&&x.echeance&&x.echeance<t).map(x=>x.label).join(" ; "),integProgress(a),{renouveler:"Renouvellement",cdi:"CDI",fin:"Fin de contrat"}[a.decision]||"À décider",a.archive?"Oui":"Non",...docTypes.map(ty=>st((a.documents||[]).find(d=>d.type===ty)))]);
  });
  const ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=rows[0].map(h=>({wch:Math.max(12,String(h).length+2)}));
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Suivi intégration");
  XLSX.writeFile(wb,"Suivi_integration_"+t+".xlsx");
};


// ─── Import d'une liste de DOCUMENTS (une ligne = un document d'un agent) ───
// Colonnes : Agent | Document | Statut | Date | Lien | Note  (Club facultatif)
let _integDocImport=null;
const INTEG_DOC_COLS=[
  {k:"nom",label:"Agent *",re:/^(nom|agent|name|collaborateur|salari|employ)/i},
  {k:"type",label:"Document *",re:/^(type de )?document|^pi[eè]ce|^doc/i},
  {k:"statut",label:"Statut",re:/statut|status|[ée]tat|sign/i},
  {k:"date",label:"Date",re:/date/i},
  {k:"lien",label:"Lien",re:/lien|url|link|chemin|emplacement/i},
  {k:"note",label:"Note",re:/note|commentaire|remarque/i},
  {k:"club",label:"Club",re:/club|site|kp/i},
];
function integDocType(v){
  const s=integNormTxt(v);if(!s)return "";
  const hit=INTEG_DOCS.find(d=>integNormTxt(d)===s);if(hit)return hit;
  if(/fiche/.test(s))return "Fiche de poste";
  if(/avenant|renouvel/.test(s))return "Avenant / renouvellement";
  if(/reglement/.test(s))return "Règlement intérieur (accusé de réception)";
  if(/charte|informatique/.test(s))return "Charte informatique / outils";
  if(/tenue/.test(s))return "Remise de tenue";
  if(/contrat/.test(s))return "Contrat de travail";
  return String(v).trim();
}
function integDocStatutTxt(v){
  const s=integNormTxt(v);
  if(!s)return "signe";
  if(/class|archiv/.test(s))return "archive";
  if(/attente|envoy|cours|pending/.test(s))return "envoye";
  if(/a signer|non|^no|manqu|todo/.test(s))return "a_signer";
  return "signe";
}
function integDocImportStart(file,wb,best,headers){
  const used=new Set();const map={};
  INTEG_DOC_COLS.forEach(c=>{const i=headers.findIndex((h,j)=>!used.has(j)&&c.re.test(h));map[c.k]=i;if(i>=0)used.add(i)});
  _integDocImport={file:file.name+(wb.SheetNames.length>1?" · feuille « "+best.name+" »":""),headers,body:best.body,map,keep:{}};
  integDocImportPreview();
}
function integDocImportRows(){
  const R=_integDocImport;const g=(r,k)=>R.map[k]>=0?r[R.map[k]]:"";
  return R.body.map((r,i)=>{
    const nom=String(g(r,"nom")||"").trim().replace(/\s+/g," ");
    const type=integDocType(g(r,"type"));
    const clubRaw=g(r,"club");const club=integMatchClub(clubRaw);
    const cands=integList().filter(a=>integNormTxt(a.nom)===integNormTxt(nom)&&(!club||a.club===club));
    const agent=cands.sort((a,b)=>(a.archive?1:0)-(b.archive?1:0)||(b.dateArrivee||"").localeCompare(a.dateArrivee||""))[0];
    let lien=String(g(r,"lien")||"").trim();if(lien&&!/^https?:\/\//i.test(lien))lien="";
    let error="";
    if(!nom)error="nom de l'agent manquant";else if(!type)error="type de document manquant";else if(!agent)error="agent inconnu dans le module Intégration — crée d'abord sa fiche";
    const ex=agent?(agent.documents||[]).find(d=>d.type===type):null;
    return {i,nom,type,statut:integDocStatutTxt(g(r,"statut")),date:integParseDate(g(r,"date")),lien,note:String(g(r,"note")||"").trim(),agent,ex,error,keep:R.keep[i]!==undefined?R.keep[i]:true};
  });
}
function integDocImportPreview(){
  const R=_integDocImport;const rows=integDocImportRows();
  const opt=sel=>`<option value="-1">— aucune —</option>`+R.headers.map((h,i)=>`<option value="${i}" ${i===sel?"selected":""}>${integEsc(h||"(colonne "+(i+1)+")")}</option>`).join("");
  const ok=rows.filter(r=>!r.error&&r.keep);
  showModal(`<div class="form-title">🔐 Import Excel — documents des agents</div>
    <div style="font-size:12px;color:#6B7280;margin-bottom:10px">${integEsc(R.file)} · ${rows.length} document(s) · ${rows.filter(r=>r.error).length} en erreur · ${rows.filter(r=>r.ex&&!r.error).length} mise(s) à jour</div>
    <details ${rows.some(r=>r.error)?"open":""} style="margin-bottom:10px"><summary style="cursor:pointer;font-size:13px;font-weight:600">Correspondance des colonnes</summary>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:8px">${INTEG_DOC_COLS.map(c=>`<div><label class="form-label">${c.label}</label><select class="form-select" style="padding:6px" onchange="_integDocImport.map['${c.k}']=parseInt(this.value);integDocImportPreview()">${opt(R.map[c.k])}</select></div>`).join("")}</div></details>
    <div style="max-height:45vh;overflow:auto"><table class="data-table" style="font-size:12px"><thead><tr><th></th><th>Agent</th><th>Document</th><th>Statut</th><th>Date</th><th>Lien</th></tr></thead><tbody>
    ${rows.map(r=>r.error?`<tr style="background:#FEF2F2"><td></td><td colspan="5" style="color:#DC2626">Ligne ${r.i+1} : ${integEsc(r.nom||"—")} · ${integEsc(r.type||"—")} — ${integEsc(r.error)}</td></tr>`:`<tr style="${r.keep?"":"opacity:.45"}"><td><input type="checkbox" ${r.keep?"checked":""} onchange="_integDocImport.keep[${r.i}]=this.checked;integDocImportPreview()"></td><td><strong>${integEsc(r.agent.nom)}</strong><div style="color:#9CA3AF">${integEsc(integClubLabel(r.agent.club))}</div></td><td>${integEsc(r.type)}${r.ex?' <span class="badge-sm" style="text-transform:none;background:#DBEAFE;color:#1E40AF">mise à jour</span>':""}</td><td><span class="badge-sm" style="text-transform:none;background:${integDocStatut(r.statut).color}22;color:${integDocStatut(r.statut).color}">${integDocStatut(r.statut).label}</span></td><td>${integFmt(r.date)}</td><td>${r.lien?"✓":"—"}</td></tr>`).join("")}
    </tbody></table></div>
    <div style="font-size:11px;color:#9CA3AF;margin-top:8px">Seuls les statuts, dates et liens sont importés : les fichiers restent dans PeopleDoc / Workday / l'espace Basic-Fit. Les liens qui ne commencent pas par https:// sont ignorés.</div>
    <div class="form-actions"><button class="form-cancel" onclick="_integDocImport=null;closeModal()">Annuler</button><button class="form-submit" ${ok.length?"":"disabled"} onclick="integDocImportValider()">Importer ${ok.length} document${ok.length>1?"s":""}</button></div>`);
}
window.integDocImportPreview=integDocImportPreview;
window.integDocImportValider=function(){
  const rows=integDocImportRows().filter(r=>!r.error&&r.keep);let n=0;
  rows.forEach((r,j)=>{
    const a=r.agent;a.documents=a.documents||[];
    const f={type:r.type,statut:r.statut,date:r.date||(r.ex&&r.ex.date)||integToday()};
    if(r.lien)f.lien=r.lien;if(r.note)f.note=r.note;
    if(r.ex)Object.assign(r.ex,f);else a.documents.push(Object.assign({id:Date.now()+j,lien:"",note:""},f));
    if(r.type==="Fiche de poste"&&(r.statut==="signe"||r.statut==="archive")){a.ficheposte=a.ficheposte||{};a.ficheposte.signee=true;a.ficheposte.remise=true;a.ficheposte.date=a.ficheposte.date||f.date}
    n++;
  });
  _integDocImport=null;closeModal();
  integSaveRender("Import Excel documents : "+n+" document(s)");
  addNotification("🔐 Import documents",n+" document(s) mis à jour dans le coffre-fort","info");
};
window.integModeleDocsExcel=async function(){
  const ok=await loadXLSX();if(!ok)return;
  const ag=integActifs();
  const rows=[["Agent","Club","Document","Statut","Date","Lien","Note"]];
  if(ag.length)ag.forEach(a=>(a.documents||[]).forEach(d=>rows.push([a.nom,integClubLabel(a.club),d.type,integDocStatut(d.statut).label,integFmt(d.date),d.lien||"",d.note||""])));
  else rows.push(["DUPONT Marie","KP 7215 – Serris","Contrat de travail","Signé","05/01/2027","https://…","Exemple — à supprimer"]);
  const ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=[{wch:22},{wch:22},{wch:34},{wch:16},{wch:12},{wch:40},{wch:24}];
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Documents");
  XLSX.writeFile(wb,"Documents_agents_"+integToday()+".xlsx");
};

// ═══ PÉRIODES DE GEL (préparation des salaires) ═════════════════════════
// Pendant un gel : pas de renouvellement de CDD ni de modification de contrat.
// DATA.gelSettings = {periodes:[{id,debut,fin,repet:"aucune"|"mensuel"|"semaines",nSemaines,jusquau,note}], alerteJours:[7,1], margeJours:2}
// Chaque période saisie sert de « première date » : les suivantes sont générées automatiquement.
function gelSettings(){
  if(!DATA.gelSettings)DATA.gelSettings={};
  const g=DATA.gelSettings;
  if(!Array.isArray(g.periodes))g.periodes=[];
  if(!Array.isArray(g.alerteJours))g.alerteJours=[7,1];
  if(g.margeJours==null)g.margeJours=2;
  return g;
}
function gelAddMonths(iso,n){
  const [y,m,d]=iso.split("-").map(Number);
  const t=new Date(Date.UTC(y,m-1+n,1));
  const last=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate();
  return t.getUTCFullYear()+"-"+String(t.getUTCMonth()+1).padStart(2,"0")+"-"+String(Math.min(d,last)).padStart(2,"0");
}
// Toutes les occurrences de gel qui touchent [from, to]
function gelOccurrences(from,to){
  const out=[];
  gelSettings().periodes.forEach(p=>{
    if(!p.debut||!p.fin||p.fin<p.debut)return;
    const len=integDiff(p.debut,p.fin);
    const fin=p.jusquau&&p.jusquau<to?p.jusquau:to;
    for(let k=0;k<400;k++){
      let deb;
      if(p.repet==="mensuel")deb=gelAddMonths(p.debut,k);
      else if(p.repet==="semaines")deb=integAdd(p.debut,k*7*(parseInt(p.nSemaines)||4));
      else deb=k===0?p.debut:null;
      if(!deb||deb>fin)break;
      const f=p.repet==="mensuel"?integAdd(deb,len):integAdd(deb,len);
      if(f>=from)out.push({debut:deb,fin:f,src:p.id,note:p.note||""});
    }
  });
  out.sort((a,b)=>a.debut.localeCompare(b.debut));
  // fusion des chevauchements
  const merged=[];out.forEach(o=>{const l=merged[merged.length-1];if(l&&o.debut<=integAdd(l.fin,1)){if(o.fin>l.fin)l.fin=o.fin}else merged.push(Object.assign({},o))});
  return merged;
}
function gelAt(iso){return gelOccurrences(iso,iso).find(g=>g.debut<=iso&&g.fin>=iso)||null}
function gelEnCours(){return gelAt(integToday())}
function gelProchain(){const t=integToday();return gelOccurrences(t,integAdd(t,400)).find(g=>g.debut>t)||null}
// Dernier jour utile pour faire passer un renouvellement / une modif de contrat avant la date de fin :
// on remonte depuis la veille de la fin en sautant les jours de gel, puis on retire la marge (jours ouvrés RH).
function gelDateLimite(dateFin){
  const t=integToday();if(!dateFin||dateFin<=t)return null;
  const g=gelSettings();
  // marge RH d'abord (temps de traitement), puis on recule tant que le jour tombe dans un gel
  let d=integAdd(dateFin,-1-(parseInt(g.margeJours)||0));
  const occ=gelOccurrences(integAdd(t,-60),dateFin);
  for(let i=0;i<60;i++){const hit=occ.find(o=>o.debut<=d&&o.fin>=d);if(!hit)break;d=integAdd(hit.debut,-1)}
  return {limite:d,gels:occ.filter(o=>o.debut<dateFin&&o.fin>=d)};
}
function gelFmtPeriode(o){return "du "+integFmt(o.debut)+" au "+integFmt(o.fin)}

// Alertes « gel » propres à un agent (ajoutées à integAlertes)
function gelAlertesAgent(a){
  const out=[];const t=integToday();
  if(!gelSettings().periodes.length)return out;
  if(integEstCDD(a)&&!a.decision&&a.dateSortie>t){
    const r=gelDateLimite(a.dateSortie);
    if(r&&r.gels.length){
      const dl=integDiff(t,r.limite);
      const gel=r.gels[r.gels.length-1];
      const txt="❄ Gel "+gelFmtPeriode(gel)+" avant la fin du CDD : renouvellement / avenant à valider au plus tard le "+integFmt(r.limite);
      if(dl<0)out.push({niveau:"urgent",texte:"❄ Date limite dépassée ("+integFmt(r.limite)+") à cause du gel "+gelFmtPeriode(gel)+" — voir les RH tout de suite",cle:"gel_"+gel.debut+"_late"});
      else if(dl<=7)out.push({niveau:"urgent",texte:txt,cle:"gel_"+gel.debut+"_7"});
      else if(dl<=21)out.push({niveau:"warn",texte:txt,cle:"gel_"+gel.debut+"_21"});
    }
  }
  if(a.dateArrivee&&a.dateArrivee>=t){const g=gelAt(a.dateArrivee);if(g)out.push({niveau:"warn",texte:"❄ Arrivée le "+integFmt(a.dateArrivee)+" pendant le gel "+gelFmtPeriode(g)+" — vérifier avec les RH que l'embauche passe",cle:"gelarr_"+g.debut})}
  if(a.decision==="renouveler"&&a.dateSortie>t){const r=gelDateLimite(a.dateSortie);if(r&&r.gels.length&&integDiff(t,r.limite)<=7){const gel=r.gels[r.gels.length-1];out.push({niveau:integDiff(t,r.limite)<0?"urgent":"warn",texte:"❄ Renouvellement prévu : avenant à faire signer avant le "+integFmt(r.limite)+" (gel "+gelFmtPeriode(gel)+")",cle:"gelren_"+gel.debut})}}
  return out;
}

// Notifications générales de gel (J-7, J-1, début) — une seule fois par palier
function checkGelAlerts(){
  try{
    if(!gelSettings().periodes.length)return;
    if(!DATA.integNotifPaliers)DATA.integNotifPaliers=[];
    const t=integToday();const g=gelSettings();
    const occ=gelOccurrences(t,integAdd(t,Math.max(...g.alerteJours,0)+1));
    occ.forEach(o=>{
      const d=integDiff(t,o.debut);
      const cdd=integActifs().filter(a=>integEstCDD(a)&&a.dateSortie>=o.debut&&a.dateSortie<=integAdd(o.fin,10)&&!a.decision);
      const extra=cdd.length?" · CDD à traiter avant : "+cdd.map(a=>a.nom+" (fin "+integFmtShort(a.dateSortie)+")").join(", "):"";
      if(d<=0&&o.fin>=t){
        const k="gelstart_"+o.debut;
        if(!DATA.integNotifPaliers.includes(k)){DATA.integNotifPaliers.push(k);addNotification("❄ Gel en cours "+gelFmtPeriode(o),"Pas de renouvellement de CDD ni de modification de contrat jusqu'au "+integFmt(o.fin)+extra,"urgent")}
        return;
      }
      const palier=[...g.alerteJours].sort((x,y)=>x-y).find(p=>d<=p);
      if(palier===undefined)return;
      const k="gel_"+o.debut+"_J"+palier;
      if(DATA.integNotifPaliers.includes(k))return;
      DATA.integNotifPaliers.push(k);
      addNotification("❄ Gel dans "+d+" jour"+(d>1?"s":"")+" ("+gelFmtPeriode(o)+")","Renouvellements de CDD et modifications de contrat à boucler avant le "+integFmt(integAdd(o.debut,-1))+extra,d<=1?"urgent":"reminder");
    });
    if(DATA.integNotifPaliers.length>300)DATA.integNotifPaliers=DATA.integNotifPaliers.slice(-200);
  }catch(e){console.log("gel alerts:",e)}
}
function integFmtShort(iso){return iso?new Date(iso+"T12:00:00").toLocaleDateString("fr-FR",{day:"2-digit",month:"2-digit"}):"—"}

// Bandeau affiché en haut de l'onglet Intégration
function gelBandeau(){
  const g=gelSettings();
  if(!g.periodes.length)return `<div class="panel" style="border-left:4px solid #0EA5E9;padding:12px 16px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap"><div style="font-size:13px">❄ <strong>Aucune période de gel enregistrée</strong> — ajoute la première date pour activer les rappels de renouvellement des CDD.</div><button class="btn-add" onclick="gelForm()">+ Période de gel</button></div>`;
  const cur=gelEnCours(),nxt=gelProchain(),t=integToday();
  const prochains=gelOccurrences(t,integAdd(t,120)).slice(0,4);
  return `<div class="panel" style="border-left:4px solid ${cur?"#DC2626":"#0EA5E9"};padding:12px 16px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
    <div style="font-size:13px">${cur?`🚫 <strong>Gel en cours ${gelFmtPeriode(cur)}</strong> — pas de renouvellement ni de modification de contrat.`:nxt?`❄ Prochain gel <strong>${gelFmtPeriode(nxt)}</strong> · dans ${integDiff(t,nxt.debut)} j — boucler les avenants avant le ${integFmt(integAdd(nxt.debut,-1))}.`:"❄ Aucun gel à venir"}
    <div style="font-size:11px;color:#6B7280;margin-top:4px">À venir : ${prochains.map(o=>integFmtShort(o.debut)+" → "+integFmtShort(o.fin)).join(" · ")||"—"}</div></div>
    <button class="btn-secondary" style="font-size:11px" onclick="gelForm()">❄ Gérer les gels</button></div></div>`;
}

window.gelForm=function(){
  const g=gelSettings();
  const ligne=p=>`<div style="border:1px solid #F0F0F3;border-radius:10px;padding:10px;margin-bottom:8px">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
      <div style="flex:1;min-width:120px"><label class="form-label">Début</label><input type="date" class="form-input" data-gel="${p.id}" data-k="debut" value="${p.debut||""}"></div>
      <div style="flex:1;min-width:120px"><label class="form-label">Fin</label><input type="date" class="form-input" data-gel="${p.id}" data-k="fin" value="${p.fin||""}"></div>
      <div style="flex:1;min-width:150px"><label class="form-label">Se répète</label><select class="form-select" data-gel="${p.id}" data-k="repet"><option value="mensuel" ${p.repet==="mensuel"?"selected":""}>Tous les mois (mêmes jours)</option><option value="semaines" ${p.repet==="semaines"?"selected":""}>Toutes les N semaines</option><option value="aucune" ${p.repet==="aucune"?"selected":""}>Une seule fois</option></select></div>
      <div style="width:80px"><label class="form-label">N sem.</label><input type="number" min="1" class="form-input" data-gel="${p.id}" data-k="nSemaines" value="${p.nSemaines||4}"></div>
      <div style="flex:1;min-width:120px"><label class="form-label">Jusqu'au (facult.)</label><input type="date" class="form-input" data-gel="${p.id}" data-k="jusquau" value="${p.jusquau||""}"></div>
      <button class="btn-danger" style="padding:6px 10px" onclick="gelSaveFields();DATA.gelSettings.periodes=DATA.gelSettings.periodes.filter(x=>x.id!==${p.id});gelForm()">✕</button></div>
    <input class="form-input" style="margin-top:6px;padding:6px 10px;font-size:12px" data-gel="${p.id}" data-k="note" value="${integEsc(p.note||"")}" placeholder="Note (ex : gel paie de fin de mois)"></div>`;
  const t=integToday();const apercu=gelOccurrences(t,integAdd(t,183));
  showModal(`<div class="form-title">❄ Périodes de gel</div>
    <div style="font-size:12px;color:#6B7280;margin-bottom:10px">Saisis la <strong>première</strong> période connue et sa fréquence : les gels suivants et les rappels sont calculés automatiquement. Si une date bouge, ajoute-la en « une seule fois ».</div>
    ${g.periodes.map(ligne).join("")||'<div style="font-size:12px;color:#9CA3AF;margin-bottom:8px">Aucune période</div>'}
    <button class="btn-secondary" style="font-size:12px;margin-bottom:12px" onclick="gelSaveFields();DATA.gelSettings.periodes.push({id:Date.now(),debut:'',fin:'',repet:'mensuel',nSemaines:4,jusquau:'',note:''});gelForm()">+ Ajouter une période</button>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><div class="form-group" style="flex:1;min-width:160px"><label class="form-label">Rappels avant chaque gel (jours)</label><input class="form-input" id="fGelAl" value="${g.alerteJours.join(", ")}"></div>
    <div class="form-group" style="flex:1;min-width:160px"><label class="form-label">Marge RH avant le gel (jours)</label><input type="number" min="0" class="form-input" id="fGelMarge" value="${g.margeJours}"></div></div>
    <div style="font-size:12px;font-weight:600;margin:4px 0">Aperçu des 6 prochains mois</div>
    <div style="font-size:12px;color:#6B7280;max-height:120px;overflow:auto">${apercu.length?apercu.map(o=>"❄ "+gelFmtPeriode(o)+(o.note?" — "+integEsc(o.note):"")).join("<br>"):"—"}</div>
    <div class="form-actions"><button class="form-cancel" onclick="closeModal()">Annuler</button><button class="btn-secondary" onclick="gelSaveFields();gelForm()">Actualiser l'aperçu</button><button class="form-submit" onclick="gelSaveFields(true)">Enregistrer</button></div>`);
};
window.gelSaveFields=function(final){
  const g=gelSettings();
  document.querySelectorAll("[data-gel]").forEach(el=>{const p=g.periodes.find(x=>x.id==el.dataset.gel);if(p)p[el.dataset.k]=el.value});
  const al=(document.getElementById("fGelAl")||{}).value;
  if(al!==undefined){const v=al.split(",").map(x=>parseInt(x)).filter(x=>x>0);g.alerteJours=v.length?v:[7,1]}
  const mg=(document.getElementById("fGelMarge")||{}).value;if(mg!==undefined&&mg!=="")g.margeJours=Math.max(0,parseInt(mg)||0);
  if(!final)return;
  const bad=g.periodes.find(p=>!p.debut||!p.fin||p.fin<p.debut);
  if(bad){showToast("⚠ Chaque période doit avoir un début et une fin (fin après le début)");return}
  closeModal();integSaveRender("Périodes de gel mises à jour ("+g.periodes.length+")");
};

// ═══ DOSSIER RH (pièces attendues) ══════════════════════════════════════
// Aucun fichier n'est stocké : chaque pièce = statut + date + lien vers l'outil officiel.
const INTEG_DOSSIER_DEFAUT=["Contrat de travail","Fiche de poste","Règlement intérieur (accusé de réception)","Charte informatique / outils","Remise de tenue","DPAE (vérifiée par les RH)","Pièce d'identité / titre (vérif. RH)","Visite d'information et de prévention"];
function integDossierPieces(){const s=integSettings();if(!Array.isArray(s.dossier))s.dossier=[...INTEG_DOSSIER_DEFAUT];return s.dossier}
function integDossierEtat(a){
  const pieces=integDossierPieces();const docs=a.documents||[];
  const ok=pieces.filter(p=>docs.some(d=>d.type===p&&(d.statut==="signe"||d.statut==="archive")));
  const manquantes=pieces.filter(p=>!ok.includes(p));
  return {total:pieces.length,ok:ok.length,manquantes};
}
window.integDossierCompleter=function(id){
  const a=integGet(id);if(!a)return;a.documents=a.documents||[];let n=0;
  integDossierPieces().forEach((p,i)=>{if(!a.documents.some(d=>d.type===p)){a.documents.push({id:Date.now()+i,type:p,statut:"a_signer",date:"",lien:"",note:""});n++}});
  integSaveRender(n?"Dossier RH "+a.nom+" : "+n+" pièce(s) ajoutée(s) à la liste":"");
  if(!n)showToast("✓ Toutes les pièces du dossier sont déjà listées");
};

// ═══ CONTRÔLE AUTOMATIQUE — points anormaux ═════════════════════════════
// Règles de cohérence (Code du travail pour les CDD + bon sens de gestion). Chaque point peut être ignoré.
function integJoursOuvres(deb,fin){let n=0;let d=deb;for(let i=0;i<400&&d<fin;i++){d=integAdd(d,1);const wd=new Date(d+"T12:00:00").getDay();if(wd!==0)n++ /* jours ouvrables : lundi→samedi */}return n}
function integAnomalies(){
  const t=integToday();const out=[];
  const add=(a,gravite,cle,texte,conseil)=>{const k=(a?a.id:"g")+"_"+cle;if((DATA.integIgnores||[]).includes(k))return;out.push({a,gravite,cle:k,texte,conseil})};
  const actifs=integActifs();
  actifs.forEach(a=>{
    const cdd=/CDD|Étudiant/.test(a.contrat||"");
    const docs=a.documents||[];
    if(cdd&&!a.dateSortie)add(a,"haute","sansfin","CDD sans date de fin","Un CDD doit avoir un terme précis (ou une durée minimale pour un remplacement). Renseigne la date de sortie.");
    if(a.dateSortie&&a.dateArrivee&&a.dateSortie<a.dateArrivee)add(a,"haute","dates","Date de sortie avant la date d'arrivée","Corrige les dates dans la fiche.");
    if(cdd&&a.dateSortie&&a.dateArrivee&&integDiff(a.dateArrivee,a.dateSortie)>548)add(a,"haute","18mois","CDD de plus de 18 mois","La durée maximale d'un CDD est en principe de 18 mois, renouvellements compris. À vérifier avec les RH.");
    const nbAv=docs.filter(d=>d.type==="Avenant / renouvellement").length;
    if(cdd&&nbAv>2)add(a,"haute","renouv",nbAv+" avenants de renouvellement","Un CDD ne peut en principe être renouvelé que 2 fois. À vérifier avec les RH.");
    const contrat=docs.find(d=>d.type==="Contrat de travail");
    if(a.dateArrivee&&a.dateArrivee<=t&&(!contrat||contrat.statut==="a_signer")&&integJoursOuvres(a.dateArrivee,t)>2)add(a,"haute","contrat","Contrat pas signé "+integJoursOuvres(a.dateArrivee,t)+" jours ouvrables après l'arrivée","Le contrat de travail (CDD) doit être transmis au salarié dans les 2 jours ouvrables suivant l'embauche.");
    if(a.dateArrivee&&integDiff(a.dateArrivee,t)>7&&!(a.ficheposte||{}).signee)add(a,"moyenne","fiche","Fiche de poste toujours pas signée après 7 jours","Fais-la signer au prochain passage au club.");
    if(a.dateArrivee&&a.dateArrivee<=t&&!a.tuteur)add(a,"basse","tuteur","Pas de tuteur / référent désigné","Désigne un agent référent pour l'accompagner.");
    if(!a.heures)add(a,"basse","heures","Volume horaire non renseigné","Renseigne les heures hebdo pour la cohérence avec le planning.");
    const f=a.formations||[];const retard=f.filter(x=>!x.faite&&x.echeance&&integDiff(x.echeance,t)>14);
    if(retard.length)add(a,"moyenne","formretard",retard.length+" formation(s) en retard de plus de 14 jours","Planifie un créneau de formation ou mets à jour les échéances.");
    if(a.dateSortie&&a.dateSortie<t)add(a,"basse","nonarchive","Contrat terminé le "+integFmt(a.dateSortie)+" mais fiche non archivée","Archive la fiche (bouton 🗄) pour garder le suivi propre.");
    const dos=integDossierEtat(a);
    if(a.dateArrivee&&integDiff(a.dateArrivee,t)>14&&dos.manquantes.length)add(a,"moyenne","dossier","Dossier RH incomplet après 14 jours ("+dos.ok+"/"+dos.total+")","Manque : "+dos.manquantes.join(", "));
    const sansLien=docs.filter(d=>(d.statut==="signe"||d.statut==="archive")&&!d.lien);
    if(sansLien.length>=3)add(a,"basse","liens",sansLien.length+" documents signés sans lien","Ajoute le lien PeopleDoc / Workday pour pouvoir les retrouver.");
    if(a.club&&!DATA.clubs.some(c=>c.name===a.club))add(a,"moyenne","club","Club « "+a.club+" » introuvable dans la liste des clubs","Modifie la fiche et choisis un club du cluster.");
    const team=(DATA.team||[]).find(x=>x.id===a.teamId)||(DATA.team||[]).find(x=>integNormTxt(x.name)===integNormTxt(a.nom));
    if(!team)add(a,"basse","equipe","Absent de « Équipe & Salles »","Ajoute-le dans l'équipe pour qu'il apparaisse dans les plannings et absences.");
    else if(team.club&&a.club&&team.club!==a.club)add(a,"moyenne","clubdiff","Club différent dans « Équipe & Salles » ("+team.club+")","Vérifie quel est le bon club d'affectation.");
  });
  // doublons
  const vus={};actifs.forEach(a=>{const k=integNormTxt(a.nom);(vus[k]=vus[k]||[]).push(a)});
  Object.values(vus).filter(l=>l.length>1).forEach(l=>add(l[0],"moyenne","doublon",l.length+" fiches actives au même nom","Fusionne ou archive la fiche en trop."));
  // global
  if(actifs.some(a=>/CDD|Étudiant/.test(a.contrat||"")&&a.dateSortie>=t)&&!gelSettings().periodes.length)add(null,"moyenne","nogel","CDD en cours mais aucune période de gel enregistrée","Ajoute les dates de gel (bouton ❄ Gels) pour recevoir les rappels de renouvellement.");
  const ord={haute:0,moyenne:1,basse:2};
  return out.sort((x,y)=>ord[x.gravite]-ord[y.gravite]);
}
let _integAnoOpen=true;
function integAnomaliesPanel(){
  const l=integAnomalies().filter(x=>!x.a||selectedClub==="all"||x.a.club===selectedClub);
  const col={haute:"#DC2626",moyenne:"#EA580C",basse:"#6B7280"};
  const ign=(DATA.integIgnores||[]).length;
  return `<div class="panel" style="border-left:4px solid ${l.length?"#DC2626":"#16A34A"}"><div class="panel-header" style="cursor:pointer" onclick="_integAnoOpen=!_integAnoOpen;render()"><span class="panel-title">🔍 Contrôle — points anormaux ${_integAnoOpen?"▾":"▸"}</span><div style="display:flex;gap:6px;align-items:center"><span class="badge" style="background:${l.length?"#FEE2E2":"#D1FAE5"};color:${l.length?"#991B1B":"#065F46"}">${l.length}</span>${l.length?`<button class="btn-secondary" style="font-size:11px" onclick="event.stopPropagation();if(window.claudeAsk){claudeToggle(true);claudeAsk(CLAUDE_RACCOURCIS[0].q)}">🤖 Analyser avec Claude</button><button class="btn-secondary" style="font-size:11px" onclick="event.stopPropagation();integCopierControle()">📋 Copier</button>`:""}${ign?`<button class="btn-secondary" style="font-size:11px" onclick="event.stopPropagation();if(confirm('Réafficher les ${ign} point(s) ignoré(s) ?')){DATA.integIgnores=[];integSaveRender()}">↺ ${ign} ignoré(s)</button>`:""}</div></div>
    ${_integAnoOpen?(l.length?l.map(x=>`<div class="panel-row" style="align-items:flex-start"><div class="row-left" style="cursor:${x.a?"pointer":"default"}" ${x.a?`onclick="_integOpen=${x.a.id};render()"`:""}><div class="dot" style="background:${col[x.gravite]};margin-top:6px"></div><div><div class="row-name">${x.a?integEsc(x.a.nom)+" — ":""}${integEsc(x.texte)}</div><div class="row-sub">${x.a?integEsc(integClubLabel(x.a.club))+" · ":""}${integEsc(x.conseil)}</div></div></div><button class="btn-secondary" style="font-size:10px;padding:3px 8px;white-space:nowrap" title="Ne plus signaler ce point" onclick="integIgnorer('${x.cle}')">Ignorer</button></div>`).join(""):'<div class="empty-state" style="padding:16px;color:#16A34A">✓ Rien d\'anormal détecté</div>'):""}</div>`;
}
window.integIgnorer=function(k){if(!DATA.integIgnores)DATA.integIgnores=[];DATA.integIgnores.push(k);integSaveRender()};
window.integCopierControle=function(){
  const l=integAnomalies().filter(x=>!x.a||selectedClub==="all"||x.a.club===selectedClub);
  const txt="Contrôle intégration — "+integFmt(integToday())+"\n\n"+l.map(x=>"• ["+x.gravite+"] "+(x.a?x.a.nom+" ("+integClubLabel(x.a.club)+") — ":"")+x.texte+"\n  → "+x.conseil).join("\n");
  (navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(()=>showToast("📋 Copié — tu peux le coller dans un mail ou à Claude")).catch(()=>showModal(`<div class="form-title">📋 Contrôle</div><textarea class="form-textarea" rows="14">${integEsc(txt)}</textarea><div class="form-actions"><button class="form-cancel" onclick="closeModal()">Fermer</button></div>`));
};

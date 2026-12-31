// ═══════════════════════════════════════════════════════════════════════
// ASSISTANT CLAUDE — discussion + actions automatisées sur le dashboard
// • Appelle la fonction Firebase « askClaude » (functions/index.js), qui garde
//   la clé API Anthropic côté serveur. Voir GUIDE_CLAUDE.md.
// • Claude peut AGIR via des outils (réorganiser modules/onglets, rappels,
//   fiches d'intégration, dossier RH, gels…). Les actions sont exécutées ici,
//   dans la page, selon le mode de validation choisi (⚙ dans le panneau).
// • Revue automatique : une fois par jour, à la première ouverture du dashboard.
// • Chaque série d'actions peut être annulée (↩) pendant la session.
// ═══════════════════════════════════════════════════════════════════════
let _claudeOpen=false;
let _claudeConv=[];      // messages au format API (texte ou blocs tool_use / tool_result)
let _claudeView=[];      // ce qui est affiché : {kind:"user"|"assistant"|"actions"|"err"|"confirm", ...}
let _claudeBusy=false;
let _claudeMap=null;
let _claudeShowSettings=false;
const _claudeUndo={};    // id → instantané des données avant une série d'actions
let _claudeConfirm=null; // {resolve} pendant une demande de validation

// Actions d'organisation (sans effet sur les dossiers agents)
const CLAUDE_SAFE=["lire_smartsheet","lire_fiche_agent","reorganiser_modules","reorganiser_onglets","creer_rappel","terminer_rappel","naviguer","definir_priorite_club"];
const CLAUDE_LABELS={lire_smartsheet:"Lecture Smartsheet",lire_fiche_agent:"Lecture fiche",reorganiser_modules:"Modules du tableau de bord",reorganiser_onglets:"Ordre des onglets",creer_rappel:"Nouveau rappel",terminer_rappel:"Rappel terminé",definir_priorite_club:"Priorité club",modifier_fiche_agent:"Fiche agent",cocher_element:"Case cochée",replanifier_formation:"Formation replanifiée",maj_document:"Dossier RH",ajouter_periode_gel:"Période de gel",archiver_agent:"Archivage",naviguer:"Navigation"};

function claudeSettings(){
  if(!DATA.claudeSettings)DATA.claudeSettings={};
  const s=DATA.claudeSettings;
  if(s.v!==2){s.v=2;s.anonymiser=false;if(!s.mode)s.mode="auto_orga";if(s.revueAuto===undefined)s.revueAuto=true}
  if(!s.mode)s.mode="auto_orga";
  if(s.vocalDirect===undefined)s.vocalDirect=true;   // commandes vocales appliquées sans validation
  if(s.lectureVoix===undefined)s.lectureVoix=true;   // réponse lue à voix haute après une commande vocale
  return s;
}
function claudeEsc(s){return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")}
function claudeIso(d){const x=new Date(d);return new Date(x.getTime()-x.getTimezoneOffset()*60000).toISOString().split("T")[0]}
function claudeNorm(s){return String(s||"").normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}

// ─── Anonymisation (désactivée par défaut, réglage ⚙) ──────────────────
function claudeBuildMap(){
  const noms=new Set();
  (DATA.team||[]).forEach(t=>t.name&&noms.add(String(t.name).trim()));
  (DATA.integrations||[]).forEach(a=>a.nom&&noms.add(String(a.nom).trim()));
  (DATA.absences||[]).forEach(a=>a.agentName&&noms.add(String(a.agentName).trim()));
  (DATA.cvs||[]).forEach(c=>c.name&&noms.add(String(c.name).trim()));
  const vers={},depuis={};let i=1;
  const liste=[...noms].filter(n=>n.length>=3).sort((a,b)=>b.length-a.length);
  liste.forEach(n=>{const al="Agent "+(i++);vers[n]=al;depuis[al]=n});
  const MOTS=/^(club|agent|meaux|lagny|serris|noisiel|nanteuil|chauconin|victoire|danube|marne|les|des|del|van|von|ben|bin)$/i;
  const parts={};
  liste.forEach(n=>String(n).split(/[\s\-]+/).filter(w=>w.length>=3&&!MOTS.test(w)).forEach(w=>{const k=w.toLowerCase();(parts[k]=parts[k]||new Set()).add(n)}));
  Object.entries(parts).forEach(([w,set])=>{const orig=[...set][0].split(/[\s\-]+/).find(x=>x.toLowerCase()===w);if(vers[orig])return;vers[orig]=set.size===1?vers[[...set][0]]:"Agent ?"});
  _claudeMap={vers,depuis};return _claudeMap;
}
function claudeReEsc(s){return s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")}
function claudeAnon(txt){
  if(!claudeSettings().anonymiser)return String(txt);
  const m=_claudeMap||claudeBuildMap();let out=String(txt);
  Object.keys(m.vers).sort((a,b)=>b.length-a.length).forEach(n=>{out=out.replace(new RegExp("(^|[^\\p{L}])"+claudeReEsc(n)+"(?![\\p{L}])","giu"),(x,pre)=>pre+m.vers[n])});
  return out;
}
function claudeDeanon(txt){
  if(!claudeSettings().anonymiser||!_claudeMap)return String(txt);
  let out=String(txt);
  Object.keys(_claudeMap.depuis).sort((a,b)=>b.length-a.length).forEach(al=>{out=out.replace(new RegExp("\\b"+claudeReEsc(al)+"\\b","g"),_claudeMap.depuis[al])});
  return out;
}
function claudeDeanonObj(o){return JSON.parse(claudeDeanon(JSON.stringify(o)))}

// ─── Contexte (résumé des données envoyé à chaque question) ────────────
function claudeKP(name){const c=(DATA.clubs||[]).find(x=>x.name===name);return c?"KP "+String(c.code||"").replace(/\D/g,"")+" – "+c.name:(name||"—")}
function claudeContexte(){
  const t=claudeIso(new Date());const L=[];
  const sec=(titre,lignes)=>{if(lignes&&lignes.length){L.push("## "+titre);lignes.forEach(l=>L.push("- "+l))}};
  const kp=claudeKP;
  L.push("Aujourd'hui : "+new Date().toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",year:"numeric"})+" · onglet ouvert : "+(typeof activeTab!=="undefined"?activeTab:"?"));
  try{sec("Modules du tableau de bord (id · nom · visible), dans l'ordre actuel",(DATA.modules||[]).map(m=>m.id+" · "+m.name+" · "+(m.visible?"visible":"masqué")))}catch(e){}
  try{sec("Onglets (id · libellé), dans l'ordre actuel",orderedTabs().map(x=>x.id+" · "+x.label))}catch(e){}
  try{sec("Clubs (nom exact à utiliser dans les outils entre crochets)",(DATA.clubs||[]).map(c=>kp(c.name)+" ["+c.name+"] · statut "+(c.status||"?")+" · "+((DATA.team||[]).filter(a=>a.club===c.name).length)+" agents"+(c.priorite?" · priorité : "+c.priorite:"")))}catch(e){}
  try{
    const ints=(DATA.integrations||[]).filter(a=>!a.archive);
    sec("Intégration nouveaux agents (détail via l'outil lire_fiche_agent)",ints.map(a=>{
      const al=typeof integAlertes==="function"?integAlertes(a).map(x=>x.texte):[];
      const dos=typeof integDossierEtat==="function"?integDossierEtat(a):null;
      return a.nom+" · "+kp(a.club)+" · "+a.contrat+" · arrivée "+a.dateArrivee+" · sortie "+(a.dateSortie||"—")+" · avancement "+(typeof integProgress==="function"?integProgress(a):"?")+"% · fiche de poste "+((a.ficheposte||{}).signee?"signée":"non signée")+(dos?" · dossier RH "+dos.ok+"/"+dos.total:"")+" · tuteur "+(a.tuteur||"—")+" · décision fin : "+(a.decision||"à décider")+(al.length?" · alertes : "+al.join(" ; "):"");
    }));
    if(typeof integAnomalies==="function")sec("Points anormaux détectés",integAnomalies().map(x=>"["+x.gravite+"] "+(x.a?x.a.nom+" ("+kp(x.a.club)+") — ":"")+x.texte));
    if(typeof gelOccurrences==="function"){const g=gelOccurrences(t,(typeof integAdd==="function"?integAdd(t,120):t));sec("Périodes de gel à venir (pas de renouvellement CDD ni modif de contrat)",g.length?g.map(o=>o.debut+" → "+o.fin):["aucune enregistrée"])}
  }catch(e){}
  try{
    const fin=claudeIso(Date.now()+14*86400000);
    sec("Congés & absences (14 prochains jours)",(DATA.absences||[]).filter(a=>a.statut!=="refusé"&&(a.dateFin||a.dateDebut)>=t&&a.dateDebut<=fin).slice(0,40).map(a=>(a.agentName||(typeof getAgentName==="function"?getAgentName(a.agentId):"?"))+" · "+kp(a.club)+" · "+(a.type||"")+" · "+a.dateDebut+" → "+(a.dateFin||a.dateDebut)+" · "+(a.statut||"")));
  }catch(e){}
  try{sec("Arrêts maladie / AT en cours",(DATA.arrets||[]).filter(a=>!a.dateFin||a.dateFin>=t).map(a=>(typeof getAgentName==="function"?getAgentName(a.agentId):"?")+" · "+(typeof getAgentClub==="function"?kp(getAgentClub(a.agentId)):"")+" · "+a.type+" depuis le "+a.dateDebut+(a.dateFin?" jusqu'au "+a.dateFin:"")))}catch(e){}
  try{sec("Tickets travaux ouverts",(DATA.tickets||[]).filter(k=>k.status!=="termine").slice(0,30).map(k=>(k.number?k.number+" ":"")+(k.title||"")+" · "+kp(k.club)+(k.salle?" · "+k.salle:"")+" · statut "+(k.status||"")+(k.priority?" · priorité "+k.priority:"")+(k.dateCreated?" · ouvert le "+String(k.dateCreated).slice(0,10):"")))}catch(e){}
  try{sec("Incidents non résolus",(DATA.incidents||[]).filter(i=>!i.resolved).slice(0,30).map(i=>i.type+" · "+kp(i.club)+" · "+(i.severity||"")+" · "+(i.date||"")))}catch(e){}
  try{sec("Rappels en attente (titre exact · date · club)",(DATA.reminders||[]).filter(r=>!r.done).slice(0,40).map(r=>r.title+" · "+String(r.datetime||"").slice(0,16).replace("T"," ")+(r.club&&r.club!=="Tous"?" · "+kp(r.club):"")+(r.priority==="urgent"?" · URGENT":"")))}catch(e){}
  try{sec("Événements du calendrier (7 jours)",(DATA.calEvents||[]).filter(e=>e.date>=t&&e.date<=claudeIso(Date.now()+7*86400000)).slice(0,30).map(e=>e.date+(e.time?" "+e.time:"")+" · "+e.title+(e.club?" · "+e.club:"")))}catch(e){}
  try{sec("Avis Google",(DATA.clubs||[]).filter(c=>c.googleRating).map(c=>kp(c.name)+" : "+c.googleRating+"★ ("+c.googleCount+" avis)"))}catch(e){}
  try{const neg=(DATA.avisGoogle||[]).filter(a=>a.note<=2).slice(-10);sec("Derniers avis négatifs",neg.map(a=>kp(a.club)+" · "+a.note+"★ · "+String(a.texte||"").slice(0,160)))}catch(e){}
  try{if(typeof ssResumeContexte==="function")sec("Smartsheet (détail via l'outil lire_smartsheet) — changements récents et signaux à vérifier",ssResumeContexte())}catch(e){}
  try{sec("Point hebdo par club (Member Happiness, tickets, absences, actions et échéances)",(DATA.clubs||[]).map(hbClub).map(x=>x.kp+" · MH "+x.mh+" · tickets : "+x.tickets+" · "+x.absents+" · actions : "+(x.actions.slice(0,6).join(" ; ")||"aucune")))}catch(e){}
  const pend=(DATA.claudePending||[]);
  if(pend.length)sec("Actions proposées en attente de validation par Laurent",pend.map(p=>CLAUDE_LABELS[p.name]+" : "+claudeDecrire(p.name,p.input)));
  return claudeAnon(L.join("\n"));
}

// ─── Outils : exécution dans la page ───────────────────────────────────
function claudeAgent(nom){
  const l=(DATA.integrations||[]);const n=claudeNorm(nom);
  let hits=l.filter(a=>claudeNorm(a.nom)===n);
  if(!hits.length){const tok=n.split(" ").filter(Boolean);hits=l.filter(a=>{const an=claudeNorm(a.nom);return tok.every(x=>an.split(" ").includes(x))})}
  if(hits.length>1){const actifs=hits.filter(a=>!a.archive);if(actifs.length===1)hits=actifs}
  if(hits.length===1)return hits[0];
  throw new Error(hits.length?"Plusieurs fiches correspondent à « "+nom+" » : "+hits.map(a=>a.nom+" ("+a.club+", arrivée "+a.dateArrivee+")").join(", "):"Aucune fiche d'intégration pour « "+nom+" ». Fiches existantes : "+l.filter(a=>!a.archive).map(a=>a.nom).join(", "));
}
function claudeClub(v,optional){
  if(!v||/^tous$/i.test(v))return optional?"Tous":"";
  const c=(DATA.clubs||[]).find(c=>claudeNorm(c.name)===claudeNorm(v))||(typeof integMatchClub==="function"&&DATA.clubs.find(c=>c.name===integMatchClub(v)));
  if(!c)throw new Error("Club inconnu : « "+v+" ». Clubs : "+DATA.clubs.map(c=>c.name).join(", "));
  return c.name;
}
function claudeDate(v,label){if(!/^\d{4}-\d{2}-\d{2}$/.test(String(v||"")))throw new Error((label||"Date")+" invalide (format AAAA-MM-JJ attendu) : "+v);return v}
function claudeTrouverLibelle(list,lib){
  const n=claudeNorm(lib);
  let h=(list||[]).filter(x=>claudeNorm(x.label)===n);
  if(!h.length)h=(list||[]).filter(x=>claudeNorm(x.label).includes(n)||n.includes(claudeNorm(x.label)));
  if(h.length!==1)throw new Error((h.length?"Plusieurs éléments":"Aucun élément")+" pour « "+lib+" ». Disponibles : "+(list||[]).map(x=>x.label).join(" | "));
  return h[0];
}
function claudeDecrire(name,i){
  i=i||{};
  switch(name){
    case "reorganiser_modules":return [(i.ordre||[]).length?"ordre : "+i.ordre.join(" → "):"",(i.masquer||[]).length?"masquer : "+i.masquer.join(", "):"",(i.afficher||[]).length?"afficher : "+i.afficher.join(", "):""].filter(Boolean).join(" · ")+(i.raison?" ("+i.raison+")":"");
    case "reorganiser_onglets":return (i.ordre||[]).join(" → ")+(i.raison?" ("+i.raison+")":"");
    case "creer_rappel":return i.titre+" — "+i.date+(i.heure?" "+i.heure:"")+(i.club&&i.club!=="Tous"?" · "+i.club:"")+(i.priorite==="urgent"?" · urgent":"");
    case "terminer_rappel":return i.titre;
    case "definir_priorite_club":return i.club+" : "+i.texte;
    case "modifier_fiche_agent":return i.nom+" — "+Object.keys(i).filter(k=>k!=="nom").map(k=>k+" = "+(i[k]===""?"(vide)":i[k])).join(", ");
    case "cocher_element":return i.nom+" — "+({formation:"formation",etape:"étape",fiche_remise:"fiche de poste remise",fiche_signee:"fiche de poste signée"}[i.type]||i.type)+(i.libelle?" « "+i.libelle+" »":"")+" → "+(i.fait?"fait":"à faire");
    case "replanifier_formation":return i.nom+" — « "+i.libelle+" » au "+i.echeance;
    case "maj_document":return i.nom+" — "+i.document+" → "+(typeof integDocStatut==="function"?integDocStatut(i.statut).label:i.statut)+(i.date?" ("+i.date+")":"")+(i.lien?" + lien":"");
    case "ajouter_periode_gel":return "du "+i.debut+" au "+i.fin+(i.repet&&i.repet!=="aucune"?" · répétition "+(i.repet==="mensuel"?"mensuelle":"toutes les "+(i.nSemaines||4)+" semaines"):"");
    case "archiver_agent":return i.nom;
    case "naviguer":return i.onglet+(i.club?" · "+i.club:"");
    case "lire_fiche_agent":return i.nom;
    case "lire_smartsheet":return (i.feuille||"toutes")+" · "+(i.recherche||"");
  }
  return JSON.stringify(i);
}
// Exécute un outil ; renvoie le texte du résultat pour Claude. Lève une erreur si impossible.
function claudeExec(name,i){
  i=i||{};
  const log=m=>{try{logChange("🤖 Claude — "+m)}catch(e){}};
  switch(name){
    case "lire_smartsheet":return typeof ssRecherche==="function"?ssRecherche(i.feuille,i.recherche):"Smartsheet non configuré.";
    case "lire_fiche_agent":{
      const a=claudeAgent(i.nom);
      const f={nom:a.nom,club:a.club,contrat:a.contrat,poste:a.poste,heures:a.heures,tuteur:a.tuteur,dateArrivee:a.dateArrivee,dateSortie:a.dateSortie,finEssai:typeof integFinEssaiVal==="function"?integFinEssaiVal(a):"",decision:a.decision,notes:a.notes,archive:!!a.archive,
        ficheposte:a.ficheposte,formations:(a.formations||[]).map(x=>({libelle:x.label,echeance:x.echeance,faite:x.faite,dateFaite:x.dateFaite})),etapes:(a.etapes||[]).map(x=>({libelle:x.label,faite:x.faite})),documents:(a.documents||[]).map(d=>({document:d.type,statut:d.statut,date:d.date,lien:d.lien?"oui":"non"})),
        alertes:typeof integAlertes==="function"?integAlertes(a).map(x=>x.texte):[]};
      return JSON.stringify(f);
    }
    case "reorganiser_modules":{
      const ids=(DATA.modules||[]).map(m=>m.id);
      const bad=[...(i.ordre||[]),...(i.masquer||[]),...(i.afficher||[])].filter(x=>!ids.includes(x));
      if(bad.length)throw new Error("Modules inconnus : "+bad.join(", ")+". Disponibles : "+ids.join(", "));
      if((i.ordre||[]).length){const ord=i.ordre;const pos=id=>{const k=ord.indexOf(id);return k<0?1000+ids.indexOf(id):k};DATA.modules.sort((a,b)=>pos(a.id)-pos(b.id))}
      (i.masquer||[]).forEach(id=>{DATA.modules.find(m=>m.id===id).visible=false});
      (i.afficher||[]).forEach(id=>{DATA.modules.find(m=>m.id===id).visible=true});
      log("tableau de bord réorganisé ("+(i.raison||"")+")");
      return "Modules mis à jour. Ordre : "+DATA.modules.map(m=>m.id+(m.visible?"":"(masqué)")).join(", ");
    }
    case "reorganiser_onglets":{
      const ids=TABS.map(x=>x.id);const bad=(i.ordre||[]).filter(x=>!ids.includes(x));
      if(bad.length)throw new Error("Onglets inconnus : "+bad.join(", ")+". Disponibles : "+ids.join(", "));
      DATA.tabOrder=[...i.ordre];log("ordre des onglets modifié ("+(i.raison||"")+")");
      return "Onglets réordonnés : "+orderedTabs().map(x=>x.id).join(", ");
    }
    case "creer_rappel":{
      const date=claudeDate(i.date,"Date du rappel");const club=claudeClub(i.club,true);
      const heure=/^\d{1,2}:\d{2}$/.test(i.heure||"")?i.heure.padStart(5,"0"):"09:00";
      const dup=(DATA.reminders||[]).find(r=>!r.done&&claudeNorm(r.title)===claudeNorm(i.titre)&&String(r.datetime||"").slice(0,10)===date);
      if(dup)return "Rappel déjà existant, non recréé : "+dup.title;
      addReminder(String(i.titre).slice(0,200),date,heure,i.priorite==="urgent"?"urgent":"normale",club);
      return "Rappel créé : "+i.titre+" le "+date+" à "+heure;
    }
    case "terminer_rappel":{
      const r=(DATA.reminders||[]).find(r=>!r.done&&claudeNorm(r.title)===claudeNorm(i.titre))||(DATA.reminders||[]).find(r=>!r.done&&claudeNorm(r.title).includes(claudeNorm(i.titre)));
      if(!r)throw new Error("Rappel non trouvé : "+i.titre);
      r.done=true;log("rappel terminé : "+r.title);return "Rappel marqué comme fait : "+r.title;
    }
    case "definir_priorite_club":{
      const c=DATA.clubs.find(c=>c.name===claudeClub(i.club));c.priorite=String(i.texte||"").slice(0,400);
      log("priorité "+c.name+" : "+c.priorite);return "Priorité mise à jour pour "+c.name;
    }
    case "modifier_fiche_agent":{
      const a=claudeAgent(i.nom);const ch=[];
      ["tuteur","heures","poste","notes"].forEach(k=>{if(i[k]!==undefined){a[k]=String(i[k]).slice(0,300);ch.push(k)}});
      if(i.dateSortie!==undefined){if(i.dateSortie){claudeDate(i.dateSortie,"Date de sortie");if(a.dateArrivee&&i.dateSortie<a.dateArrivee)throw new Error("La date de sortie est avant l'arrivée ("+a.dateArrivee+")")}a.dateSortie=i.dateSortie;ch.push("dateSortie")}
      if(i.decision!==undefined){a.decision=i.decision;ch.push("decision")}
      if(!ch.length)throw new Error("Aucun champ à modifier");
      log("fiche "+a.nom+" modifiée ("+ch.join(", ")+")");return "Fiche de "+a.nom+" modifiée : "+ch.join(", ");
    }
    case "cocher_element":{
      const a=claudeAgent(i.nom);const t=claudeIso(new Date());
      if(i.type==="fiche_remise"||i.type==="fiche_signee"){a.ficheposte=a.ficheposte||{};if(i.type==="fiche_remise")a.ficheposte.remise=!!i.fait;else{a.ficheposte.signee=!!i.fait;a.ficheposte.date=i.fait?(a.ficheposte.date||t):"";if(i.fait)a.ficheposte.remise=true}log("fiche de poste "+a.nom+" : "+i.type+" = "+i.fait);return "Fiche de poste de "+a.nom+" mise à jour"}
      const list=i.type==="formation"?a.formations:a.etapes;const x=claudeTrouverLibelle(list,i.libelle||"");
      if(i.type==="formation"){x.faite=!!i.fait;x.dateFaite=i.fait?t:""}else{x.faite=!!i.fait;x.date=i.fait?t:""}
      log(i.type+" « "+x.label+" » de "+a.nom+" → "+(i.fait?"fait":"à faire"));return "« "+x.label+" » de "+a.nom+" : "+(i.fait?"fait":"à faire");
    }
    case "replanifier_formation":{
      const a=claudeAgent(i.nom);const x=claudeTrouverLibelle(a.formations,i.libelle);x.echeance=claudeDate(i.echeance,"Échéance");
      log("formation « "+x.label+" » de "+a.nom+" replanifiée au "+x.echeance);return "Formation replanifiée au "+x.echeance;
    }
    case "maj_document":{
      const a=claudeAgent(i.nom);a.documents=a.documents||[];
      const type=typeof integDocType==="function"?integDocType(i.document):i.document;
      if(!["a_signer","envoye","signe","archive"].includes(i.statut))throw new Error("Statut invalide");
      if(i.lien&&!/^https?:\/\//i.test(i.lien))throw new Error("Le lien doit commencer par https://");
      if(i.date)claudeDate(i.date,"Date du document");
      let d=a.documents.find(x=>x.type===type);
      if(!d){d={id:Date.now(),type,statut:"a_signer",date:"",lien:"",note:""};a.documents.push(d)}
      d.statut=i.statut;if(i.date)d.date=i.date;else if(!d.date&&i.statut!=="a_signer")d.date=claudeIso(new Date());if(i.lien)d.lien=i.lien;
      if(type==="Fiche de poste"&&(i.statut==="signe"||i.statut==="archive")){a.ficheposte=a.ficheposte||{};a.ficheposte.signee=true;a.ficheposte.remise=true;a.ficheposte.date=a.ficheposte.date||d.date}
      log("dossier RH "+a.nom+" : "+type+" → "+i.statut);return type+" de "+a.nom+" : "+i.statut;
    }
    case "ajouter_periode_gel":{
      claudeDate(i.debut,"Début");claudeDate(i.fin,"Fin");if(i.fin<i.debut)throw new Error("Fin avant le début");
      const g=gelSettings();
      if(g.periodes.some(p=>p.debut===i.debut&&p.fin===i.fin))return "Cette période existe déjà";
      g.periodes.push({id:Date.now(),debut:i.debut,fin:i.fin,repet:i.repet||"aucune",nSemaines:i.nSemaines||4,jusquau:"",note:"Ajoutée par Claude"});
      log("période de gel ajoutée "+i.debut+" → "+i.fin);return "Période de gel ajoutée";
    }
    case "archiver_agent":{const a=claudeAgent(i.nom);a.archive=true;log("fiche "+a.nom+" archivée");return "Fiche de "+a.nom+" archivée"}
    case "naviguer":{
      const tab=TABS.find(x=>x.id===i.onglet||claudeNorm(x.label)===claudeNorm(i.onglet));
      if(!tab)throw new Error("Onglet inconnu. Disponibles : "+TABS.map(x=>x.id).join(", "));
      activeTab=tab.id;if(i.club)selectedClub=claudeClub(i.club,false)||"all";
      return "Onglet « "+tab.label+" » ouvert";
    }
  }
  throw new Error("Outil inconnu : "+name);
}
let _claudeVoixEnCours=false; // vrai pendant le traitement d'une commande vocale
function claudeBesoinValidation(name,unattended){
  if(name==="lire_fiche_agent"||name==="lire_smartsheet"||name==="naviguer")return false;
  if(_claudeVoixEnCours&&!unattended&&claudeSettings().vocalDirect)return false;
  const mode=claudeSettings().mode;
  if(mode==="auto"&&!unattended)return false;
  if(mode==="demander")return true;
  return !CLAUDE_SAFE.includes(name); // auto_orga (et revue automatique) : seules les actions d'organisation passent seules
}

// ─── Boucle de conversation avec actions ────────────────────────────────
async function claudeCall(payload){
  const fn=firebase.app().functions("europe-west1").httpsCallable("askClaude",{timeout:120000});
  const res=await fn(payload);return res.data||{};
}
function claudeAttendreValidation(items){
  return new Promise(resolve=>{
    _claudeConfirm={resolve,items};
    _claudeView.push({kind:"confirm",items});
    claudeRender();
    if(!_claudeOpen)showToast("🤖 L'assistant attend ta validation");
  });
}
window.claudeValider=function(ok){
  if(!_claudeConfirm)return;
  const c=_claudeConfirm;_claudeConfirm=null;
  const v=_claudeView.find(x=>x.kind==="confirm"&&x.items===c.items);if(v)v.done=ok?"✅ Validé":"✋ Refusé";
  c.resolve(ok);
};
// Exécute les tool_use d'une réponse ; renvoie les blocs tool_result
async function claudeTraiterOutils(blocs,unattended){
  const uses=blocs.filter(b=>b.type==="tool_use");
  const resultats={};
  const aValider=[],directs=[];
  uses.forEach(u=>{const input=claudeDeanonObj(u.input||{});(claudeBesoinValidation(u.name,unattended)?aValider:directs).push({u,input})});
  // Exécute une liste d'actions et affiche le bilan (avec possibilité d'annuler)
  const executer=(liste,prefixe)=>{
    if(!liste.length)return;
    const modifiantes=liste.filter(x=>!["lire_fiche_agent","lire_smartsheet","naviguer"].includes(x.u.name));
    let undoId=null;if(modifiantes.length){undoId="u"+Date.now()+Math.floor(Math.random()*1000);_claudeUndo[undoId]=JSON.stringify(DATA)}
    const lignes=[];
    liste.forEach(({u,input})=>{
      try{const r=claudeExec(u.name,input);resultats[u.id]={texte:r};if(!["lire_fiche_agent","lire_smartsheet"].includes(u.name))lignes.push({ok:true,txt:CLAUDE_LABELS[u.name]+" : "+claudeDecrire(u.name,input)})}
      catch(e){resultats[u.id]={texte:"ERREUR : "+e.message,err:true};lignes.push({ok:false,txt:CLAUDE_LABELS[u.name]+" : "+e.message})}
    });
    if(lignes.length||modifiantes.length){try{saveData()}catch(e){}try{render()}catch(e){}}
    if(lignes.length)_claudeView.push({kind:"actions",titre:prefixe,lignes,undoId});
    claudeRender();
  };
  // 1. les actions autorisées passent tout de suite
  executer(directs,"");
  // 2. les autres : validation (ou mise en attente si la revue tourne sans toi)
  if(aValider.length){
    if(unattended){
      if(!DATA.claudePending)DATA.claudePending=[];
      aValider.forEach(({u,input})=>{DATA.claudePending.push({id:Date.now()+Math.floor(Math.random()*100000),name:u.name,input,date:claudeIso(new Date())});resultats[u.id]={texte:"En attente de validation par Laurent (proposition enregistrée)."}});
      _claudeView.push({kind:"actions",lignes:aValider.map(({u,input})=>({ok:null,txt:"⏳ À valider — "+CLAUDE_LABELS[u.name]+" : "+claudeDecrire(u.name,input)}))});
      try{saveData()}catch(e){}
    }else{
      const accord=await claudeAttendreValidation(aValider.map(({u,input})=>({name:u.name,input})));
      if(accord)executer(aValider,"");
      else aValider.forEach(({u})=>{resultats[u.id]={texte:"Refusé par Laurent : action non appliquée."}});
    }
  }
  return uses.map(u=>({type:"tool_result",tool_use_id:u.id,content:claudeAnon(resultats[u.id]?resultats[u.id].texte:"Non exécuté."),is_error:!!(resultats[u.id]&&resultats[u.id].err)}));
}
// Envoie une question et gère les allers-retours d'actions. Renvoie le dernier texte de Claude.
async function claudeConverser(question,opts){
  opts=opts||{};
  claudeBuildMap();
  const conv=opts.conv||_claudeConv;
  conv.push({role:"user",content:claudeAnon(question)});
  let dernier="";
  for(let tour=0;tour<8;tour++){
    const res=await claudeCall({contexte:claudeContexte(),messages:conv,outils:true});
    if(res.fournisseur&&claudeSettings().fournisseur!==res.fournisseur){claudeSettings().fournisseur=res.fournisseur;try{saveData()}catch(e){}}
    const contenu=Array.isArray(res.contenu)&&res.contenu.length?res.contenu:[{type:"text",text:res.texte||"(réponse vide)"}];
    conv.push({role:"assistant",content:contenu});
    const txt=contenu.filter(b=>b.type==="text").map(b=>b.text).join("\n").trim();
    if(txt){dernier=claudeDeanon(txt);if(!opts.silencieux)_claudeView.push({kind:"assistant",text:dernier})}
    if(res.stop_reason!=="tool_use"||!contenu.some(b=>b.type==="tool_use"))break;
    if(!opts.silencieux)claudeRender();
    const results=await claudeTraiterOutils(contenu,!!opts.unattended);
    conv.push({role:"user",content:results});
    if(!opts.silencieux)claudeRender();
  }
  // garde l'historique raisonnable (on coupe sur un message utilisateur texte)
  if(conv.length>40){conv.splice(0,conv.length-40);while(conv.length&&(conv[0].role!=="user"||Array.isArray(conv[0].content)))conv.shift()}
  return dernier;
}
window.claudeAsk=async function(q,opts){
  opts=opts||{};
  if(_claudeBusy)return;
  const el=document.getElementById("claudeQ");
  q=(q||(el&&el.value)||"").trim();if(!q)return;
  _claudeOpen=true;
  _claudeView.push({kind:"user",text:(opts.voix?"🎤 ":"")+q});
  _claudeBusy=true;_claudeVoixEnCours=!!opts.voix;claudeRender();
  const sauvegarde=_claudeConv.length;
  let reponse="";
  try{
    const consigne=opts.voix?"\n\n[Commande dictée à la voix : applique directement les actions demandées, puis réponds en 2 phrases courtes maximum, sans liste ni mise en forme, car la réponse sera lue à voix haute.]":"";
    reponse=await claudeConverser(q+consigne);
  }catch(e){
    console.error("askClaude:",e);
    _claudeConv.splice(sauvegarde); // l'échange raté n'est pas renvoyé à Claude
    reponse="⚠ "+claudeErreurTexte(e);
    _claudeView.push({kind:"err",text:reponse});
  }
  _claudeBusy=false;_claudeVoixEnCours=false;claudeRender();
  if(opts.voix&&claudeSettings().lectureVoix)claudeParler(reponse,()=>{if(_claudeMainsLibres)claudeEcouter()});
  else if(opts.voix&&_claudeMainsLibres)claudeEcouter();
};

// ─── Voix : dictée (micro) et lecture à voix haute ─────────────────────
let _claudeReco=null,_claudeEcoute=false,_claudeMainsLibres=false;
function claudeRecoDispo(){return !!(window.SpeechRecognition||window.webkitSpeechRecognition)}
window.claudeEcouter=function(){
  if(_claudeBusy)return;
  if(!claudeRecoDispo()){
    showToast("🎤 Dictée directe indisponible sur ce navigateur : utilise le micro du clavier");
    const q=document.getElementById("claudeQ");if(q)q.focus();return;
  }
  if(_claudeEcoute){try{_claudeReco.stop()}catch(e){}return}
  try{window.speechSynthesis&&speechSynthesis.cancel()}catch(e){}
  const R=window.SpeechRecognition||window.webkitSpeechRecognition;
  const r=new R();_claudeReco=r;
  r.lang="fr-FR";r.interimResults=true;r.continuous=false;r.maxAlternatives=1;
  let final="";
  r.onresult=ev=>{let t="";for(let i=0;i<ev.results.length;i++){t+=ev.results[i][0].transcript;if(ev.results[i].isFinal)final=t}
    const q=document.getElementById("claudeQ");if(q)q.value=t};
  r.onerror=ev=>{_claudeEcoute=false;claudeRender();if(ev.error==="not-allowed"||ev.error==="service-not-allowed"){_claudeMainsLibres=false;showToast("🎤 Autorise le micro pour ce site dans les réglages du navigateur")}};
  r.onend=()=>{
    _claudeEcoute=false;
    const q=document.getElementById("claudeQ");const txt=(final||(q&&q.value)||"").trim();
    if(q)q.value="";
    claudeRender();
    if(!txt){if(_claudeMainsLibres)setTimeout(claudeEcouter,400);return}
    if(/^(stop|arr[eê]te|c'?est (bon|tout)|merci c'?est tout|fin)\.?$/i.test(txt)){_claudeMainsLibres=false;claudeRender();claudeParler("D'accord, j'arrête d'écouter.");return}
    claudeAsk(txt,{voix:true});
  };
  _claudeEcoute=true;_claudeOpen=true;claudeRender();
  try{r.start()}catch(e){_claudeEcoute=false;claudeRender()}
};
window.claudeMainsLibres=function(){
  _claudeMainsLibres=!_claudeMainsLibres;claudeRender();
  if(_claudeMainsLibres){showToast("🎙 Mains libres : je t'écoute après chaque réponse. Dis « stop » pour arrêter.");if(!_claudeEcoute&&!_claudeBusy)claudeEcouter()}
  else{try{_claudeReco&&_claudeReco.stop()}catch(e){}try{speechSynthesis.cancel()}catch(e){}}
};
/* Voix de lecture : réglée par appareil (les voix installées diffèrent entre PC, iPhone, navigateurs) */
function claudeVoixPref(){let p={};try{p=JSON.parse(localStorage.getItem("claudeVoix")||"{}")||{}}catch(e){}
  return {nom:p.nom||"",vitesse:Number(p.vitesse)||1.05,hauteur:Number(p.hauteur)||1}}
function claudeVoixSet(k,v){const p=claudeVoixPref();p[k]=v;try{localStorage.setItem("claudeVoix",JSON.stringify(p))}catch(e){}}
function claudeVoixListe(){try{return speechSynthesis.getVoices().filter(v=>/^fr/i.test(v.lang))}catch(e){return[]}}
function claudeVoixChoisie(){const l=claudeVoixListe(),n=claudeVoixPref().nom;return (n&&l.find(v=>v.name===n))||l[0]||null}
window.claudeVoixTest=function(){claudeParler("Bonjour Laurent, voici ma nouvelle voix pour ton tableau de bord.")};
try{if("speechSynthesis" in window)speechSynthesis.onvoiceschanged=()=>{if(typeof _claudeShowSettings!=="undefined"&&_claudeShowSettings&&_claudeOpen)claudeRender()}}catch(e){}
function claudeVoixReglages(){
  if(!("speechSynthesis" in window))return '<div style="color:#9CA3AF;margin-top:6px">Lecture vocale non disponible sur ce navigateur.</div>';
  const l=claudeVoixListe(),p=claudeVoixPref(),c=claudeVoixChoisie();
  const opts=l.length?l.map(v=>`<option value="${claudeEsc(v.name)}" ${c&&c.name===v.name?"selected":""}>${claudeEsc(v.name.replace(/^Microsoft |^Google /,""))} (${claudeEsc(v.lang)})${v.localService?"":" · en ligne"}</option>`).join(""):'<option>Chargement des voix…</option>';
  return `<div style="font-weight:700;margin:10px 0 4px">🔊 Voix de l'assistant <span style="font-weight:400;color:#9CA3AF">(propre à cet appareil)</span></div>
    <select onchange="claudeVoixSet('nom',this.value);claudeVoixTest()" style="width:100%;padding:4px;border:1px solid #E5E7EB;border-radius:6px;font-size:12px">${opts}</select>
    <label style="display:flex;align-items:center;gap:6px;margin-top:6px">Vitesse <input type="range" min="0.7" max="1.5" step="0.05" value="${p.vitesse}" oninput="this.nextElementSibling.textContent=Number(this.value).toFixed(2)" onchange="claudeVoixSet('vitesse',Number(this.value));claudeVoixTest()" style="flex:1"><span>${p.vitesse.toFixed(2)}</span></label>
    <label style="display:flex;align-items:center;gap:6px">Tonalité <input type="range" min="0.6" max="1.4" step="0.05" value="${p.hauteur}" oninput="this.nextElementSibling.textContent=Number(this.value).toFixed(2)" onchange="claudeVoixSet('hauteur',Number(this.value));claudeVoixTest()" style="flex:1"><span>${p.hauteur.toFixed(2)}</span></label>
    <button onclick="claudeVoixTest()" style="margin-top:4px;font-size:11px;border:1px solid #E5E7EB;background:#fff;border-radius:6px;padding:3px 9px;cursor:pointer">▶ Écouter</button>`;
}
function claudeParler(txt,ensuite){
  try{
    if(!("speechSynthesis" in window)||!txt){ensuite&&ensuite();return}
    const propre=String(txt).replace(/\*\*|__|#+|`/g,"").replace(/^\s*[-•*]\s+/gm,"").replace(/https?:\S+/g,"").replace(/\n+/g,". ").slice(0,700);
    const u=new SpeechSynthesisUtterance(propre);u.lang="fr-FR";
    const pv=claudeVoixPref();u.rate=pv.vitesse;u.pitch=pv.hauteur;
    const v=claudeVoixChoisie();if(v){u.voice=v;u.lang=v.lang}
    u.onend=()=>{ensuite&&setTimeout(ensuite,300)};u.onerror=()=>{ensuite&&ensuite()};
    speechSynthesis.cancel();speechSynthesis.speak(u);
  }catch(e){ensuite&&ensuite()}
}
window.claudeAnnuler=function(id){
  const snap=_claudeUndo[id];if(!snap)return;
  if(!confirm("Annuler les changements faits par Claude dans cette série ? (tes propres modifications faites depuis seront aussi annulées)"))return;
  DATA=JSON.parse(snap);hydrateData();delete _claudeUndo[id];
  try{logChange("🤖 Changements de Claude annulés")}catch(e){}
  saveData();render();
  const v=_claudeView.find(x=>x.undoId===id);if(v){v.undoId=null;v.annule=true}
  claudeRender();showToast("↩ Changements annulés");
};

// ─── Propositions en attente (revue automatique) ────────────────────────
window.claudePendingAppliquer=function(id,ok){
  const l=DATA.claudePending||[];const p=l.find(x=>x.id===id);if(!p)return;
  DATA.claudePending=l.filter(x=>x.id!==id);
  if(ok){
    const undoId="u"+Date.now();_claudeUndo[undoId]=JSON.stringify(Object.assign({},DATA,{claudePending:l}));
    try{const r=claudeExec(p.name,p.input);_claudeView.push({kind:"actions",lignes:[{ok:true,txt:CLAUDE_LABELS[p.name]+" : "+claudeDecrire(p.name,p.input)}],undoId});showToast("✅ "+r)}
    catch(e){_claudeView.push({kind:"actions",lignes:[{ok:false,txt:CLAUDE_LABELS[p.name]+" : "+e.message}]});showToast("⚠ "+e.message)}
  }
  saveData();render();claudeRender();
};

// ─── Revue automatique quotidienne ──────────────────────────────────────
const CLAUDE_REVUE=`Revue automatique du jour.
1. Analyse les données (intégration, points anormaux, gels, congés, arrêts, tickets, rappels, avis, changements Smartsheet et signaux agents).
2. Réorganise les modules du tableau de bord pour que ce qui compte aujourd'hui soit en haut (masque ce qui est vide ou inutile aujourd'hui, sans masquer « indicateurs »).
3. Crée les rappels vraiment utiles pour aujourd'hui et les 7 prochains jours (dates limites CDD/gel, formations en retard, documents à faire signer), sans doublon avec les rappels existants. 5 rappels maximum.
4. Propose les autres corrections utiles (fiches agents, dossier RH) avec les outils : elles seront mises en attente de ma validation.
5. Termine par un brief de 8 lignes maximum : priorités du jour classées, mouvements d'agents à vérifier (faits uniquement), ce que tu as changé, ce qui attend ma validation. Aucune décision RH à ma place.`;
window.claudeRevue=async function(manuel){
  const s=claudeSettings();const t=claudeIso(new Date());
  if(_claudeBusy)return;
  s.lastReview=t;saveData(); // marqué avant l'appel : la revue ne tourne qu'une fois par jour, sur un seul appareil
  _claudeBusy=true;if(manuel){_claudeOpen=true;_claudeView.push({kind:"user",text:"🗓 Revue du jour"})}claudeRender();
  try{
    const conv=[];
    const brief=await claudeConverser(CLAUDE_REVUE,{conv,unattended:!manuel,silencieux:!manuel});
    DATA.claudeBrief={date:t,texte:brief,heure:new Date().toTimeString().slice(0,5)};
    saveData();render();
    if(!manuel)addNotification("🤖 Revue du jour prête",(brief||"").replace(/\s+/g," ").slice(0,140)+"…","info");
  }catch(e){
    console.error("revue:",e);
    if(manuel)_claudeView.push({kind:"err",text:"⚠ "+claudeErreurTexte(e)});
  }
  _claudeBusy=false;claudeRender();
};
function claudeRevueAuto(){
  try{
    const s=claudeSettings();const t=claudeIso(new Date());
    if(!s.revueAuto||s.lastReview===t||new Date().getHours()<6)return;
    if(!firebase.auth().currentUser||!(DATA.clubs||[]).length)return;
    claudeRevue(false);
  }catch(e){console.log("revue auto:",e)}
}
// Encart dans l'onglet « Aujourd'hui »
function claudeBriefToday(section){
  const b=DATA.claudeBrief;const t=claudeIso(new Date());
  const pend=(DATA.claudePending||[]);
  let h="";
  if(b&&b.date===t&&b.texte)h+=`<div style="padding:12px 20px;font-size:13px;line-height:1.55">${claudeFormat(b.texte)}<div style="font-size:11px;color:#9CA3AF;margin-top:6px">Revue faite à ${b.heure||""} · <a href="#" onclick="event.preventDefault();claudeToggle(true)">ouvrir l'assistant</a></div></div>`;
  if(pend.length)h+=`<div style="padding:4px 20px 12px"><div style="font-size:12px;font-weight:700;margin:6px 0">⏳ ${pend.length} proposition(s) à valider</div>${pend.map(p=>`<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;border:1px solid #F0F0F3;border-radius:8px;padding:6px 10px;margin-bottom:5px;font-size:12px"><span>${claudeEsc(CLAUDE_LABELS[p.name]+" : "+claudeDecrire(p.name,p.input))}</span><span style="white-space:nowrap"><button class="btn-secondary" style="font-size:11px;padding:3px 8px" onclick="claudePendingAppliquer(${p.id},true)">✅</button> <button class="btn-secondary" style="font-size:11px;padding:3px 8px" onclick="claudePendingAppliquer(${p.id},false)">✕</button></span></div>`).join("")}</div>`;
  if(!h)return "";
  return section("🤖","Assistant Claude — revue du jour",pend.length?pend.length+" à valider":null,"#0F1729",h);
}

// ─── Interface ──────────────────────────────────────────────────────────
const CLAUDE_RACCOURCIS=[
  {l:"🗓 Revue du jour",fn:"claudeRevue(true)"},
  {l:"🧩 Réorganise mon dashboard",q:"Réorganise mon tableau de bord et l'ordre de mes onglets pour optimiser mon temps de travail aujourd'hui, d'après les données. Explique en 3 lignes."},
  {l:"🔍 Points anormaux",q:"Analyse les points anormaux et les alertes d'intégration. Classe-les par priorité, crée les rappels utiles et dis-moi quoi faire en premier."},
  {l:"❄ CDD & gels",q:"Quels CDD dois-je traiter avant les prochaines périodes de gel ? Donne les dates limites, crée les rappels correspondants et dis-moi la décision à prendre pour chacun."},
  {l:"📝 Point pour mon BM",q:"Rédige un point de situation synthétique du cluster pour mon Business Manager (factuel, 10 lignes max)."},
];
function claudeInjectUI(){
  if(document.getElementById("claudeFab"))return;
  const css=document.createElement("style");
  css.textContent=`#claudeFab{position:fixed;left:18px;bottom:18px;z-index:1900;background:#0F1729;color:#fff;border:none;border-radius:28px;padding:12px 18px;font-weight:700;font-size:14px;box-shadow:0 8px 24px rgba(0,0,0,.25);cursor:pointer;font-family:inherit}
  #claudePanel{position:fixed;left:18px;bottom:76px;z-index:1950;width:min(460px,calc(100vw - 36px));height:min(680px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.3);display:none;flex-direction:column;overflow:hidden;border:1px solid #E5E7EB}
  #claudePanel.open{display:flex}
  .claude-head{padding:12px 14px;background:#0F1729;color:#fff;display:flex;justify-content:space-between;align-items:center;gap:8px}
  .claude-head button{background:rgba(255,255,255,.12);color:#fff;border:none;border-radius:8px;padding:5px 8px;cursor:pointer;font-size:12px}
  .claude-body{flex:1;overflow:auto;padding:12px;background:#F9FAFB;font-size:13px;line-height:1.5}
  .claude-msg{margin-bottom:10px;padding:10px 12px;border-radius:12px;max-width:94%;word-wrap:break-word}
  .claude-msg.user{background:#FE7F00;color:#fff;margin-left:auto}
  .claude-msg.assistant{background:#fff;border:1px solid #E5E7EB}
  .claude-msg.err{background:#FEF2F2;border:1px solid #FECACA;color:#991B1B}
  .claude-msg.actions{background:#F0FDF4;border:1px solid #BBF7D0;font-size:12px}
  .claude-msg.confirm{background:#FFFBEB;border:1px solid #FDE68A;font-size:12px}
  .claude-chips{display:flex;flex-wrap:wrap;gap:6px;padding:8px 12px;border-top:1px solid #F0F0F3}
  .claude-chips button{font-size:11px;padding:5px 9px;border-radius:14px;border:1px solid #E5E7EB;background:#fff;cursor:pointer;font-family:inherit}
  .claude-input{display:flex;gap:6px;padding:10px 12px;border-top:1px solid #F0F0F3}
  .claude-input textarea{flex:1;resize:none;border:1px solid #D1D5DB;border-radius:10px;padding:8px 10px;font-size:13px;font-family:inherit;height:44px}
  .claude-input button{background:#FE7F00;color:#fff;border:none;border-radius:10px;padding:0 14px;font-weight:700;cursor:pointer}
  .claude-set{padding:10px 14px;border-bottom:1px solid #F0F0F3;font-size:12px;background:#fff}
  .claude-set label{display:flex;gap:8px;align-items:center;margin:5px 0}
  @media print{#claudeFab,#claudePanel{display:none!important}}`;
  document.head.appendChild(css);
  const fab=document.createElement("button");fab.id="claudeFab";fab.onclick=()=>claudeToggle();
  const p=document.createElement("div");p.id="claudePanel";
  document.body.appendChild(fab);document.body.appendChild(p);
  claudeRender();
}
function claudeFormat(t){
  let h=claudeEsc(t);
  h=h.replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/^#{1,4}\s*(.+)$/gm,"<strong>$1</strong>").replace(/^\s*[-•*]\s+/gm,"• ").replace(/\n/g,"<br>");
  return h;
}
function claudeRender(){
  const fab=document.getElementById("claudeFab");
  if(fab){const n=(DATA.claudePending||[]).length;fab.innerHTML="🤖 "+(claudeSettings().fournisseur||"Assistant")+(n?` <span style="background:#FE7F00;border-radius:10px;padding:1px 7px;font-size:11px;margin-left:4px">${n}</span>`:"")+(_claudeBusy?" ⏳":"")}
  const p=document.getElementById("claudePanel");if(!p)return;
  p.className=_claudeOpen?"open":"";
  if(!_claudeOpen)return;
  const s=claudeSettings();
  const modeTxt={demander:"je valide tout",auto_orga:"organisation automatique",auto:"tout automatique"}[s.mode];
  const pend=DATA.claudePending||[];
  const vue=_claudeView.map((m,idx)=>{
    if(m.kind==="user")return `<div class="claude-msg user">${claudeEsc(m.text).replace(/\n/g,"<br>")}</div>`;
    if(m.kind==="err")return `<div class="claude-msg err">${claudeEsc(m.text)}</div>`;
    if(m.kind==="actions")return `<div class="claude-msg actions"><div style="font-weight:700;margin-bottom:4px">⚙ Actions${m.annule?" (annulées)":""}</div>${m.lignes.map(l=>`<div>${l.ok===true?"✅":l.ok===false?"⚠":""} ${claudeEsc(l.txt)}</div>`).join("")}${m.undoId?`<div style="text-align:right;margin-top:6px"><button onclick="claudeAnnuler('${m.undoId}')" style="font-size:11px;border:1px solid #BBF7D0;background:#fff;border-radius:8px;padding:3px 8px;cursor:pointer">↩ Annuler ces changements</button></div>`:""}</div>`;
    if(m.kind==="confirm")return `<div class="claude-msg confirm"><div style="font-weight:700;margin-bottom:4px">✋ L'assistant veut faire ${m.items.length} modification(s) :</div>${m.items.map(x=>`<div>• ${claudeEsc(CLAUDE_LABELS[x.name]+" : "+claudeDecrire(x.name,x.input))}</div>`).join("")}${m.done?`<div style="margin-top:6px;font-weight:600">${m.done}</div>`:`<div style="display:flex;gap:6px;justify-content:flex-end;margin-top:8px"><button onclick="claudeValider(false)" style="font-size:12px;border:1px solid #E5E7EB;background:#fff;border-radius:8px;padding:5px 10px;cursor:pointer">Refuser</button><button onclick="claudeValider(true)" style="font-size:12px;border:none;background:#16A34A;color:#fff;border-radius:8px;padding:5px 12px;cursor:pointer;font-weight:700">✅ Appliquer</button></div>`}</div>`;
    return `<div class="claude-msg assistant">${claudeFormat(m.text)}<div style="margin-top:6px;text-align:right"><button onclick="claudeCopier(${idx})" style="font-size:10px;border:1px solid #E5E7EB;background:#fff;border-radius:8px;padding:2px 8px;cursor:pointer">📋 Copier</button></div></div>`;
  }).join("");
  p.innerHTML=`<div class="claude-head"><div><div style="font-weight:700">🤖 Assistant IA${s.fournisseur?" · "+claudeEsc(s.fournisseur):""}</div><div style="font-size:11px;opacity:.7">Mode : ${modeTxt} · revue du matin ${s.revueAuto?"activée":"désactivée"}</div></div>
    <div style="display:flex;gap:6px"><button title="Réglages" onclick="_claudeShowSettings=!_claudeShowSettings;claudeRender()">⚙</button><button title="Nouvelle discussion" onclick="if(!_claudeBusy){_claudeConv=[];_claudeView=[];claudeRender()}">↺</button><button onclick="claudeToggle(false)">✕</button></div></div>
    ${_claudeShowSettings?`<div class="claude-set"><div style="font-weight:700;margin-bottom:4px">Ce que Claude peut faire seul</div>
      <label><input type="radio" name="clMode" ${s.mode==="demander"?"checked":""} onchange="claudeSettings().mode='demander';saveData();claudeRender()"> Je valide chaque modification</label>
      <label><input type="radio" name="clMode" ${s.mode==="auto_orga"?"checked":""} onchange="claudeSettings().mode='auto_orga';saveData();claudeRender()"> Automatique pour l'organisation (modules, onglets, rappels) · je valide ce qui touche les agents</label>
      <label><input type="radio" name="clMode" ${s.mode==="auto"?"checked":""} onchange="claudeSettings().mode='auto';saveData();claudeRender()"> Tout automatique quand je discute avec lui</label>
      <label style="margin-top:8px"><input type="checkbox" ${s.revueAuto?"checked":""} onchange="claudeSettings().revueAuto=this.checked;saveData();claudeRender()"> Revue automatique chaque matin (à la 1re ouverture)</label>
      <label style="margin-top:8px"><input type="checkbox" ${s.vocalDirect?"checked":""} onchange="claudeSettings().vocalDirect=this.checked;saveData();claudeRender()"> Commandes vocales appliquées directement (sans validation)</label>
      <label><input type="checkbox" ${s.lectureVoix?"checked":""} onchange="claudeSettings().lectureVoix=this.checked;saveData();claudeRender()"> Lire la réponse à voix haute après une commande vocale</label>
      <label><input type="checkbox" ${s.anonymiser?"checked":""} onchange="claudeSettings().anonymiser=this.checked;saveData();claudeRender()"> Anonymiser les noms des agents avant l'envoi</label>
      ${claudeVoixReglages()}
      <div style="color:#9CA3AF;margin-top:4px">La revue automatique ne fait seule que l'organisation ; ses autres propositions attendent ta validation. Chaque série d'actions peut être annulée (↩).</div></div>`:""}
    <div class="claude-body" id="claudeBody">
      ${pend.length?`<div class="claude-msg confirm"><div style="font-weight:700;margin-bottom:4px">⏳ ${pend.length} proposition(s) de la revue à valider</div>${pend.map(x=>`<div style="display:flex;justify-content:space-between;gap:6px;align-items:center;margin:3px 0"><span>${claudeEsc(CLAUDE_LABELS[x.name]+" : "+claudeDecrire(x.name,x.input))}</span><span style="white-space:nowrap"><button onclick="claudePendingAppliquer(${x.id},true)" style="font-size:11px;border:none;background:#16A34A;color:#fff;border-radius:6px;padding:2px 7px;cursor:pointer">✅</button> <button onclick="claudePendingAppliquer(${x.id},false)" style="font-size:11px;border:1px solid #E5E7EB;background:#fff;border-radius:6px;padding:2px 7px;cursor:pointer">✕</button></span></div>`).join("")}</div>`:""}
      ${vue||`<div style="color:#6B7280;font-size:12px">Demande-moi d'analyser ou d'<strong>agir</strong> : réorganiser ton tableau de bord, créer des rappels, mettre à jour une fiche d'intégration ou un dossier RH, ajouter une période de gel…<br><br>Exemples : « Marie a fait sa formation sécurité », « Mets l'intégration en premier sur le tableau de bord », « Rappelle-moi le contrat de Paul vendredi ».</div>`}
      ${_claudeBusy?'<div class="claude-msg assistant" style="color:#6B7280">⏳ Claude travaille…</div>':""}</div>
    <div class="claude-chips">${CLAUDE_RACCOURCIS.map((r,i)=>`<button onclick="${r.fn?r.fn:`claudeAsk(CLAUDE_RACCOURCIS[${i}].q)`}" ${_claudeBusy?"disabled":""}>${r.l}</button>`).join("")}</div>
    <div class="claude-input"><button title="Dicter une commande (appliquée directement)" onclick="claudeEcouter()" style="background:${_claudeEcoute?"#DC2626":"#0F1729"}" ${_claudeBusy?"disabled":""}>${_claudeEcoute?"⏺":"🎤"}</button><textarea id="claudeQ" placeholder="${_claudeEcoute?"Je t'écoute…":"Ta question ou ce que tu veux que je fasse…"}" onkeydown="if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();claudeAsk()}"></textarea><button onclick="claudeAsk()" ${_claudeBusy?"disabled":""}>➤</button></div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:0 12px 10px;font-size:11px;color:#6B7280"><span>${_claudeMainsLibres?"🎙 Mains libres activé — dis « stop » pour arrêter":"🎤 = commande vocale appliquée directement"}</span><button onclick="claudeMainsLibres()" style="font-size:11px;border:1px solid ${_claudeMainsLibres?"#DC2626":"#E5E7EB"};background:${_claudeMainsLibres?"#FEF2F2":"#fff"};border-radius:12px;padding:3px 9px;cursor:pointer">${_claudeMainsLibres?"⏹ Arrêter":"🎙 Mains libres"}</button></div>`;
  const b=document.getElementById("claudeBody");if(b)b.scrollTop=b.scrollHeight;
}
window.claudeToggle=function(v){_claudeOpen=v===undefined?!_claudeOpen:v;claudeRender();if(_claudeOpen)setTimeout(()=>{const q=document.getElementById("claudeQ");if(q)q.focus()},50)};
window.claudeCopier=function(i){const m=_claudeView[i];if(!m)return;(navigator.clipboard?navigator.clipboard.writeText(m.text):Promise.reject()).then(()=>showToast("📋 Réponse copiée")).catch(()=>{})};
function claudeErreurTexte(e){
  const c=String((e&&e.code)||"");
  if(c.includes("not-found")||(c.includes("internal")&&/^internal$/i.test(String(e.message||"").trim())))return "L'assistant ne répond pas côté serveur : la fonction n'est peut-être pas encore déployée (voir GUIDE_CLAUDE.md).";
  if(c.includes("unauthenticated"))return "Session expirée : reconnecte-toi au dashboard.";
  if(c.includes("permission-denied"))return "Ce compte n'est pas autorisé (paramètre ALLOWED_EMAILS de la fonction).";
  if(c.includes("resource-exhausted"))return e.message||"Limite journalière atteinte.";
  if(c.includes("unavailable")||c.includes("deadline"))return "Claude ne répond pas pour le moment (réseau ou serveur). Réessaie dans un instant.";
  return (e&&e.message)||"Erreur inconnue.";
}
// Lancement : interface + revue automatique (une fois les données chargées)
(function(){
  const go=()=>{try{claudeInjectUI()}catch(e){console.log("claude UI:",e)}};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",go);else go();
  setTimeout(claudeRevueAuto,9000);
  setInterval(claudeRevueAuto,15*60*1000);
})();

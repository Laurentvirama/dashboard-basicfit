// ═══════════════════════════════════════════════════════════════════════
// OUTILS DE PILOTAGE (déc. 2026)
// • Tickets Xurrent : import de l'export (Excel/CSV), relance par club, export Excel
// • Agendas & imports : Outlook (.ics), planning Workday (Excel), export Smartsheet,
//   avec détection et notification des changements
// • Modèles & dossiers : feedbacks Workday, demande d'avertissement au RH, fiches
//   (tenues, consignes, réunion…), modèles perso, dossier par agent
// • Pilotage : suggestions automatiques, tournée, rappels pour fédérer l'équipe
// • Recrutement : import de CV (PDF, Word, texte) pour le tri
// Toutes les données restent dans DATA (synchronisées Firebase comme le reste).
// ═══════════════════════════════════════════════════════════════════════

// ─── Utilitaires ─────────────────────────────────────────────────────────
function otEsc(s){return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function otNorm(s){return String(s==null?"":s).normalize("NFD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/\s+/g," ").trim()}
function otIso(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
function otToday(){return otIso(new Date())}
function otAddDays(iso,n){const d=new Date(iso+"T12:00:00");d.setDate(d.getDate()+n);return otIso(d)}
function otDaysBetween(a,b){return Math.round((new Date(b+"T12:00:00")-new Date(a+"T12:00:00"))/864e5)}
function otHM(d){return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0")}
function otFr(iso){if(!iso)return "—";const p=String(iso).slice(0,10).split("-");return p.length===3?p[2]+"/"+p[1]+"/"+p[0]:iso}
function otJour(iso){return new Date(iso+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long"})}
function otKPnum(club){const c=(DATA.clubs||[]).find(x=>x.name===club);return c&&c.code?c.code.replace(/\D/g,""):""}
function otKP(club){const n=otKPnum(club);return n?"KP "+n+" – "+club:(club||"Sans club")}
function otCopy(txt){(navigator.clipboard?navigator.clipboard.writeText(txt):Promise.reject()).then(()=>showToast("📋 Copié")).catch(()=>{const t=document.createElement("textarea");t.value=txt;document.body.appendChild(t);t.select();try{document.execCommand("copy");showToast("📋 Copié")}catch(e){showToast("⚠ Copie impossible")}t.remove()})}
function otPickFile(accept,cb,multiple){const i=document.createElement("input");i.type="file";i.accept=accept;if(multiple)i.multiple=true;i.style.display="none";document.body.appendChild(i);i.onchange=()=>{const f=[...i.files];i.remove();if(f.length)cb(multiple?f:f[0])};i.click()}
function otLoadScript(src,test){return new Promise(res=>{if(test())return res(true);const s=document.createElement("script");s.src=src;s.onload=()=>res(test());s.onerror=()=>res(false);document.head.appendChild(s)})}
function otSave(msg){if(msg)logChange(msg);saveData();render()}

// Dates et heures venant d'Excel ou de texte
function otParseDate(v){
  if(v==null||v==="")return "";
  if(v instanceof Date&&!isNaN(v))return otIso(v);
  if(typeof v==="number"&&v>20000&&v<80000){const d=new Date(Math.round((v-25569)*864e5));return otIso(new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()))}
  const s=String(v).trim();
  let m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);if(m)return m[1]+"-"+m[2]+"-"+m[3];
  m=s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/);if(m){const y=m[3].length===2?"20"+m[3]:m[3];return y+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0")}
  const mois=["janv","fevr","mars","avr","mai","juin","juil","aout","sept","oct","nov","dec"];
  m=otNorm(s).match(/(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/);if(m){const i=mois.findIndex(x=>m[2].startsWith(x.slice(0,3)));if(i>=0)return m[3]+"-"+String(i+1).padStart(2,"0")+"-"+m[1].padStart(2,"0")}
  return "";
}
function otParseTime(v){
  if(v==null||v==="")return "";
  if(v instanceof Date&&!isNaN(v))return otHM(v);
  if(typeof v==="number"&&v>=0&&v<1){const m=Math.round(v*1440);return String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0")}
  const m=String(v).match(/(\d{1,2})\s*[h:.]\s*(\d{2})?/i);if(!m)return "";
  return m[1].padStart(2,"0")+":"+(m[2]||"00");
}
function otParseRange(v){
  const m=String(v||"").match(/(\d{1,2})\s*[h:.]?\s*(\d{2})?\s*(?:-|–|—|à|a|>)\s*(\d{1,2})\s*[h:.]?\s*(\d{2})?/i);
  if(!m)return null;
  const a=+m[1],b=+m[3];if(a>24||b>24)return null;
  return {debut:String(a).padStart(2,"0")+":"+(m[2]||"00"),fin:String(b).padStart(2,"0")+":"+(m[4]||"00")};
}
function otHours(d,f){if(!d||!f)return 0;const [a,b]=d.split(":").map(Number),[c,e]=f.split(":").map(Number);let h=(c*60+e-(a*60+b))/60;if(h<0)h+=24;return h}

// Lecture d'un fichier Excel / CSV -> {headers, rows (objets)}
async function otReadTable(file){
  const ok=await loadXLSX();if(!ok)throw new Error("Lecteur Excel indisponible (connexion ?)");
  const buf=await file.arrayBuffer();
  const wb=XLSX.read(buf,{type:"array",cellDates:true});
  let best=null;
  wb.SheetNames.forEach(n=>{const a=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:""});if(!best||a.length>best.length)best=a});
  if(!best||!best.length)throw new Error("Fichier vide");
  let h=0;for(let i=0;i<Math.min(15,best.length);i++){if(best[i].filter(c=>typeof c==="string"&&c.trim()).length>=2){h=i;break}}
  const headers=best[h].map((c,i)=>String(c instanceof Date?otIso(c):c).trim()||("Colonne "+(i+1)));
  const rows=best.slice(h+1).filter(r=>r.some(c=>c!==""&&c!=null)).map(r=>{const o={};headers.forEach((k,i)=>o[k]=r[i]==null?"":r[i]);return o});
  const avant=best.slice(0,h).map(r=>r.filter(c=>c!==""&&c!=null).join(" ")).join(" ");
  return {headers,rows,avant};
}
function otCol(headers,pats){for(const p of pats){const i=headers.findIndex(h=>p.test(otNorm(h)));if(i>=0)return headers[i]}return null}

// Retrouve un club du cluster dans un texte (code KP ou nom)
function otFindClub(text){
  const n=otNorm(text);if(!n)return "";
  const clubs=DATA.clubs||[];
  for(const c of clubs){const d=(c.code||"").replace(/\D/g,"");if(d&&new RegExp("(^|\\D)"+d+"(\\D|$)").test(n))return c.name}
  for(const c of clubs){if(n.includes(otNorm(c.name)))return c.name}
  const first=c=>otNorm(c.name).split(/[\s-]/)[0];
  const ordre=[...clubs].sort((a,b)=>{const ia=clubs.some(x=>x!==a&&otNorm(x.name).includes(first(a)))?1:0,ib=clubs.some(x=>x!==b&&otNorm(x.name).includes(first(b)))?1:0;return ia-ib});
  for(const c of ordre){if(new RegExp("\\b"+first(c)+"\\b").test(n))return c.name}
  return "";
}
// Retrouve un agent de l'équipe à partir d'un nom écrit autrement
function otMatchAgent(raw){
  const t=otNorm(raw).replace(/[^a-z ]/g," ").split(" ").filter(x=>x.length>1);if(!t.length)return null;
  let best=null,score=0;
  (DATA.team||[]).forEach(a=>{
    const u=otNorm(a.name).replace(/[^a-z ]/g," ").split(" ").filter(x=>x.length>1);
    const commun=t.filter(x=>u.includes(x)).length;
    const s=commun===t.length&&commun===u.length?3:commun>=2?2:commun===1&&(t.length===1||u.length===1)?1:0;
    if(s>score){score=s;best=a}
  });
  return best;
}

// Stockage
function otXS(){if(!DATA.xurrent)DATA.xurrent={defaut:3,delais:{},lastImport:"",lastAlert:""};if(!DATA.xurrent.delais)DATA.xurrent.delais={};return DATA.xurrent}
function otAG(){if(!DATA.agendas)DATA.agendas={outlook:{events:[],last:""},workday:{shifts:[],last:"",fichier:""},smartsheet:{cols:[],rows:[],key:"",last:"",fichier:""},changes:[],outlookToCal:true};return DATA.agendas}
function otDocs(){if(!DATA.docs)DATA.docs={modeles:[],generes:[]};return DATA.docs}

// ═══════════════════════════════════════════════════════════════════════
// 1. TICKETS XURRENT + RELANCES PAR CLUB
// ═══════════════════════════════════════════════════════════════════════
function otTkKey(n){return String(n||"").replace(/[#\s]/g,"").toLowerCase()}
function otTkStatus(s){
  const n=otNorm(s);
  if(/(clotur|ferm|closed|resolu|solved|complet|termin|done|annul|cancel|rejet)/.test(n))return "termine";
  if(/(attente|waiting|pending|suspend|hold)/.test(n))return "attente";
  if(/(planifi|scheduled)/.test(n))return "planifie";
  if(/(cours|progress|assign|affect|traitement|accept)/.test(n))return "encours";
  return "ouvert";
}
function otTkPrio(s){const n=otNorm(s);if(/(urgent|critique|critical|haute|high|eleve|^1|top)/.test(n))return "haute";if(/(basse|low|faible|^4|^5)/.test(n))return "basse";return "normale"}
function otLastRelance(t){const fs=(DATA.followups||[]).filter(f=>f.ticketId===t.id).map(f=>f.date).filter(Boolean).sort();return fs.length?fs[fs.length-1]:(t.dateCreated||"")}
function otDelai(club){const s=otXS();const v=s.delais[club];return Math.max(1,+(v!=null&&v!==""?v:(s.defaut||3)))}
function otARelancer(){
  const today=otToday();
  return (DATA.tickets||[]).filter(t=>t.status!=="termine").map(t=>{const last=otLastRelance(t);const j=last?otDaysBetween(last,today):null;return {t,last,j,due:j==null||j>=otDelai(t.club)}});
}
window.otXurrentImport=function(){
  otPickFile(".xlsx,.xls,.csv",async f=>{
    try{
      const {headers,rows}=await otReadTable(f);
      const c={
        num:otCol(headers,[/^(n|no|num|numero|id|ref)\b/,/(request|demande|ticket|requete).*(id|n|no|num)/,/^(request|demande|ticket|requete)$/,/(numero|reference|identifiant)/]),
        titre:otCol(headers,[/(subject|sujet|titre|objet|summary|resume|intitule)/]),
        statut:otCol(headers,[/(statut|status|etat)/]),
        site:otCol(headers,[/(club|site|location|lieu|emplacement|etablissement|batiment|magasin|store)/,/(organisation|organization|service|customer|client)/]),
        cree:otCol(headers,[/(cree|created|creation|submitted|registered|ouverture|date d.ouverture)/,/^date/]),
        prio:otCol(headers,[/(priorit|impact|urgence)/]),
        desc:otCol(headers,[/(description|detail|note|commentaire)/]),
        qui:otCol(headers,[/(assign|affect|equipe|team|fournisseur|supplier|intervenant|prestataire|groupe)/])
      };
      if(!c.num){showModal(`<div class="form-title">⚠ Colonne du numéro introuvable</div><p style="font-size:13px">Je n'ai pas trouvé la colonne du numéro de ticket dans « ${otEsc(f.name)} ». Colonnes lues :</p><div style="font-size:12px;background:#F9FAFB;padding:10px;border-radius:8px;margin:8px 0">${headers.map(otEsc).join(" · ")}</div><p style="font-size:12px;color:#6B7280">Envoie ce fichier à Claude pour qu'il adapte l'import.</p><div class="form-actions"><button class="form-submit" onclick="closeModal()">OK</button></div>`);return}
      const lignes=rows.map(r=>{
        const num=String(r[c.num]||"").trim();if(!num)return null;
        const titre=String(c.titre?r[c.titre]:"").trim();
        const texte=[c.site?r[c.site]:"",titre,c.desc?r[c.desc]:""].join(" ");
        return {site:String(c.site?r[c.site]:"").slice(0,80),num,key:otTkKey(num),titre:titre||("Ticket "+num),statut:otTkStatus(c.statut?r[c.statut]:""),statutBrut:String(c.statut?r[c.statut]:""),club:otFindClub(texte)||otFindClub(headers.filter(h=>h!==c.num).map(h=>r[h]instanceof Date?"":r[h]).join(" | ")),cree:otParseDate(c.cree?r[c.cree]:"")||otToday(),prio:otTkPrio(c.prio?r[c.prio]:""),desc:String(c.desc?r[c.desc]:"").slice(0,500),qui:String(c.qui?r[c.qui]:"").slice(0,120)};
      }).filter(Boolean);
      const exist=new Map((DATA.tickets||[]).map(t=>[otTkKey(t.number),t]));
      const nouveaux=lignes.filter(l=>!exist.has(l.key)&&l.statut!=="termine"),termNeufs=lignes.filter(l=>!exist.has(l.key)&&l.statut==="termine"),maj=lignes.filter(l=>exist.has(l.key)&&exist.get(l.key).status!==l.statut);
      const horsCluster=lignes.filter(l=>!l.club);
      const freq={};lignes.forEach(l=>{if(l.club)freq[l.club]=(freq[l.club]||0)+1});const majo=Object.keys(freq).length===1?Object.keys(freq)[0]:"";
      window._otTkPending=lignes;
      showModal(`<div class="form-title">📥 Import Xurrent — ${otEsc(f.name)}</div>
        <div style="font-size:13px;line-height:1.7">
          <div>✅ <strong>${lignes.length}</strong> tickets lus, dont <strong>${lignes.filter(l=>l.statut!=="termine").length}</strong> encore ouverts</div>
          <div>🆕 <strong>${nouveaux.length}</strong> nouveaux tickets ouverts · 🔄 <strong>${maj.length}</strong> changements de statut</div>
          ${termNeufs.length?`<div>🗃 <strong>${termNeufs.length}</strong> tickets déjà terminés, ignorés</div>`:""}
          <div>${horsCluster.length?`⚠ <strong>${horsCluster.length}</strong> sans club du cluster reconnu (ils seront importés « Sans club », tu pourras les affecter)<div style="font-size:11px;color:#6B7280">Valeurs lues : ${[...new Set(horsCluster.map(l=>l.site||l.titre.slice(0,40)))].slice(0,5).map(otEsc).join(" · ")}</div>`:"✓ Tous rattachés à un club"}</div>
        </div>
        <div style="font-size:11px;color:#6B7280;margin-top:10px">Colonnes utilisées : n° = ${otEsc(c.num)}${c.titre?" · titre = "+otEsc(c.titre):""}${c.statut?" · statut = "+otEsc(c.statut):""}${c.site?" · club = "+otEsc(c.site):""}${c.cree?" · date = "+otEsc(c.cree):""}</div>
        ${horsCluster.length?`<div class="form-group" style="margin-top:10px"><label class="form-label">Club de ce fichier (pour les tickets sans club reconnu)</label><select class="form-select" id="otTkClubFichier"><option value="">— les laisser « Sans club » —</option>${clubOpts(majo)}</select><div style="font-size:11px;color:#6B7280;margin-top:3px">Si tu as exporté les demandes d'un seul club, choisis-le : tous ses tickets y seront rattachés.</div></div>`:""}
        <label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:10px"><input type="checkbox" id="otTkSansTermines" checked> Ignorer les tickets déjà terminés (historique)</label>
        <label style="display:flex;gap:8px;align-items:center;font-size:12px;margin-top:6px"><input type="checkbox" id="otTkHors" checked> Importer aussi les tickets sans club reconnu</label>
        <div class="form-actions"><button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="otXurrentApply()">Importer</button></div>`);
      window._otTkFile=f.name;
    }catch(e){showToast("⚠ "+e.message)}
  });
};
window.otXurrentApply=function(){
  const lignes=window._otTkPending||[];const hors=document.getElementById("otTkHors")?.checked;const sansTerm=document.getElementById("otTkSansTermines")?.checked!==false;let ign=0;const clubF=document.getElementById("otTkClubFichier")?.value||"";if(clubF)lignes.forEach(l=>{if(!l.club)l.club=clubF});
  if(!DATA.tickets)DATA.tickets=[];
  let n=0,m=0;const changes=[],rouverts=[];
  lignes.forEach(l=>{
    if(!l.club&&!hors)return;
    const t=DATA.tickets.find(x=>otTkKey(x.number)===l.key);
    if(t){
      if(t.status==="termine"&&l.statut!=="termine"){if(t.xurrentStatut!==l.statutBrut)rouverts.push(t.number)}
      else if(t.status!==l.statut){changes.push((t.number)+" : "+t.status+" → "+l.statut);t.status=l.statut;m++}
      if(!t.club&&l.club)t.club=l.club;
      t.source=t.source||"xurrent";t.xurrentStatut=l.statutBrut;
    }else if(sansTerm&&l.statut==="termine"){ign++;
    }else{
      DATA.tickets.push({id:nextId(DATA.tickets),number:"#"+l.num.replace(/^#/,""),ref:l.titre,club:l.club,salle:"Non affecté",title:l.titre,description:l.desc,intervenant:l.qui,priority:l.prio,status:l.statut,dateCreated:l.cree,dateTarget:"",source:"xurrent",xurrentStatut:l.statutBrut});n++;
    }
  });
  otXS().lastImport=new Date().toISOString();
  logChange("Import Xurrent ("+(window._otTkFile||"fichier")+") : "+n+" nouveaux, "+m+" statuts mis à jour"+(ign?", "+ign+" terminés ignorés":""));
  if(changes.length)addNotification("🎫 Xurrent : "+changes.length+" statut(s) modifié(s)",changes.slice(0,5).join(" · "),"info");
  if(rouverts.length)addNotification("🎫 Clôturé ici, encore ouvert dans Xurrent",rouverts.join(", ")+" : pense à le clôturer aussi dans Xurrent","info");
  closeModal();saveData();render();showToast("✓ "+n+" nouveaux tickets, "+m+" mis à jour"+(ign?", "+ign+" terminés ignorés":""));
};
window.otSetDelai=function(club,v){const s=otXS();if(club==="__defaut")s.defaut=Math.max(1,+v||3);else s.delais[club]=v===""?"":Math.max(1,+v||1);saveData();render()};
window.otRelance=function(id){
  const t=(DATA.tickets||[]).find(x=>x.id===id);if(!t)return;
  if(!DATA.followups)DATA.followups=[];
  DATA.followups.forEach(f=>{if(f.ticketId===id&&!f.done)f.done=true});
  DATA.followups.push({id:Date.now(),ticketId:id,action:"Relance (suivi par club)",contact:t.intervenant||"",date:otToday(),nextRelance:otAddDays(otToday(),otDelai(t.club)),done:false});
  otSave("Relance ticket "+t.number+" — "+otKP(t.club));showToast("✓ Relance notée, prochaine dans "+otDelai(t.club)+" j");
};
window.otTkClubTous=function(club){if(!club)return;const l=(DATA.tickets||[]).filter(t=>!t.club);if(!l.length)return;if(!confirm("Rattacher les "+l.length+" tickets sans club à "+otKP(club)+" ?"))return;l.forEach(t=>t.club=club);otSave(l.length+" tickets Xurrent rattachés à "+otKP(club))};
window.otTkClub=function(id,club){const t=(DATA.tickets||[]).find(x=>x.id===id);if(!t)return;t.club=club;otSave("Ticket "+t.number+" affecté à "+club)};
window.otTkClore=function(id){const t=(DATA.tickets||[]).find(x=>x.id===id);if(!t)return;t.status="termine";(DATA.followups||[]).forEach(f=>{if(f.ticketId===id)f.done=true});otSave("Ticket "+t.number+" clôturé")};
function otMailRelance(t){
  const sujet=otKP(t.club)+" — Relance ticket "+t.number;
  const corps="Bonjour,\n\nJe me permets de revenir vers vous concernant la demande "+t.number+" ouverte le "+otFr(t.dateCreated)+" pour le club "+otKP(t.club)+" :\n« "+(t.title||"")+" »\n\nPourriez-vous m'indiquer où en est le traitement et la date d'intervention prévue ?\n\nMerci d'avance,\n\nLaurent Virama\nCluster Manager";
  return {sujet,corps};
}
window.otMail=function(id){
  const t=(DATA.tickets||[]).find(x=>x.id===id);if(!t)return;const {sujet,corps}=otMailRelance(t);
  window._otMail={sujet,corps};
  showModal(`<div class="form-title">✉ Mail de relance</div>
    <div class="form-group"><label class="form-label">Objet</label><input class="form-input" value="${otEsc(sujet)}" readonly></div>
    <div class="form-group"><label class="form-label">Message</label><textarea class="form-textarea" style="min-height:200px" readonly>${otEsc(corps)}</textarea></div>
    <div class="form-actions"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="btn-secondary" onclick="otCopy(_otMail.sujet+'\\n\\n'+_otMail.corps)">📋 Copier</button><a class="form-submit" style="text-decoration:none;text-align:center" href="mailto:?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(corps)}">Ouvrir dans la messagerie</a></div>`);
};
window.otTkExport=async function(){
  if(!await loadXLSX())return;
  const today=otToday();
  const rows=[["KP","Club","N° ticket","Titre","Statut","Statut Xurrent","Créé le","Dernière relance","Jours depuis","Délai club (j)","À relancer","Intervenant"]];
  otARelancer().sort((a,b)=>(a.t.club||"").localeCompare(b.t.club||"")).forEach(x=>rows.push([otKPnum(x.t.club),x.t.club||"Sans club",x.t.number,x.t.title,x.t.status,x.t.xurrentStatut||"",otFr(x.t.dateCreated),otFr(x.last),x.j==null?"":x.j,otDelai(x.t.club),x.due?"OUI":"non",x.t.intervenant||""]));
  const ws=XLSX.utils.aoa_to_sheet(rows);ws["!cols"]=[{wch:6},{wch:22},{wch:12},{wch:40},{wch:10},{wch:14},{wch:11},{wch:14},{wch:8},{wch:10},{wch:10},{wch:20}];
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,"Tickets ouverts");
  XLSX.writeFile(wb,"Tickets_ouverts_"+today+".xlsx");showToast("📊 Export Excel prêt");
};
function otTkTri(a,b){const m=otXS().tri||"relance";const da=a.t.dateCreated||"",db=b.t.dateCreated||"";
  if(m==="ancien")return da.localeCompare(db);if(m==="recent")return db.localeCompare(da);
  return (b.due-a.due)||((b.j||0)-(a.j||0))||da.localeCompare(db)}
window.otSetTri=function(v){otXS().tri=v;saveData();render()};
window.otVoirClos=function(v){otXS().voirClos=v;saveData();render()};
function otRenderXurrent(){
  const s=otXS();const ouverts=otARelancer();
  const due=ouverts.filter(x=>x.due);
  const clos=(DATA.tickets||[]).filter(t=>t.status==="termine").map(t=>({t,last:otLastRelance(t),j:null,due:false,clos:true}));
  const liste=s.voirClos?ouverts.concat(clos):ouverts;
  const clubs=[...(DATA.clubs||[]).map(c=>c.name),""];
  const cartes=clubs.map(club=>{
    const l=liste.filter(x=>(x.t.club||"")===club);if(!l.length&&!club)return "";
    const d=l.filter(x=>x.due);const nbOuv=l.filter(x=>!x.clos).length;
    return `<div class="panel" style="margin-bottom:12px;${d.length?"border-left:4px solid #FE7F00":""}">
      <div class="panel-header"><span class="panel-title">${otEsc(club?otKP(club):"Sans club reconnu")}${!club&&l.some(x=>!x.clos)?` <select class="form-select" style="font-size:12px;padding:4px;max-width:220px;display:inline-block;margin-left:8px" onchange="otTkClubTous(this.value);this.value=''"><option value="">Tout rattacher à…</option>${clubOpts()}</select>`:""}</span>
        <span style="display:flex;gap:8px;align-items:center;font-size:12px;color:#6B7280">${nbOuv} ouvert(s)${s.voirClos?" · "+(l.length-nbOuv)+" clôturé(s)":""} · ${d.length?`<strong style="color:#C2410C">${d.length} à relancer</strong>`:"à jour"}
        ${club?`· relance tous les <input type="number" min="1" max="30" value="${s.delais[club]!=null&&s.delais[club]!==""?s.delais[club]:""}" placeholder="${s.defaut||3}" style="width:46px;padding:3px;border:1px solid #E5E7EB;border-radius:6px" data-c="${otEsc(club)}" onchange="otSetDelai(this.dataset.c,this.value)"> j`:""}</span></div>
      ${l.length?`<div style="overflow-x:auto"><table class="data-table"><thead><tr><th>N°</th><th>Titre</th><th>Statut</th><th>Créé</th><th>Dernière relance</th><th></th></tr></thead><tbody>
      ${l.sort(otTkTri).map(x=>`<tr style="${x.due?"background:#FFF7ED":x.clos?"opacity:.6":""}"><td><strong>${otEsc(x.t.number)}</strong>${x.t.source==="xurrent"?' <span class="badge" style="background:#EEF2FF;color:#4338CA">Xurrent</span>':""}</td><td>${otEsc(x.t.title)}</td><td>${otEsc(x.t.xurrentStatut||x.t.status)}</td><td>${otFr(x.t.dateCreated)}</td><td>${otFr(x.last)}${x.j!=null?` <span style="color:${x.due?"#C2410C":"#6B7280"}">(${x.j} j)</span>`:""}</td>
        <td style="white-space:nowrap">${x.clos?'<span style="font-size:11px;color:#16A34A">✓ Clôturé</span>':`${!club?`<select class="form-select" style="font-size:11px;padding:3px;max-width:120px;display:inline-block" onchange="otTkClub(${x.t.id},this.value)"><option value="">Affecter…</option>${clubOpts()}</select> `:""}<button class="btn-secondary" style="font-size:11px" onclick="otRelance(${x.t.id})">✓ Relancé</button> <button class="btn-secondary" style="font-size:11px" onclick="otMail(${x.t.id})">✉</button> <button class="btn-secondary" style="font-size:11px" title="Clôturer" onclick="otTkClore(${x.t.id})">🏁</button>`}</td></tr>`).join("")}
      </tbody></table></div>`:'<div class="empty-state" style="padding:14px;color:#16A34A">✓ Aucun ticket ouvert</div>'}
    </div>`;
  }).join("");
  return `<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🎫 Tickets Xurrent & relances par club</span>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn-add" onclick="otXurrentImport()">📥 Importer l'export Xurrent</button><button class="btn-secondary" onclick="otTkExport()">📊 Exporter en Excel</button></span></div>
    <div style="padding:12px 20px;font-size:13px;color:#374151;line-height:1.6">
      ${due.length?`<strong style="color:#C2410C">${due.length} ticket(s) à relancer aujourd'hui.</strong>`:"✓ Aucun ticket à relancer aujourd'hui."}
      Dernier import : ${s.lastImport?fmtDate(s.lastImport):"jamais"}. Délai par défaut : <input type="number" min="1" max="30" value="${s.defaut||3}" style="width:46px;padding:3px;border:1px solid #E5E7EB;border-radius:6px" onchange="otSetDelai('__defaut',this.value)"> jours entre deux relances.
      · <label style="white-space:nowrap"><input type="checkbox" ${s.voirClos?"checked":""} onchange="otVoirClos(this.checked)"> Afficher aussi les tickets clôturés (${(DATA.tickets||[]).filter(t=>t.status==="termine").length})</label>
      · Trier : <select style="padding:3px;border:1px solid #E5E7EB;border-radius:6px" onchange="otSetTri(this.value)">${[["relance","À relancer d'abord"],["ancien","Plus anciens d'abord"],["recent","Plus récents d'abord"]].map(([v,t])=>`<option value="${v}" ${(s.tri||"relance")===v?"selected":""}>${t}</option>`).join("")}</select>
      <div style="font-size:11px;color:#6B7280;margin-top:4px">Dans Xurrent, exporte la liste de tes demandes (Excel ou CSV) puis importe-la ici : nouveaux tickets ajoutés, statuts mis à jour, club reconnu par son code KP ou son nom. Une alerte arrive chaque matin s'il y a des relances à faire.</div>
    </div></div>${cartes}`;
}

// ═══════════════════════════════════════════════════════════════════════
// 2. AGENDAS & IMPORTS (Outlook .ics, Workday, Smartsheet) + changements
// ═══════════════════════════════════════════════════════════════════════
function otIcsText(v){return String(v||"").replace(/\\n/gi,"\n").replace(/\\,/g,",").replace(/\\;/g,";").replace(/\\\\/g,"\\")}
function otIcsDate(v){const m=String(v||"").match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);if(!m)return null;if(!m[4])return new Date(+m[1],m[2]-1,+m[3]);if(m[7])return new Date(Date.UTC(+m[1],m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0)));return new Date(+m[1],m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0))}
function otParseICS(text){
  const lines=String(text).replace(/\r?\n[ \t]/g,"").split(/\r?\n/);
  const evs=[];let cur=null;
  for(const l of lines){
    if(l==="BEGIN:VEVENT"){cur={exdates:[]};continue}
    if(l==="END:VEVENT"){if(cur)evs.push(cur);cur=null;continue}
    if(!cur)continue;
    const i=l.indexOf(":");if(i<0)continue;
    const left=l.slice(0,i),val=l.slice(i+1);const parts=left.split(";");const name=parts[0].toUpperCase();
    const P={};parts.slice(1).forEach(p=>{const j=p.indexOf("=");if(j>0)P[p.slice(0,j).toUpperCase()]=p.slice(j+1)});
    if(name==="UID")cur.uid=val;
    else if(name==="SUMMARY")cur.title=otIcsText(val);
    else if(name==="LOCATION")cur.location=otIcsText(val);
    else if(name==="DTSTART"){cur.start=otIcsDate(val);cur.allDay=P.VALUE==="DATE"||/^\d{8}$/.test(val)}
    else if(name==="DTEND")cur.end=otIcsDate(val);
    else if(name==="RRULE")cur.rrule=val;
    else if(name==="EXDATE")val.split(",").forEach(v=>{const d=otIcsDate(v);if(d)cur.exdates.push(otIso(d))});
    else if(name==="STATUS")cur.status=val.toUpperCase();
    else if(name==="RECURRENCE-ID")cur.recurId=otIcsDate(val);
  }
  return evs;
}
function otExpandEvent(ev,from,to){
  const out=[];if(!ev.start||ev.status==="CANCELLED")return out;
  const dur=ev.end?ev.end-ev.start:(ev.allDay?864e5:36e5);
  const push=d=>{const iso=otIso(d);if(ev.exdates.includes(iso))return;if(d>=from&&d<=to)out.push({key:(ev.uid||ev.title)+"|"+iso,title:ev.title||"(sans titre)",date:iso,time:ev.allDay?"":otHM(d),end:ev.allDay?"":otHM(new Date(d.getTime()+dur)),location:ev.location||"",allDay:!!ev.allDay})};
  if(!ev.rrule||ev.recurId){push(ev.start);return out}
  const R={};ev.rrule.split(";").forEach(p=>{const [k,v]=p.split("=");R[k]=v});
  const interval=Math.max(1,+(R.INTERVAL||1)),count=R.COUNT?+R.COUNT:null;
  const until=R.UNTIL?otIcsDate(R.UNTIL):null;const limit=until&&until<to?until:to;
  const s=new Date(ev.start);let n=0;
  if(R.FREQ==="DAILY"){for(let d=new Date(s);d<=limit&&(count==null||n<count);d.setDate(d.getDate()+interval)){n++;push(new Date(d))}}
  else if(R.FREQ==="WEEKLY"){
    const codes=["SU","MO","TU","WE","TH","FR","SA"];
    const days=(R.BYDAY?R.BYDAY.split(",").map(x=>codes.indexOf(x.slice(-2))).filter(x=>x>=0):[s.getDay()]).sort((a,b)=>((a+6)%7)-((b+6)%7));
    const w0=new Date(s);w0.setDate(w0.getDate()-((w0.getDay()+6)%7));
    outer:for(let w=new Date(w0);w<=limit;w.setDate(w.getDate()+7*interval)){
      for(const dd of days){const d=new Date(w);d.setDate(w.getDate()+((dd+6)%7));d.setHours(s.getHours(),s.getMinutes(),0,0);if(d<s)continue;if(d>limit)break outer;if(count!=null&&n>=count)break outer;n++;push(d)}
    }
  }
  else if(R.FREQ==="MONTHLY"&&!R.BYDAY){for(let d=new Date(s);d<=limit&&(count==null||n<count);d.setMonth(d.getMonth()+interval)){n++;push(new Date(d))}}
  else if(R.FREQ==="YEARLY"){for(let d=new Date(s);d<=limit&&(count==null||n<count);d.setFullYear(d.getFullYear()+interval)){n++;push(new Date(d))}}
  else push(ev.start);
  return out;
}
function otDiff(oldArr,newArr,sig,label,fromIso){
  const o=new Map(oldArr.map(x=>[x.key,x])),n=new Map(newArr.map(x=>[x.key,x]));const ch=[];
  n.forEach((v,k)=>{if((v.date||"")<fromIso)return;const p=o.get(k);if(!p)ch.push({t:"ajout",txt:label(v)});else if(sig(p)!==sig(v))ch.push({t:"modif",txt:label(p)+" → "+label(v)})});
  o.forEach((v,k)=>{if((v.date||"")<fromIso)return;if(!n.has(k))ch.push({t:"suppr",txt:label(v)})});
  return ch;
}
function otRecordChanges(source,ch){
  if(!ch.length)return;
  const ag=otAG();ag.changes.unshift({date:new Date().toISOString(),source,items:ch.slice(0,60),total:ch.length,lu:false});
  if(ag.changes.length>30)ag.changes=ag.changes.slice(0,30);
  const icone={ajout:"➕",modif:"✏️",suppr:"➖"};
  addNotification("🔔 "+source+" : "+ch.length+" changement(s)",ch.slice(0,4).map(c=>icone[c.t]+" "+c.txt).join(" · "),ch.some(c=>c.t!=="ajout")?"reminder":"info");
}
window.otImportOutlook=function(){
  otPickFile(".ics,text/calendar",async f=>{
    try{
      const text=await f.text();const evs=otParseICS(text);
      if(!evs.length){showToast("⚠ Aucun événement trouvé dans ce fichier");return}
      const from=new Date();from.setDate(from.getDate()-7);from.setHours(0,0,0,0);
      const to=new Date();to.setDate(to.getDate()+60);to.setHours(23,59,59,0);
      const overrides=evs.filter(e=>e.recurId);
      let occ=[];evs.filter(e=>!e.recurId).forEach(e=>occ=occ.concat(otExpandEvent(e,from,to)));
      overrides.forEach(o=>{const k=(o.uid||o.title)+"|"+otIso(o.recurId);occ=occ.filter(x=>x.key!==k);if(o.status!=="CANCELLED")occ=occ.concat(otExpandEvent({...o,recurId:null,rrule:null},from,to).map(x=>({...x,key:k})))});
      occ.sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
      if(occ.length>800)occ=occ.slice(0,800);
      const ag=otAG();const old=ag.outlook.events||[];
      const ch=ag.outlook.last?otDiff(old,occ,x=>x.time+"|"+x.end+"|"+x.title+"|"+x.location,x=>otFr(x.date)+(x.time?" "+x.time:"")+" "+x.title,otToday()):[];
      ag.outlook={events:occ,last:new Date().toISOString(),fichier:f.name};
      if(ag.outlookToCal!==false)otOutlookVersCalendrier();
      otRecordChanges("Agenda Outlook",ch);
      const conf=otConflits();if(conf.length)addNotification("⚠ Conflits shift / agenda",conf.slice(0,4).map(c=>otFr(c.date)+" "+c.shift+" / "+c.rdv).join(" · "),"reminder");
      otSave("Import agenda Outlook : "+occ.length+" rendez-vous ("+ch.length+" changement(s))");
      showToast("✓ "+occ.length+" rendez-vous importés");
    }catch(e){showToast("⚠ "+e.message)}
  });
};
function otOutlookVersCalendrier(){
  const ag=otAG();if(!DATA.calEvents)DATA.calEvents=[];
  DATA.calEvents=DATA.calEvents.filter(e=>e.source!=="outlook");
  const t=otToday();let i=0;
  (ag.outlook.events||[]).filter(e=>e.date>=t).forEach(e=>DATA.calEvents.push({id:Date.now()+(i++),title:"📧 "+e.title,date:e.date,time:e.time||"",description:[e.end?"Jusqu'à "+e.end:"",e.location].filter(Boolean).join(" · "),type:"rdv",club:otFindClub(e.title+" "+e.location),alert:false,alertBefore:15,alertPrio:"normale",alertPopup:false,alertWA:false,alertSMS:false,notified:true,source:"outlook"}));
}
window.otToggleOutlookCal=function(v){const ag=otAG();ag.outlookToCal=v;if(v)otOutlookVersCalendrier();else DATA.calEvents=(DATA.calEvents||[]).filter(e=>e.source!=="outlook");otSave()};

window.otImportWorkday=function(){
  otPickFile(".xlsx,.xls,.csv",async f=>{
    try{
      const {headers,rows}=await otReadTable(f);
      const cAgent=otCol(headers,[/(collaborat|salarie|employe|worker|agent|personne|nom complet|full name)/,/^(nom|name)/]);
      const cDate=otCol(headers,[/^(date|jour|day)/,/(date du|date de travail|work date)/]);
      const cDeb=otCol(headers,[/(heure de debut|debut|start|prise de poste|^de$|from)/]);
      const cFin=otCol(headers,[/(heure de fin|^fin|end|^a$|to$)/]);
      const cPlage=otCol(headers,[/(horaire|shift|creneau|plage|poste|equipe)/]);
      const cClub=otCol(headers,[/(club|site|lieu|location|emplacement|etablissement|organisation)/]);
      if(!cAgent){showToast("⚠ Colonne du nom de l'agent introuvable");return}
      const shifts=[];const inconnus=new Set();
      const add=(raw,date,debut,fin,clubTxt)=>{
        if(!date||!debut)return;
        const a=otMatchAgent(raw);if(!a)inconnus.add(String(raw).trim());
        const nom=a?a.name.trim():String(raw).trim();
        shifts.push({key:otNorm(nom)+"|"+date+"|"+shifts.filter(s=>s.agent===nom&&s.date===date).length,agent:nom,agentId:a?a.id:null,club:(a&&a.club)||otFindClub(clubTxt)||"",date,debut,fin:fin||""});
      };
      if(cDate){
        rows.forEach(r=>{const date=otParseDate(r[cDate]);let d=otParseTime(cDeb?r[cDeb]:""),fi=otParseTime(cFin?r[cFin]:"");if((!d||!fi)&&cPlage){const p=otParseRange(r[cPlage]);if(p){d=p.debut;fi=p.fin}}add(r[cAgent],date,d,fi,cClub?r[cClub]:"")});
      }else{
        const dateCols=headers.filter(h=>otParseDate(h));
        if(dateCols.length<2){showToast("⚠ Colonnes de dates introuvables");return}
        rows.forEach(r=>dateCols.forEach(h=>{const p=otParseRange(r[h]);if(p)add(r[cAgent],otParseDate(h),p.debut,p.fin,cClub?r[cClub]:"")}));
      }
      if(!shifts.length){showToast("⚠ Aucun créneau lu dans ce fichier");return}
      const lo=otAddDays(otToday(),-7),hi=otAddDays(otToday(),60);
      const garde=shifts.filter(s=>s.date>=lo&&s.date<=hi);
      const ag=otAG();const old=ag.workday.shifts||[];
      const ch=ag.workday.last?otDiff(old,garde,x=>x.debut+"-"+x.fin,x=>x.agent+" "+otFr(x.date)+" "+x.debut+"–"+x.fin,otToday()):[];
      ag.workday={shifts:garde,last:new Date().toISOString(),fichier:f.name,inconnus:[...inconnus].slice(0,30)};
      otRecordChanges("Planning Workday",ch);
      otSave("Import planning Workday : "+garde.length+" créneaux ("+ch.length+" changement(s))");
      showToast("✓ "+garde.length+" créneaux importés"+(inconnus.size?" · "+inconnus.size+" nom(s) non reconnu(s)":""));
    }catch(e){showToast("⚠ "+e.message)}
  });
};
// Semaines ISO
function otIsoWeek(iso){const d=new Date(iso+"T12:00:00");const t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));const day=t.getUTCDay()||7;t.setUTCDate(t.getUTCDate()+4-day);const y0=new Date(Date.UTC(t.getUTCFullYear(),0,1));return Math.ceil(((t-y0)/864e5+1)/7)}
function otWeekStart(year,week){const j4=new Date(Date.UTC(year,0,4));const dow=j4.getUTCDay()||7;const mon=new Date(j4);mon.setUTCDate(j4.getUTCDate()-dow+1+(week-1)*7);return mon.toISOString().slice(0,10)}
function otWeekYear(week){const y=new Date().getFullYear();let best=y,bd=1e9;[y-1,y,y+1].forEach(yy=>{const dd=Math.abs(otDaysBetween(otToday(),otWeekStart(yy,week)));if(dd<bd){bd=dd;best=yy}});return best}
function otSemaineDe(t){const m=String(t||"").match(/(?:^|[^a-zà-ÿ])(?:s|sem|semaine|week|wk)\s*[-.°]?\s*(\d{1,2})(?!\d)/i);return m&&+m[1]>=1&&+m[1]<=53?+m[1]:null}
const OT_JOURS=["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];
function otJourIdx(t){const n=otNorm(t);return OT_JOURS.findIndex(j=>n.startsWith(j.slice(0,3)))}
function otMoi(){return (DATA.team||[]).find(a=>otNorm(a.name).includes("virama"))}
// Lit les créneaux d'une extraction : [{agentTxt, date, debut, fin, club}]
function otSsShifts(headers,rows,semaine){
  const cA=otCol(headers,[/(collaborat|salarie|employe|agent|personne|nom complet|full name)/,/^(nom|name|prenom)/]);
  const cD=otCol(headers,[/^(date|jour de travail|work date)/,/^date/]);
  const cJ=otCol(headers,[/^(jour|day)$/,/^jour/]);
  const cDeb=otCol(headers,[/(heure de debut|^debut|start|^de$|prise de poste)/]),cFin=otCol(headers,[/(heure de fin|^fin|end|^a$)/]);
  const cP=otCol(headers,[/(horaire|shift|creneau|plage|poste)/]);
  const joursCols=headers.filter(h=>otJourIdx(h)>=0||otParseDate(h));
  const debutSem=semaine?otWeekStart(otWeekYear(semaine),semaine):"";
  const out=[];
  const txt=r=>headers.map(h=>r[h] instanceof Date?"":r[h]).join(" | ");
  rows.forEach(r=>{
    const agentTxt=cA?String(r[cA]||""):txt(r);const club=otFindClub(txt(r));const vide=cA?(!String(r[cA]||"").trim()||/(a pourvoir|vacant|libre|open|non attribu|a definir|\?)/.test(otNorm(r[cA]))):false;
    if(joursCols.length>=3&&!cD&&!cJ){
      joursCols.forEach(h=>{const p=otParseRange(r[h]);if(!p)return;const d=otParseDate(h)||(debutSem&&otJourIdx(h)>=0?otAddDays(debutSem,otJourIdx(h)):"");if(d)out.push({agentTxt,date:d,...p,club,vide})});
      return;
    }
    let date=cD?otParseDate(r[cD]):"";
    if(!date&&cJ&&debutSem&&otJourIdx(r[cJ])>=0)date=otAddDays(debutSem,otJourIdx(r[cJ]));
    if(!date)return;
    let deb=otParseTime(cDeb?r[cDeb]:""),fin=otParseTime(cFin?r[cFin]:"");
    if(!deb||!fin){const p=otParseRange(cP?r[cP]:"")||headers.map(h=>otParseRange(r[h])).find(Boolean);if(p){deb=p.debut;fin=p.fin}}
    if(deb&&fin)out.push({agentTxt,date,debut:deb,fin,club,vide});
  });
  return out;
}
// Reporte mes shifts Smartsheet dans « Heures de travail » (sans rien effacer)
function otShiftsVersHeures(shifts){
  const moi=otMoi();if(!moi)return {ajoutes:0,off:[]};
  const mien=s=>{const a=otMatchAgent(s.agentTxt);return a?a.id===moi.id:otNorm(s.agentTxt).includes("virama")};
  if(!DATA.heures)DATA.heures=[];let ajoutes=0;const off=[];
  shifts.filter(mien).forEach(s=>{
    let e=DATA.heures.find(h=>h.date===s.date);if(!e){e={date:s.date,slots:[],pause:0,note:""};DATA.heures.push(e)}
    e.slots=(e.slots||[]).filter(x=>x.debut||x.fin);
    if(e.slots.some(x=>x.debut===s.debut&&x.fin===s.fin))return;
    e.slots.push({debut:s.debut,fin:s.fin,club:s.club||"",source:"smartsheet"});ajoutes++;
    if(/^off$/i.test(String(e.note||"").trim()))off.push(otFr(s.date));
  });
  DATA.heures.sort((a,b)=>a.date.localeCompare(b.date));
  return {ajoutes,off};
}
// Format « planning de région » Smartsheet Basic-Fit (colonnes ID, Club, Monday, Mon_date… ; lignes ID_<KP>_E / _R / _OpenShift)
function otSsRoster(lu,nomFichier){
  const H=lu.headers;if(!H.includes("ID")||!H.includes("Monday")||!H.includes("Mon_date"))return null;
  const J=[["Monday","Mon_date"],["Tuesday","Tue_date"],["Wednesday","Wed_date"],["Thursday","Thu_date"],["Friday","Fri_date"],["Saturday","Sat_date"],["Sunday","Sun_date"]];
  const v=(r,k)=>{const x=r[k];return x==null?"":x instanceof Date?x:String(x).trim()};
  const lib=r=>String(v(r,"/"));
  const ligneSem=lu.rows.find(r=>/week number/i.test(lib(r)));
  let sem=otSemaineDe(ligneSem?v(ligneSem,"Club"):"")||otSemaineDe(nomFichier)||otSemaineDe(lu.avant);
  // Lundi : ligne « Start Date » (format mm/jj/aa) sinon calcul depuis le numéro de semaine
  let lundi="";const ls=lu.rows.find(r=>/start date/i.test(lib(r)));
  if(ls){const d=v(ls,"Club");if(d instanceof Date)lundi=otIso(d);else{const m=String(d).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);if(m){const y=+m[3]<100?2000+ +m[3]:+m[3];lundi=y+"-"+String(m[1]).padStart(2,"0")+"-"+String(m[2]).padStart(2,"0")}}}
  if(lundi&&new Date(lundi+"T12:00:00").getDay()!==1)lundi="";
  if(!lundi&&sem)lundi=otWeekStart(otWeekYear(sem),sem);
  if(!sem&&lundi)sem=otIsoWeek(lundi);
  if(!lundi)return null;
  const jours=J.map((_,i)=>otAddDays(lundi,i));
  const mesKP={};(DATA.clubs||[]).forEach(c=>{const d=(c.code||"").replace(/\D/g,"");if(d)mesKP[d]=c.name});
  const shifts=[],table=[],remplaces=[];
  const cols=["Club","Agent",...jours.map((d,i)=>OT_JOURS[i].slice(0,3)+". "+otFr(d).slice(0,5)),"Remarque"];
  const plage=(r,i)=>{const a=otParseTime(v(r,J[i][0])),b=otParseTime(v(r,J[i][1]));return a&&b?{debut:a,fin:b}:null};
  lu.rows.forEach(r=>{
    const m=String(v(r,"ID")).match(/^ID_(\d+)_(E|R|OpenShift)$/i);if(!m||!mesKP[m[1]])return;
    const club=mesKP[m[1]],type=m[2].toUpperCase();
    const cells={Club:otKP(club)};jours.forEach((d,i)=>{const p=plage(r,i);const t=String(v(r,J[i][0]));cells[cols[2+i]]=p?p.debut+"–"+p.fin:/exterieur/i.test(t)?"autre club":""});
    if(type==="E"){
      const nom=String(v(r,"Club"));if(!nom)return;const vac=/vac+ant/i.test(nom);
      const abs=/absent/i.test(String(v(r,"VACATURE")));
      cells.Agent=vac?"Poste vacant":nom;cells.Remarque=[abs?"Absent (Workday)":"",v(r,"Contract")?v(r,"Contract")+"h":""].filter(Boolean).join(" · ");
      jours.forEach((d,i)=>{const p=plage(r,i);if(p&&!vac)shifts.push({agentTxt:nom,date:d,...p,club,vide:false,_e:true})});
      if(jours.some((d,i)=>plage(r,i)))table.push(cells);
    }else if(type==="R"){
      if(/refus/i.test(String(v(r,"APPROVAL"))))return;
      const i=jours.findIndex((d,k)=>plage(r,k));if(i<0)return;const p=plage(r,i);
      const absent=String(v(r,"Absentee Full Name")),motif=String(v(r,"Absence reason"));
      const partenaire=String(v(r,"Partner Name")||(/true/i.test(String(v(r,"Shift claimed by Partner")))?"partenaire":""));
      const agent=String(v(r,"BOOKED BY EMPLOYEE"));const ok=/approuv/i.test(String(v(r,"APPROVAL")));
      const par=partenaire?partenaire+" (partenaire)":agent&&ok?agent:"";
      shifts.push({agentTxt:par,date:jours[i],...p,club,vide:!par,remplace:absent,motif});
      if(absent&&!/vac+ant/i.test(absent))remplaces.push({club,date:jours[i],absent,debut:p.debut,fin:p.fin});
      cells.Agent=par?par:"⚠ Sans agent";cells.Remarque="Remplace "+(absent||"?")+(motif?" ("+motif+")":"")+(agent&&!ok?" · demande "+agent+" en attente":"");table.push(cells);
    }else{
      jours.forEach((d,i)=>{const p=plage(r,i);if(p)shifts.push({agentTxt:"",date:d,...p,club,vide:true})});
      if(jours.some((d,i)=>plage(r,i))){cells.Agent="⚠ Reste à compléter";cells.Remarque="Créneau non couvert";table.push(cells)}
    }
  });
  // Les créneaux d'un agent absent et remplacé ne comptent plus pour lui dans le planning
  const reste=shifts.filter(s=>!(s._e&&remplaces.some(x=>x.club===s.club&&x.date===s.date&&otNorm(x.absent)===otNorm(s.agentTxt)&&x.debut<s.fin&&s.debut<x.fin)));
  const couvert=s=>reste.some(x=>x!==s&&!x.vide&&x.club===s.club&&x.date===s.date&&x.debut<=s.debut&&x.fin>=s.fin);
  const planning=reste.filter(s=>!(s.vide&&couvert(s)));
  return {sem,cols,table,shifts:planning,miens:reste.filter(s=>s._e)};
}
window.otImportSmartsheet=function(){
  otPickFile(".xlsx,.xls,.csv",async files=>{
    const bilan=[];
    for(const f of files){
      try{
        const lu=await otReadTable(f);const tous=lu.rows.length;
        const ro=otSsRoster(lu,f.name);
        let sem,rows,headers,shifts,cols,key,lignes,filtre,mesShifts;
        if(ro){
          sem=ro.sem;cols=ro.cols;key="Agent";filtre=true;shifts=ro.shifts;mesShifts=ro.miens;rows=ro.table;
          const vus={};lignes=ro.table.map(c=>{const k=c.Club+" · "+c.Agent+(c.Remarque&&/^Remplace/.test(c.Remarque)?" · "+c.Remarque:"");vus[k]=(vus[k]||0)+1;return {key:k+(vus[k]>1?" #"+vus[k]:""),date:"",cells:c}});
        }else{
          // Semaine du fichier : nom du fichier, titre au-dessus du tableau, colonne « Semaine », ou dates
          const cSem=otCol(lu.headers,[/^(semaine|sem|week|s)$/,/semaine/]);
          sem=otSemaineDe(f.name)||otSemaineDe(lu.avant)||(cSem?otSemaineDe("S"+String(lu.rows.map(r=>r[cSem]).find(v=>v!==""&&v!=null)||"").replace(/^s(em(aine)?)?\s*/i,"")):null);
          const tag=lu.rows.map(r=>({r,club:otFindClub(lu.headers.map(h=>r[h] instanceof Date?"":r[h]).join(" | "))}));
          const miens=tag.filter(x=>x.club);filtre=miens.length>0;
          rows=filtre?miens.map(x=>({"Club":otKP(x.club),...x.r})):lu.rows;
          headers=filtre?["Club",...lu.headers.filter(h=>h!=="Club")]:lu.headers;
          shifts=otSsShifts(lu.headers,lu.rows,sem);
          if(!sem&&shifts.length){const c={};shifts.forEach(x=>{const w=otIsoWeek(x.date);c[w]=(c[w]||0)+1});sem=+Object.keys(c).sort((a,b)=>c[b]-c[a])[0]}
          cols=headers.slice(0,20);
          key=otCol(cols,[/^(id|n|no|numero|ref|reference)$/,/(row id|identifiant)/,/(agent|collaborat|nom)/])||cols[0];
          const vals=rows.map(r=>String(r[key]??"").trim());
          if(new Set(vals).size<vals.length*0.9)key=cols.find(c=>{const v=rows.map(r=>String(r[c]??"").trim());return v.every(x=>x)&&new Set(v).size===v.length})||key;
          const cell=v=>v instanceof Date?otFr(otIso(v)):String(v??"").slice(0,200);
          lignes=rows.slice(0,400).map((r,i)=>{const o={};cols.forEach(c=>o[c]=cell(r[c]));const k=String(r[key]??"").trim();return {key:(k||"ligne "+(i+1))+(vals.filter(v=>v===k).length>1?" #"+(i+1):""),date:"",cells:o}});
          mesShifts=shifts;
        }
        const label=sem?"S"+String(sem).padStart(2,"0"):"Sans semaine";
        const ag=otAG();const ss=ag.smartsheet;if(!ss.semaines)ss.semaines={};
        const prev=ss.semaines[label];const old=prev?prev.rows:[];
        const ch=prev?otDiff(old,lignes,x=>JSON.stringify(x.cells),x=>x.key+" ("+cols.filter(c=>c!==key).map(c=>x.cells[c]).filter(Boolean).slice(0,3).join(" · ")+")",""):[];
        ch.forEach(c=>{if(c.t==="modif"){const k=c.txt.split(" (")[0];const a=old.find(x=>x.key===k),b=lignes.find(x=>x.key===k);if(a&&b){const diffs=cols.filter(col=>a.cells[col]!==b.cells[col]);c.txt=k+" : "+diffs.map(col=>col+" « "+(a.cells[col]||"vide")+" » → « "+(b.cells[col]||"vide")+" »").slice(0,3).join(", ")}}});
        ss.semaines[label]={cols,rows:lignes,key,last:new Date().toISOString(),fichier:f.name,total:rows.length,ignorees:tous-rows.length,filtre};
        // On garde les 8 semaines les plus récentes et on reste sous ~350 Ko
        const ordre=Object.keys(ss.semaines).sort((a,b)=>(ss.semaines[b].last||"").localeCompare(ss.semaines[a].last||""));
        ordre.slice(8).forEach(k=>delete ss.semaines[k]);
        while(JSON.stringify(ss.semaines).length>350000&&Object.keys(ss.semaines).length>1){const vieux=Object.keys(ss.semaines).sort((a,b)=>(ss.semaines[a].last||"").localeCompare(ss.semaines[b].last||""))[0];delete ss.semaines[vieux]}
        ss.courante=label;["cols","rows","key","fichier","total","ignorees","filtre"].forEach(k=>delete ss[k]);ss.last=new Date().toISOString();
        const h={ajoutes:(mesShifts||[]).filter(x=>otNorm(x.agentTxt).includes("virama")).length,off:[]};
        otPlanningSS(label,shifts);
        const vides=shifts.filter(x=>x.vide&&x.club&&x.date>=otToday());
        if(vides.length)addNotification("⚠ "+label+" : "+vides.length+" créneau(x) sans agent",vides.slice(0,5).map(x=>otKP(x.club)+" "+otFr(x.date)+" "+x.debut+"–"+x.fin).join(" · "),"urgent");
        otRecordChanges("Smartsheet "+label,ch);
        logChange("Import Smartsheet "+label+" ("+f.name+") : "+lignes.length+" lignes"+(h.ajoutes?", "+h.ajoutes+" shift(s) reportés dans mes heures":""));
        bilan.push(label+" : "+lignes.length+" lignes de tes clubs"+(filtre?"":" (aucun club reconnu, sans filtre)")+(h.ajoutes?", dont "+h.ajoutes+" shift(s) pour toi":"")+(h.off.length?" ⚠ jour noté OFF : "+h.off.join(", "):"")+(vides.length?" · ⚠ "+vides.length+" créneau(x) sans agent":""));
      }catch(e){bilan.push(f.name+" : ⚠ "+e.message)}
    }
    const conf=otConflits();
    if(conf.length){bilan.push("⚠ "+conf.length+" conflit(s) entre tes shifts et ton agenda Outlook : "+conf.slice(0,3).map(c=>otFr(c.date)+" "+c.shift+" / "+c.rdv).join(" · "));addNotification("⚠ Conflits shift / agenda",conf.slice(0,4).map(c=>otFr(c.date)+" "+c.shift+" / "+c.rdv).join(" · "),"reminder")}
    saveData();render();
    showModal(`<div class="form-title">📋 Import Smartsheet</div><div style="font-size:13px;line-height:1.8">${bilan.map(b=>"<div>"+otEsc(b)+"</div>").join("")}</div><div style="font-size:11px;color:#6B7280;margin-top:8px">Le planning Smartsheet reste à part, dans l'onglet Smartsheet : rien n'est ajouté à tes heures de travail ni à ton calendrier.</div><div class="form-actions"><button class="form-submit" onclick="closeModal()">OK</button></div>`);
  },true);
};
// Planning du cluster issu de Smartsheet (par semaine), pour les alertes de couverture
function otPlanningSS(label,shifts){
  const ag=otAG();if(!ag.planningSS)ag.planningSS={};
  ag.planningSS[label]=shifts.filter(x=>x.club).map(x=>{const a=otMatchAgent(x.agentTxt);return {date:x.date,debut:x.debut,fin:x.fin,club:x.club,agent:x.vide?"":(a?a.name.trim():String(x.agentTxt).trim().slice(0,40)),vide:!!x.vide}});
  const ks=Object.keys(ag.planningSS).sort();ks.slice(0,Math.max(0,ks.length-8)).forEach(k=>delete ag.planningSS[k]);
}
function otMesShiftsSS(){return otTousShiftsSS().filter(x=>!x.vide&&otNorm(x.agent).includes("virama")).sort((a,b)=>(a.date+a.debut).localeCompare(b.date+b.debut))}
function otTousShiftsSS(){const ag=otAG();return Object.values(ag.planningSS||{}).flat()}
// Mes shifts (Heures de travail, source Smartsheet) affichés dans le Calendrier
function otShiftsVersCalendrier(){
  if(!DATA.calEvents)DATA.calEvents=[];
  DATA.calEvents=DATA.calEvents.filter(e=>e.source!=="shift");let i=0;
  (DATA.heures||[]).filter(h=>h.date>=otToday()).forEach(h=>(h.slots||[]).filter(s=>s.source==="smartsheet").forEach(s=>DATA.calEvents.push({id:Date.now()+500+(i++),title:"🧍 Shift "+(s.club?otKP(s.club):""),date:h.date,time:s.debut,description:"Jusqu'à "+s.fin+" (Smartsheet)",type:"rdv",club:s.club||"",alert:false,alertBefore:15,alertPrio:"normale",alertPopup:false,alertWA:false,alertSMS:false,notified:true,source:"shift"})));
}
// Conflits : un rendez-vous Outlook pendant un de mes shifts
function otMin(t){const [h,m]=String(t||"").split(":").map(Number);return h*60+(m||0)}
function otConflits(){
  const ev=(otAG().outlook.events||[]).filter(e=>!e.allDay&&e.time&&e.date>=otToday());const out=[];
  otMesShiftsSS().filter(s=>s.date>=otToday()).forEach(s=>{
    const a=otMin(s.debut),b=otMin(s.fin)<=a?otMin(s.fin)+1440:otMin(s.fin);
    ev.filter(e=>e.date===s.date).forEach(e=>{const c=otMin(e.time),d=e.end?otMin(e.end):c+60;if(c<b&&d>a)out.push({date:s.date,shift:s.debut+"–"+s.fin+(s.club?" "+s.club:""),rdv:e.time+" "+e.title})});
  });
  return out;
}
// Récap de la semaine (affiché dans Pilotage, envoyé en notification le lundi matin)
function otRecapSemaine(){
  const t=otToday();const lundi=otAddDays(t,-((new Date(t+"T12:00:00").getDay()+6)%7));const dim=otAddDays(lundi,6);
  const mesJours=(DATA.heures||[]).filter(h=>h.date>=lundi&&h.date<=dim&&(h.slots||[]).some(s=>s.debut));
  const heuresSem=mesJours.reduce((x,h)=>x+(h.slots||[]).reduce((y,s)=>y+otHours(s.debut,s.fin),0),0);
  const shifts=otMesShiftsSS().filter(s=>s.date>=lundi&&s.date<=dim);
  const rdv=(otAG().outlook.events||[]).filter(e=>e.date>=lundi&&e.date<=dim);
  const due=otARelancer().filter(x=>x.due);const par={};due.forEach(x=>{const k=x.t.club||"Sans club";par[k]=(par[k]||0)+1});
  const vides=otTousShiftsSS().filter(x=>x.vide&&x.date>=t&&x.date<=dim);
  const aImp=(otDocs().generes||[]).filter(d=>d.aImprimer);
  const rappels=(DATA.reminders||[]).filter(r=>!r.done&&r.datetime&&r.datetime.slice(0,10)>=lundi&&r.datetime.slice(0,10)<=dim);
  return {lundi,dim,heuresSem,mesJours,shifts,rdv,due,par,vides,aImp,rappels,conflits:otConflits().filter(c=>c.date<=dim)};
}
function otRecapTexte(r){
  return ["Semaine du "+otFr(r.lundi)+" : "+r.heuresSem.toFixed(1).replace(".0","")+" h de travail prévues sur "+r.mesJours.length+" jour(s)"+(r.shifts.length?" · "+r.shifts.length+" shift(s) Smartsheet":""),
    r.rdv.length?r.rdv.length+" rendez-vous Outlook":"",
    r.conflits.length?"⚠ "+r.conflits.length+" conflit(s) shift / agenda":"",
    r.due.length?r.due.length+" ticket(s) à relancer : "+Object.entries(r.par).map(([c,n])=>otKP(c)+" "+n).join(", "):"Aucun ticket à relancer",
    r.vides.length?"⚠ "+r.vides.length+" créneau(x) sans agent":"",
    r.aImp.length?r.aImp.length+" courrier(s) à imprimer":"",
    r.rappels.length?r.rappels.length+" rappel(s) cette semaine":""].filter(Boolean).join(" · ");
}
window.otSsSemaine=function(v){otAG().smartsheet.courante=v;render()};
window.otChangesLus=function(){otAG().changes.forEach(c=>c.lu=true);otSave()};
window.otSsFiltre=function(v){window._otSsQ=v;render();setTimeout(()=>{const i=document.getElementById("otSsQ");if(i){i.focus();i.setSelectionRange(v.length,v.length)}},0)};
function otRenderAgendas(){
  const ag=otAG();const t=otToday();
  const nonLus=ag.changes.filter(c=>!c.lu);
  const icone={ajout:"➕",modif:"✏️",suppr:"➖"};
  const changes=ag.changes.length?`<div class="panel" style="margin-bottom:14px;${nonLus.length?"border-left:4px solid #FE7F00":""}"><div class="panel-header"><span class="panel-title">🔔 Changements détectés</span>${nonLus.length?`<button class="btn-secondary" onclick="otChangesLus()">Tout marquer comme vu</button>`:""}</div>
    <div style="padding:10px 20px;max-height:260px;overflow-y:auto">${ag.changes.slice(0,10).map(c=>`<div style="margin-bottom:10px;${c.lu?"opacity:.6":""}"><div style="font-size:12px;font-weight:600">${otEsc(c.source)} · ${fmtDate(c.date)} · ${c.total} changement(s)</div>${c.items.slice(0,8).map(i=>`<div style="font-size:12px;color:#374151">${icone[i.t]} ${otEsc(i.txt)}</div>`).join("")}${c.total>8?`<div style="font-size:11px;color:#6B7280">… et ${c.total-8} autre(s)</div>`:""}</div>`).join("")}</div></div>`:"";
  // Outlook : 14 prochains jours
  const ev=(ag.outlook.events||[]).filter(e=>e.date>=t&&e.date<=otAddDays(t,14));
  const parJour={};ev.forEach(e=>(parJour[e.date]=parJour[e.date]||[]).push(e));
  const outlook=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">📧 Agenda Outlook</span><button class="btn-add" onclick="otImportOutlook()">📥 Importer un fichier .ics</button></div>
    <div style="padding:10px 20px;font-size:12px;color:#6B7280">Dernier import : ${ag.outlook.last?fmtDate(ag.outlook.last)+" ("+otEsc(ag.outlook.fichier||"")+")":"jamais"} · <label><input type="checkbox" ${ag.outlookToCal!==false?"checked":""} onchange="otToggleOutlookCal(this.checked)"> Afficher aussi dans l'onglet Calendrier</label>
    <div style="margin-top:4px">Dans Outlook : Fichier → Enregistrer le calendrier (ou Calendrier → Partager → Publier, lien .ics), puis importe le fichier ici. Ré-importe quand tu veux : les rendez-vous ajoutés, déplacés ou supprimés te sont signalés.</div></div>
    ${Object.keys(parJour).length?`<div style="padding:0 20px 14px">${Object.keys(parJour).sort().map(d=>`<div style="margin-top:8px"><div style="font-size:12px;font-weight:700;text-transform:capitalize">${otJour(d)}</div>${parJour[d].map(e=>`<div style="font-size:13px;padding:3px 0 3px 10px;border-left:3px solid #FE7F00;margin-top:3px">${e.allDay?"Journée":otEsc(e.time)+(e.end?"–"+otEsc(e.end):"")} · <strong>${otEsc(e.title)}</strong>${e.location?` <span style="color:#6B7280">· ${otEsc(e.location)}</span>`:""}</div>`).join("")}</div>`).join("")}</div>`:'<div class="empty-state" style="padding:14px">Aucun rendez-vous sur les 14 prochains jours</div>'}</div>`;
  // Workday : 7 prochains jours par club
  const sh=(ag.workday.shifts||[]);const jours=[...Array(7)].map((_,i)=>otAddDays(t,i));const suivi=c=>jours.filter(j=>sh.some(s=>s.club===c&&s.date===j)).length>=3;
  const clubs=(DATA.clubs||[]).map(c=>c.name);
  const grille=sh.length?`<div style="overflow-x:auto;padding:0 12px 14px"><table class="data-table"><thead><tr><th>Club</th>${jours.map(j=>`<th style="text-transform:capitalize">${new Date(j+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short",day:"numeric"})}</th>`).join("")}</tr></thead><tbody>
    ${clubs.concat(sh.some(s=>!s.club)?[""]:[]).map(c=>`<tr><td><strong>${otEsc(c?otKP(c):"Club inconnu")}</strong></td>${jours.map(j=>{const l=sh.filter(s=>(s.club||"")===c&&s.date===j);return `<td style="font-size:11px;vertical-align:top;${!l.length&&suivi(c)?"background:#FEF2F2":""}">${l.map(s=>`<div>${otEsc(s.agent.split(" ")[0])} ${otEsc(s.debut)}–${otEsc(s.fin)}</div>`).join("")||(suivi(c)?'<span style="color:#DC2626">personne</span>':"")}</td>`}).join("")}</tr>`).join("")}
    </tbody></table></div>`:'<div class="empty-state" style="padding:14px">Aucun planning importé</div>';
  const workday=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">👥 Planning Workday des agents</span><button class="btn-add" onclick="otImportWorkday()">📥 Importer l'export Workday</button></div>
    <div style="padding:10px 20px;font-size:12px;color:#6B7280">Dernier import : ${ag.workday.last?fmtDate(ag.workday.last)+" ("+otEsc(ag.workday.fichier||"")+")":"jamais"}. Exporte le planning de ton équipe depuis Workday en Excel (une ligne par créneau, ou une colonne par jour) : chaque nouvel import compare avec le précédent et te notifie les créneaux ajoutés, modifiés ou supprimés.
    ${(ag.workday.inconnus||[]).length?`<div style="color:#C2410C;margin-top:4px">Noms non reconnus dans l'équipe : ${ag.workday.inconnus.map(otEsc).join(", ")}</div>`:""}</div>${grille}</div>`;
  const smartsheet=`<div class="panel"><div class="panel-header"><span class="panel-title">📋 Planning Smartsheet</span><button class="btn-secondary" onclick="activeTab='smartsheet';render()">Ouvrir l'onglet Smartsheet →</button></div><div style="padding:10px 20px;font-size:12px;color:#6B7280">Le planning Smartsheet a son propre onglet, à part de ton calendrier de travail.</div></div>`;
  return changes+outlook+workday+smartsheet;
}

function otRenderSSPlanning(){
  const q=otNorm(window._otSsQ||"");const ag=otAG();const SS=ag.smartsheet;const sems=Object.keys(SS.semaines||{}).sort();const ss=(SS.semaines||{})[SS.courante]||(SS.semaines||{})[sems[sems.length-1]]||SS;
  const lignes=(ss.rows||[]).filter(r=>!q||otNorm(Object.values(r.cells).join(" ")).includes(q));
  const mes=otMesShiftsSS().filter(x=>x.date>=otToday()).slice(0,10);const vides=otTousShiftsSS().filter(x=>x.vide&&x.date>=otToday()).sort((a,b)=>(a.date+a.debut).localeCompare(b.date+b.debut));
  const resume=`<div style="padding:4px 20px 10px;display:flex;gap:24px;flex-wrap:wrap;font-size:13px"><div><strong>🧍 Mes shifts à venir</strong>${mes.length?mes.map(x=>`<div>${otFr(x.date).slice(0,5)} ${otEsc(x.debut)}–${otEsc(x.fin)} · ${otEsc(otKP(x.club))}</div>`).join(""):'<div style="color:#6B7280">aucun</div>'}</div><div><strong style="color:#DC2626">⚠ Créneaux sans agent</strong>${vides.length?vides.slice(0,12).map(x=>`<div>${otFr(x.date).slice(0,5)} ${otEsc(x.debut)}–${otEsc(x.fin)} · ${otEsc(otKP(x.club))}</div>`).join(""):'<div style="color:#6B7280">aucun</div>'}</div></div>`;
  return `<div class="panel"><div class="panel-header"><span class="panel-title">📋 Planning Smartsheet par semaine</span><span style="display:flex;gap:8px;align-items:center">${sems.length?`<select class="form-select" style="font-size:12px;padding:4px" onchange="otSsSemaine(this.value)">${sems.map(k=>`<option ${k===(SS.courante||sems[sems.length-1])?"selected":""}>${k}</option>`).join("")}</select>`:""}<button class="btn-add" onclick="otImportSmartsheet()">📥 Importer une ou plusieurs semaines</button></span></div>
    <div style="padding:10px 20px;font-size:12px;color:#6B7280">Dernier import : ${ss.last?fmtDate(ss.last)+" ("+otEsc(ss.fichier||"")+", "+(ss.rows||[]).length+" lignes de tes clubs"+(ss.ignorees?", "+ss.ignorees+" d'autres clubs ignorées":"")+")":"jamais"}. Dans Smartsheet : Fichier → Exporter → Exporter vers Microsoft Excel. Tu peux importer plusieurs semaines d'un coup : chacune est rangée sous son numéro (S50, S51…), seules les lignes de tes clubs sont gardées. Ce planning reste à part : il n'est pas recopié dans tes heures de travail ni dans ton calendrier. En réimportant une semaine, les changements te sont notifiés.</div>${resume}
    ${(ss.rows||[]).length?`<div style="padding:0 20px 8px"><input id="otSsQ" class="form-input" placeholder="Rechercher dans l'extraction…" value="${otEsc(window._otSsQ||"")}" oninput="otSsFiltre(this.value)"></div><div style="overflow-x:auto;max-height:420px;overflow-y:auto;padding:0 12px 14px"><table class="data-table"><thead><tr>${ss.cols.map(c=>`<th>${otEsc(c)}</th>`).join("")}</tr></thead><tbody>${lignes.slice(0,200).map(r=>`<tr>${ss.cols.map(c=>`<td style="font-size:12px">${otEsc(r.cells[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`:""}</div>`;
}
// ═══════════════════════════════════════════════════════════════════════
// 3. MODÈLES & DOSSIERS AGENTS
// ═══════════════════════════════════════════════════════════════════════
const OT_FIN_A="Je suis persuadé que vous comprenez l'importance de cette question et que nous pouvons compter sur votre coopération à l'avenir.";
const OT_FIN_B="Merci de votre compréhension et de votre engagement envers notre équipe.";
const OT_MODELES=[
  {id:"wkd_tenue",cat:"feedback",titre:"Feedback WKD — Non-port de la tenue",texte:"Bonjour,\n\nLe {{date}} à {{heure}}, au club {{kp}}, j'ai constaté que vous ne portiez pas la tenue de travail Basic-Fit.\n\nLa tenue vous est fournie par l'entreprise et doit être portée pendant toutes vos heures de travail, comme cela vous a été précisé lors de votre recrutement. Elle permet aux adhérents et aux prospects d'identifier immédiatement l'équipe.\n\n{{precisions}}\n\n"+OT_FIN_A},
  {id:"wkd_pointage",cat:"feedback",titre:"Feedback WKD — Oubli de pointage",texte:"Bonjour,\n\nLe {{date}}, au club {{kp}}, j'ai constaté que votre pointage n'a pas été effectué ({{precisions}}).\n\nLe pointage est obligatoire à l'arrivée et au départ, avec votre code personnel sur l'ordinateur Workday du club. Il garantit une bonne gestion du temps de travail, la transparence et le calcul correct de votre rémunération.\n\n"+OT_FIN_A},
  {id:"wkd_telephone",cat:"feedback",titre:"Feedback WKD — Téléphone personnel pendant le shift",texte:"Bonjour,\n\nLe {{date}} à {{heure}}, au club {{kp}}, j'ai constaté une utilisation prolongée de votre téléphone personnel pendant votre shift.\n\nJe comprends que des circonstances personnelles puissent nécessiter un usage ponctuel, tant qu'il n'a pas d'impact sur votre travail. Un usage excessif nuit en revanche à la qualité du service rendu aux adhérents et à l'image du club.\n\n{{precisions}}\n\n"+OT_FIN_A},
  {id:"wkd_entretien",cat:"feedback",titre:"Feedback WKD — Entretien du club",texte:"Bonjour,\n\nLe {{date}}, au club {{kp}}, j'ai constaté un décalage entre les tâches d'entretien réalisées et ce qui est attendu : {{precisions}}.\n\nL'entretien de la salle et des équipements doit être réalisé selon le planning établi : il conditionne directement l'expérience de nos adhérents.\n\nProchaines étapes : nous allons définir ensemble un plan d'action et je ferai un suivi régulier de sa mise en œuvre.\n\n"+OT_FIN_A},
  {id:"wkd_local",cat:"feedback",titre:"Feedback WKD — Temps passé dans le local team",texte:"Bonjour,\n\nLe {{date}} à {{heure}}, au club {{kp}}, j'ai constaté que vous étiez resté(e) dans le local team pendant une durée prolongée en dehors de votre temps de pause.\n\nLa présence des agents d'accueil en salle est essentielle pour accueillir, renseigner et accompagner les adhérents. Il est important de garder un juste équilibre entre les temps de pause et la responsabilité professionnelle.\n\n{{precisions}}\n\n"+OT_FIN_B},
  {id:"wkd_exterieurs",cat:"feedback",titre:"Feedback WKD — Personnes extérieures dans le local team",texte:"Bonjour,\n\nLe {{date}} à {{heure}}, au club {{kp}}, j'ai constaté la présence d'une personne extérieure dans le local team.\n\nL'accès à ce local est réservé aux employés, aux coachs, aux ostéopathes et au personnel d'entretien, pour des raisons de sécurité et de confidentialité. Je comprends que l'intention pouvait être bonne, mais ces règles doivent être respectées.\n\n{{precisions}}\n\n"+OT_FIN_A},
  {id:"wkd_pmr",cat:"feedback",titre:"Feedback WKD — Sécurité de la porte PMR",texte:"Bonjour,\n\nLe {{date}} à {{heure}}, au club {{kp}}, j'ai constaté que la porte PMR était laissée ouverte.\n\nUne porte PMR ouverte permet à n'importe qui d'entrer sans contrôle d'accès, ce qui a des conséquences directes sur la sécurité des employés et des adhérents.\n\n{{precisions}}\n\n"+OT_FIN_A},
  {id:"wkd_identifiants",cat:"feedback",titre:"Feedback WKD — Partage des identifiants Workday",texte:"Bonjour,\n\nLe {{date}}, au club {{kp}}, j'ai constaté que vos identifiants Workday avaient été partagés ({{precisions}}).\n\nLe partage des identifiants et des mots de passe est strictement interdit : il expose à des pertes de données et à des accès non autorisés. Il s'agit d'une préoccupation sérieuse.\n\n"+OT_FIN_A},
  {id:"wkd_retard",cat:"feedback",titre:"Feedback WKD — Retard",texte:"Bonjour,\n\nLe {{date}}, au club {{kp}}, vous êtes arrivé(e) à {{heure}} alors que votre prise de poste était prévue à {{heure_prevue}}.\n\nLa ponctualité est une composante essentielle du travail en équipe : un retard a des conséquences directes sur l'ouverture du club, l'accueil des adhérents et l'organisation de vos collègues. En cas d'imprévu, merci de me prévenir avant l'heure de votre prise de poste.\n\n{{precisions}}\n\n"+OT_FIN_A},
  {id:"wkd_pause",cat:"feedback",titre:"Feedback WKD — Temps de pause",texte:"Bonjour,\n\nLe {{date}} à {{heure}}, au club {{kp}}, j'ai constaté que ton temps de pause n'a pas été respecté ({{precisions}}).\n\nPour rappel : une pause de 30 minutes payée est prévue pour un shift de 6 heures ou plus. En dessous de 6 heures, il n'y a pas de pause et tu restes à ton poste (une courte pause de 2 minutes pour aller aux toilettes est tolérée).\n\n"+OT_FIN_B},
  {id:"av_telephone",cat:"avertissement",kind:"lettre",titre:"Avertissement — Utilisation téléphone portable",texte:"Monsieur/Madame {{agent}}\n\nAdresse postale\n\nCode postal Ville\n\nWasquehal, le {{date_courrier}},\n\nLettre remise en mains propres contre signature\n\nObjet : Notification d’avertissement\n\nMadame / Monsieur,\n\nNous avons constaté des manquements à vos obligations contractuelles que nous ne pouvons tolérer.\n\nEn effet, en date du {{date}}, alors que vous étiez en poste de XXHXX à XXHXX votre Responsable, Virama Laurent CM  a constaté, lors de son passage en club que vous utilisiez votre téléphone portable personnel durant vos heures de travail.\n\nVotre attitude va ainsi à l’encontre de l’article 2.2 « Horaire de travail » du règlement intérieur de l’entreprise qui dispose que « La durée du travail est fixée conformément à la réglementation en vigueur et s’entend en travail effectif. Le personnel doit se trouver à son poste de travail à l’heure fixée pour le début du travail et à celle prévue pour la fin de celui-ci, et être à la disposition de l’employeur sans pouvoir vaquer à ses occupations personnelles. »\n\nEn plus de ne pas réaliser vos missions pour lesquelles vous êtes normalement rémunéré, ce comportement porte atteinte à l’image de la société auprès de nos adhérents\n\nPar conséquent, cela nous amène à vous notifier un avertissement qui sera porté à votre dossier.\n\nCertain que vous voudrez bien prendre en compte ces observations dans votre pratique professionnelle à venir, nous vous prions d'agréer, Madame / Monsieur, l'expression de notre considération.\n\n{{agent}}\nSalarié\n\nRemis le …/…/…\n\nSignature :"},
  {id:"av_entrainement",cat:"avertissement",kind:"lettre",titre:"Avertissement — Entraînement sur shift",texte:"Monsieur/ Madame {{agent}}\n\nXXXXXXXXXXXXXXXXXXX\n\nWasquehal, le {{date_courrier}}\n\nLettre remise en main propre contre signature\n\nObjet : Avertissement\n\nMonsieur / Madame\n\nEn date du {{date}} alors que vous étiez en poste de XXhXX à XXhXX, [monsieur/madame XXXXXX XXXXXXX + intitulé du poste ] à constaté que vous étiez entrain de vous entrainer sur votre temps de travail.\n\nEn agissant ainsi, vous entravez l’article 2.2 « Horaire de travail » du règlement intérieur qui indique que :\n\n«La durée du travail est fixée conformément à la réglementation en vigueur et s'entend en travail effectif. Le personnel doit se trouver à son poste de travail à l'heure fixée pour le début du travail et à celle prévue pour la fin de celui-ci, et être à la disposition de l’employeur sans pouvoir vaquer à ses occupations personnelles.»\n\nLorsque vous vous entraînez pendant votre temps de travail, vous n’est donc pas à votre poste de travail durant vos horaires. Non seulement vous n’effectuez donc pas vos missions pour lesquelles vous êtes rémunéré mais en plus, vous entachez l’image de l’entreprise puisque vous n’êtes pas disponibles pour les adhérents.\n\nNous vous rappelons que cela perturbe et désorganise le bon fonctionnement de notre établissement. Votre comportement nuit fortement a la qualité de service et à l’image que nous entendons promouvoir auprès de nos membres et de nos équipes, ce que nous pouvons admettre.\n\nDe fait, nous sommes contraints de vous adresser cet avertissement qui sera porté à votre dossier.\n\nCertain que vous voudrez bien tenir compte de ce rappel dans votre pratique professionnelle à venir.\n\nNous vous prions de croire, Monsieur/ Madame, en l’expression de notre considération.\n\nMadame / Monsieur {{agent}}\nSalarié\n\nRemis le … / … / …"},
  {id:"av_entretien",cat:"avertissement",kind:"lettre",titre:"Avertissement — Entretien du club",texte:"Monsieur/Madame {{agent}}\n\nAdresse postale\n\nCode postal Ville\n\nWasquehal, le {{date_courrier}},\n\nLettre remise en mains propres contre signature\n\nObjet : Notification d’avertissement\n\nMadame/Monsieur,\n\nNous avons constaté des manquements à vos obligations professionnelles que nous ne pouvons tolérer.\n\nNous vous rappelons que l’entretien de la salle et des équipements sportifs au sein de notre établissement doivent être réalisés selon le planning établi. Comme le prévoit votre contrat de travail, vous devez assurer la propreté, l’entretien du club et la maintenance des équipements et matériels.\n\nCependant, en date du {{date}}, alors que vous étiez en poste de XXHXX à XXHXX votre Responsable, Nom Prénom, Fonction a constaté, lors de son passage en club, un manquement de votre part à cet égard.\n\nEn effet, vous n’effectuez pas ou mal les tâches d’entretiens (rangements, nettoyage, réapprovisionnement station hygiène, sortir les poubelles etc.) ce qui rejailli sur la charge de travail de vos collègues et positionne le club en décalage avec les standards de Basic-Fit et les attentes de nos clients, ce que nous ne pouvons admettre.\n\nPar conséquent, cela nous amène à vous notifier un avertissement qui sera porté à votre dossier.\n\nCertain que vous voudrez bien prendre en compte ces observations dans votre pratique professionnelle à venir, nous vous prions d'agréer, Madame / Monsieur, l'expression de notre considération.\n\n{{agent}}\nSalarié\n\nRemis le …/…/…\n\nSignature :"},
  {id:"av_local",cat:"avertissement",kind:"lettre",titre:"Avertissement — Local Team",texte:"Monsieur/Madame {{agent}}\n\nAdresse postale\n\nCode postal Ville\n\nWasquehal, le {{date_courrier}},\n\nLettre remise en mains propres contre signature\n\nObjet : Notification d’avertissement\n\nMadame/Monsieur,\n\nNous avons constaté des manquements à vos obligations professionnelles que nous ne pouvons tolérer.\n\nEn effet, en date du {{date}}, alors que vous étiez en poste de XXHXX à XXHXX votre Responsable, Virama Laurent CM  a constaté, lors de son passage en club, que vous êtes resté dans le local team pendant une durée anormalement longue sans raison valable.\n\nEn agissant ainsi, vous ne respectez pas l'article 2.2 – Horaires de travail du règlement intérieur qui précise que : « Le personnel doit se trouver à son poste de travail à l'heure fixée pour le début du travail et à celle prévue pour la fin de celui-ci, et être à la disposition de l'employeur sans pouvoir vaquer à ses occupations personnelles. »\n\nEn demeurant indisponible de manière anormalement longue, vous n'exécutez pas les missions prévues à l'article 4 « Fonctions » de votre contrat de travail pour lesquelles vous êtes rémunéré(e), ce qui constitue un manquement à vos obligations contractuelles.\n\nDe plus, votre indisponibilité pendant votre temps de travail nuit à la qualité de service proposé à nos adhérents et dégrade l'image de la société auprès de nos adhérents. Nous ne pouvons admettre un tel comportement de la part d'un agent d'accueil, dont la fonction implique une présence active et une disponibilité constante.\n\nPar conséquent, cela nous amène à vous notifier un avertissement qui sera porté à votre dossier.\n\nCertain que vous voudrez bien prendre en compte ces observations dans votre pratique professionnelle à venir, nous vous prions d'agréer, Madame / Monsieur, l'expression de notre considération.\n\n{{agent}}\nSalarié\n\nRemis le …/…/…\n\nSignature :"},
  {id:"av_exterieur",cat:"avertissement",kind:"lettre",titre:"Avertissement — Sortie à l'extérieur du club",texte:"Monsieur/Madame {{agent}}\n\nAdresse postale\n\nCode postal Ville\n\nWasquehal, le {{date_courrier}},\n\nLettre remise en main propre contre signature\n\nObjet : Notification d’avertissement\n\nMadame / Monsieur,\n\nNous avons constaté des manquements à vos obligations contractuelles que nous ne pouvons tolérer.\n\nEn effet, en date du {{date}}, alors que vous étiez en poste de XXHXX à XXHXX votre Responsable, Virama Laurent CM a constaté, lors de son passage en club que vous vous trouviez à l’extérieur du club sans raison valable.\n\nCes faits constituent un manquement grave à vos obligations professionnelles et à vos missions d’accueil et de surveillance.\n\nEn agissant ainsi, vous ne respectez pas l’article 2.2 - Horaires de travail du règlement intérieur qui indique que « Le personnel doit se trouver à son poste de travail à l'heure fixée pour le début du travail et à celle prévue pour la fin de celui-ci, et être à la disposition de l’employeur sans pouvoir vaquer à ses occupations personnelles. ».\n\nVotre indisponibilité pendant votre temps de travail nuit clairement à la qualité de service proposé à notre clientèle et nous ne pouvons pas l’admettre.\n\nDe plus, lorsque vous restez indisponible de manière anormalement longue pendant votre temps de travail, vous n’effectuez donc pas vos missions prévues à l’article 4 « Fonctions » de votre contrat de travail, pour lesquelles vous êtes rémunéré.\n\nPar conséquent, cela nous amène à vous notifier un avertissement qui sera porté à votre dossier.\n\nCertain que vous voudrez bien prendre en compte ces observations dans votre pratique professionnelle à venir, nous vous prions d'agréer, Madame / Monsieur, l'expression de notre considération.\n\n{{agent}}\nSalarié\n\nRemis le …/…/…\n\nSignature :"},
  {id:"av_tenue",cat:"avertissement",kind:"lettre",titre:"Avertissement — Tenue",texte:"Monsieur/Madame {{agent}}\n\nWasquehal, le {{date_courrier}},\n\nLettre remise en mains propres contre signature\n\nObjet : Notification d’avertissement\n\nMadame/Monsieur,\n\nNous avons constaté des manquements à vos obligations professionnelles que nous ne pouvons tolérer.\n\nEn effet, le {{date}}, alors que vous étiez en poste de 00H00 à 00H00, votre Responsable, Virama Laurent CM il a été constaté que vous ne portiez pas votre tenue de travail. L’entreprise met pourtant à votre disposition des tenues professionnelles qui doivent être portées durant l’intégralité de votre temps de travail.\n\nEn agissant ainsi, vous ne respectez pas l’article 14 – Obligations diverses de votre contrat de travail qui stipule expressément que vous devez “porter dans le cadre de l’exercice de votre travail, la tenue exigée mise à votre disposition”.\n\nPar ailleurs, l’article 2.11 – Tenue du règlement intérieur de l’entreprise précise que “compte tenu de l’activité de la société BASIC-FIT, certains salariés étant au contact direct avec la clientèle, le port d’un uniforme, d’une tenue ou d’un insigne de fonction peut être requis”, et que “de manière générale une tenue correcte et appropriée aux exigences des fonctions exercées est demandée aux salariés”.\n\nDe plus, en ne portant pas votre tenue professionnelle, vous nuisez à l’image de l’entreprise et à la volonté d’identification des équipes par la clientèle.\n\nPar conséquent, cela nous amène à vous notifier cet avertissement, qui sera porté à votre dossier.\n\nCertain que vous voudrez bien prendre en compte ces observations dans votre pratique professionnelle à venir, nous vous prions d'agréer, Madame / Monsieur, l'expression de notre considération.\n\n{{agent}}\nSalarié\n\nRemis le {{date_courrier}}\n\nSignature :"},
  {id:"rh_avertissement",cat:"escalade",titre:"Demande d'avertissement écrit au RH",sujet:"{{kp}} — Demande d'avertissement écrit — {{agent}}",texte:"Bonjour,\n\nJe vous sollicite pour l'établissement d'un avertissement écrit à l'encontre de {{agent}}, au club {{kp}}.\n\nFaits constatés (dernier fait le {{date}}) :\n{{faits}}\n\nFeedbacks Workday déjà réalisés :\n{{historique}}\n\nMalgré ces échanges, le comportement n'a pas évolué. Je reste disponible pour tout complément d'information.\n\nCordialement,\n\n{{cm}}\nCluster Manager"},
  {id:"consignes",cat:"equipe",titre:"Rappel des consignes à l'équipe",sujet:"{{kp}} — Rappel des consignes",texte:"Bonjour à tous,\n\nJe reviens vers vous pour rappeler quelques consignes importantes au club {{kp}} :\n\n{{consignes}}\n\nCes points sont essentiels pour la qualité de l'accueil et le confort de nos adhérents. Je compte sur chacun d'entre vous.\n\nMerci pour votre engagement,\n\n{{cm}}"},
  {id:"reunion",cat:"equipe",titre:"Convocation à la réunion d'équipe",sujet:"{{kp}} — Réunion d'équipe du {{date}}",texte:"Bonjour à tous,\n\nJe vous convie à la réunion d'équipe du club {{kp}} le {{date}} à {{heure}}.\n\nOrdre du jour :\n{{ordre_du_jour}}\n\nVotre présence est importante : c'est le moment de faire le point ensemble et de partager vos idées.\n\nÀ bientôt,\n\n{{cm}}"},
  {id:"bravo",cat:"equipe",titre:"Message de félicitations",sujet:"{{kp}} — Merci !",texte:"Bonjour {{prenom}},\n\nJe tenais à te remercier pour {{motif}}. C'est exactement ce qui fait la différence pour nos adhérents et pour l'équipe.\n\nBravo et merci pour ton engagement,\n\n{{cm}}"},
  {id:"tenue",cat:"fiche",kind:"tenue",titre:"Fiche de remise de tenue (t-shirts, sweats)",texte:"Fiche de remise de tenue de travail\n\nAgent : {{agent}}\nClub : {{kp}}\nDate : {{date}}\n\nL'agent reconnaît avoir reçu la tenue de travail listée ci-dessous et s'engage à la porter pendant ses heures de travail et à la restituer à la fin de son contrat."}
];
const OT_CATS={avertissement:"📜 Avertissements (courriers officiels)",feedback:"💬 Feedbacks Workday",escalade:"📤 Escalade RH",equipe:"👥 Équipe",fiche:"🗂 Fiches",perso:"⭐ Mes modèles"};
const OT_LABELS={civilite:"Civilité",adresse:"Adresse postale de l'agent",cp_ville:"Code postal et ville",date_courrier:"Date du courrier",heure_debut:"En poste de (début)",heure_fin:"à (fin)",responsable:"Responsable qui a constaté",date_remise:"Date de remise en main propre",taches:"Tâches non ou mal faites",date:"Date des faits",heure:"Heure",heure_prevue:"Heure de prise de poste prévue",precisions:"Précisions factuelles (facultatif)",faits:"Faits constatés (dates, heures, ce qui a été vu)",consignes:"Consignes à rappeler",ordre_du_jour:"Ordre du jour",motif:"Pour quoi le remercier",prenom:"Prénom"};
const OT_AUTO=["agent","kp","club","cm","historique","prenom"];
const OT_DEFAUTS={civilite:"Madame",responsable:"Virama Laurent, Cluster Manager",date_courrier:"__today",date_remise:"__today",taches:"rangements, nettoyage, réapprovisionnement de la station d'hygiène, sortie des poubelles"};
function otModeles(){return OT_MODELES.concat((otDocs().modeles||[]).map(m=>({...m,cat:"perso"})))}
function otChamps(m){const s=new Set();((m.sujet||"")+(m.texte||"")).replace(/\{\{(\w+)\}\}/g,(_,k)=>{s.add(k);return ""});return [...s]}
function otHistorique(agentId){
  const l=(otDocs().generes||[]).filter(d=>d.agentId===agentId&&d.cat==="feedback").sort((a,b)=>(a.dateFaits||a.date).localeCompare(b.dateFaits||b.date));
  return l.length?l.map(d=>"- "+otFr(d.dateFaits||d.date)+" : "+d.titre.replace("Feedback WKD — ","")).join("\n"):"- (aucun feedback enregistré dans le dashboard)";
}
function otRemplir(m,v){
  const a=(DATA.team||[]).find(x=>String(x.id)===String(v.agentId));
  const club=v.club||(a&&a.club)||"";
  const val={...v,agent:a?a.name.trim():"",prenom:v.prenom||(a?a.name.trim().split(" ")[0]:""),club,kp:otKP(club),cm:"Laurent Virama",historique:a?otHistorique(a.id):""};
  Object.keys(val).forEach(k=>{if(/^date/.test(k)&&/^\d{4}-/.test(String(val[k]||"")))val[k]=otFr(val[k])});
  Object.keys(val).forEach(k=>{if(/^heure/.test(k)&&/^\d{2}:\d{2}$/.test(String(val[k]||"")))val[k]=val[k].replace(":","h")});
  const r=s=>String(s||"").replace(/\{\{(\w+)\}\}/g,(_,k)=>val[k]!=null&&val[k]!==""?val[k]:(k==="precisions"?"":"["+(OT_LABELS[k]||k)+"]")).replace(/\n{3,}/g,"\n\n");
  return {sujet:r(m.sujet),texte:r(m.texte)};
}
window.otDocOuvrir=function(id,agentId){
  const m=otModeles().find(x=>String(x.id)===String(id));if(!m)return;
  const champs=otChamps(m).filter(k=>!OT_AUTO.includes(k)||k==="prenom");
  const besoinAgent=m.cat!=="equipe"||otChamps(m).includes("prenom")||m.kind==="tenue";
  const teamOpts=(DATA.team||[]).map(a=>`<option value="${a.id}" ${String(a.id)===String(agentId)?"selected":""}>${otEsc(a.name.trim())} — ${otEsc(a.club)}</option>`).join("");
  window._otDoc={m};
  showModal(`<div class="form-title">${otEsc(m.titre)}</div>
    ${besoinAgent?`<div class="form-group"><label class="form-label">Agent</label><select class="form-select" id="otD_agent" onchange="otDocMaj()"><option value="">— choisir —</option>${teamOpts}</select></div>`:`<div class="form-group"><label class="form-label">Club</label><select class="form-select" id="otD_club" onchange="otDocMaj()">${clubOpts()}</select></div>`}
    ${champs.map(k=>{const lab=OT_LABELS[k]||k.replace(/_/g," ");const long=/(faits|precisions|consignes|ordre|motif|taches)/.test(k);const type=/^date/.test(k)?"date":/heure/.test(k)?"time":"text";let dv=OT_DEFAUTS[k]||(k==="date"&&m.cat!=="avertissement"?"__today":"");if(dv==="__today")dv=otToday();
      if(k==="civilite")return `<div class="form-group"><label class="form-label">${lab}</label><select class="form-select" id="otD_civilite" onchange="otDocMaj()"><option>Madame</option><option>Monsieur</option></select></div>`;
      return `<div class="form-group"><label class="form-label">${otEsc(lab)}</label>${long?`<textarea class="form-textarea" id="otD_${k}" oninput="otDocMaj()" style="min-height:70px">${otEsc(dv)}</textarea>`:`<input class="form-input" type="${type}" id="otD_${k}" oninput="otDocMaj()" value="${otEsc(dv)}">`}</div>`}).join("")}
    <div id="otD_alertes"></div>
    <div class="form-group"><label class="form-label">Aperçu (modifiable)</label>${m.sujet?`<input class="form-input" id="otD_sujet" style="margin-bottom:6px">`:""}<textarea class="form-textarea" id="otD_texte" style="min-height:220px;font-size:12.5px"></textarea></div>
    <div class="form-actions" style="flex-wrap:wrap"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="btn-secondary" onclick="otDocCopier()">📋 Copier</button><button class="btn-secondary" onclick="otDocImprimer()">🖨 Imprimer</button>${besoinAgent?`<button class="form-submit" onclick="otDocEnregistrer()">💾 Enregistrer au dossier</button>`:""}</div>`);
  otDocMaj();
};
function otDocValeurs(){const v={};document.querySelectorAll("[id^=otD_]").forEach(el=>{const k=el.id.slice(4);if(!["texte","sujet","alertes"].includes(k))v[k==="agent"?"agentId":k]=el.value});return v}
window.otDocMaj=function(){
  const m=window._otDoc&&window._otDoc.m;if(!m)return;const v=otDocValeurs();
  const r=otRemplir(m,v);const tx=document.getElementById("otD_texte"),sj=document.getElementById("otD_sujet");
  if(tx)tx.value=r.texte;if(sj)sj.value=r.sujet;
  // Contrôles : faits datés, prescription de 2 mois, escalade
  const al=[];
  if(m.cat==="feedback"||m.cat==="escalade"||m.cat==="avertissement"){
    if(!v.agentId)al.push(["#6B7280","Choisis l'agent concerné."]);
    if(v.date){const j=otDaysBetween(v.date,otToday());if(j<0)al.push(["#DC2626","La date des faits est dans le futur."]);else if(j>60)al.push(["#DC2626","Faits datant de plus de 2 mois : ils ne peuvent plus servir de base à une sanction (art. L1332-4 du Code du travail). Ne les utilise que comme contexte."]);}
    else if(otChamps(m).includes("date"))al.push(["#6B7280","Indique la date des faits : un feedback doit être daté et factuel."]);
    if(m.cat==="escalade"&&!(v.faits||"").trim())al.push(["#6B7280","Décris les faits précis (dates, heures, constats), sans jugement."]);
    if(m.cat==="feedback"&&v.agentId){
      const prec=(otDocs().generes||[]).filter(d=>String(d.agentId)===String(v.agentId)&&d.modele===m.id&&otDaysBetween(d.dateFaits||d.date,otToday())<=365);
      if(prec.length)al.push(["#C2410C",`Déjà ${prec.length} feedback(s) sur ce sujet pour cet agent (dernier le ${otFr(prec[prec.length-1].dateFaits||prec[prec.length-1].date)}). Selon le process Basic-Fit, la répétition peut justifier un avertissement écrit. ${({wkd_telephone:"av_telephone",wkd_entretien:"av_entretien",wkd_local:"av_local",wkd_tenue:"av_tenue"})[m.id]?`<a href="#" onclick="event.preventDefault();otDocOuvrir('${({wkd_telephone:"av_telephone",wkd_entretien:"av_entretien",wkd_local:"av_local",wkd_tenue:"av_tenue"})[m.id]}','${String(v.agentId).replace(/\D/g,"")}')">Préparer le courrier d'avertissement</a> · `:""}<a href="#" onclick="event.preventDefault();otDocOuvrir('rh_avertissement','${String(v.agentId).replace(/\D/g,"")}')">Demande au RH</a>`]);
    }
  }
  const el=document.getElementById("otD_alertes");if(el)el.innerHTML=al.map(([c,t])=>`<div style="font-size:12px;color:${c};background:${c==="#DC2626"?"#FEF2F2":c==="#C2410C"?"#FFF7ED":"#F9FAFB"};border-radius:8px;padding:8px 10px;margin-bottom:8px">${t}</div>`).join("");
};
window.otDocCopier=function(){const s=document.getElementById("otD_sujet"),t=document.getElementById("otD_texte");otCopy((s&&s.value?s.value+"\n\n":"")+(t?t.value:""))};
function otImprimerHTML(titre,entete,texte,kind){
  const w=window.open("","_blank");if(!w){showToast("⚠ Autorise les fenêtres pour imprimer");return}
  if(kind==="lettre"){w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${otEsc(titre)}</title><style>body{font-family:Arial,sans-serif;font-size:11pt;margin:2.2cm;color:#111}pre{white-space:pre-wrap;font-family:inherit;line-height:1.45}</style></head><body><pre>${otEsc(texte)}</pre><script>window.onload=()=>window.print()<\/script></body></html>`);w.document.close();return}
  const tableau=kind==="tenue"?`<table><thead><tr><th>Article</th><th>Taille</th><th>Quantité</th><th>Pris le</th><th>Rendu le</th><th>Signature agent</th></tr></thead><tbody>${["T-shirt","T-shirt","Sweat","Sweat zippé","","",""].map(a=>`<tr><td>${a}</td><td></td><td></td><td></td><td></td><td></td></tr>`).join("")}</tbody></table><p style="margin-top:30px">Signature du Cluster Manager :</p>`:"";
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${otEsc(titre)}</title><style>body{font-family:Arial,sans-serif;font-size:12pt;margin:2cm;color:#111}h1{font-size:14pt;margin:0 0 4px}.e{color:#555;font-size:10pt;margin-bottom:24px;border-bottom:2px solid #FE7F00;padding-bottom:8px}pre{white-space:pre-wrap;font-family:inherit;line-height:1.5}table{border-collapse:collapse;width:100%;margin-top:18px}th,td{border:1px solid #999;padding:10px 6px;text-align:left;font-size:11pt}</style></head><body><h1>${otEsc(titre)}</h1><div class="e">${otEsc(entete)}</div><pre>${otEsc(texte)}</pre>${tableau}<script>window.onload=()=>window.print()<\/script></body></html>`);
  w.document.close();
}
window.otDocImprimer=function(){const m=window._otDoc.m;const v=otDocValeurs();const a=(DATA.team||[]).find(x=>String(x.id)===String(v.agentId));otImprimerHTML(m.titre,(a?a.name.trim()+" · ":"")+otKP(v.club||(a&&a.club)||""),document.getElementById("otD_texte").value,m.kind)};
window.otDocEnregistrer=function(){
  const m=window._otDoc.m;const v=otDocValeurs();
  const a=(DATA.team||[]).find(x=>String(x.id)===String(v.agentId));if(!a){showToast("⚠ Choisis l'agent");return}
  if((m.cat==="feedback"||m.cat==="avertissement")&&!v.date){showToast("⚠ Indique la date des faits");return}
  const d=otDocs();
  d.generes.push({id:Date.now(),agentId:a.id,agentName:a.name.trim(),club:a.club,modele:m.id,cat:m.cat,titre:m.titre,sujet:(document.getElementById("otD_sujet")||{}).value||"",texte:document.getElementById("otD_texte").value,dateFaits:v.date||"",date:new Date().toISOString(),kind:m.kind||""});
  if(d.generes.length>400)d.generes=d.generes.slice(-400);
  closeModal();otSave(m.titre+" enregistré au dossier de "+a.name.trim());showToast("💾 Enregistré dans le dossier de "+a.name.trim().split(" ")[0]);
};
window.otDossier=function(v){window._otDossierAgent=v;render()};
window.otDocVoir=function(id){const d=(otDocs().generes||[]).find(x=>x.id===id);if(!d)return;showModal(`<div class="form-title">${otEsc(d.titre)}</div><div style="font-size:12px;color:#6B7280;margin-bottom:8px">${otEsc(d.agentName)} · ${otEsc(otKP(d.club))} · faits du ${otFr(d.dateFaits)} · enregistré le ${fmtDate(d.date)}</div>${d.sujet?`<div style="font-size:13px;font-weight:600;margin-bottom:6px">${otEsc(d.sujet)}</div>`:""}<pre style="white-space:pre-wrap;font-family:inherit;font-size:13px;background:#F9FAFB;padding:12px;border-radius:8px;max-height:50vh;overflow-y:auto">${otEsc(d.texte)}</pre><div class="form-actions"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="btn-secondary" onclick="otCopy(${JSON.stringify((d.sujet?d.sujet+"\n\n":"")+d.texte).replace(/"/g,"&quot;")})">📋 Copier</button><button class="form-submit" onclick="otDocPrint(${d.id})">🖨 Imprimer</button></div>`)};
window.otDocPrint=function(id){const d=(otDocs().generes||[]).find(x=>x.id===id);if(!d)return;otImprimerHTML(d.titre,d.agentName+" · "+otKP(d.club),d.texte,d.kind);if(d.aImprimer){d.aImprimer=false;d.imprimeLe=new Date().toISOString();otSave("Imprimé : "+d.titre+" — "+d.agentName)}};
window.otDocSuppr=function(id){if(!confirm("Supprimer ce document du dossier ?"))return;const d=otDocs();const x=d.generes.find(g=>g.id===id);d.generes=d.generes.filter(g=>g.id!==id);otSave("Document supprimé du dossier : "+(x?x.titre+" — "+x.agentName:""))};
window.otDossierImprimer=function(agentId){
  const l=(otDocs().generes||[]).filter(d=>String(d.agentId)===String(agentId)).sort((a,b)=>a.date.localeCompare(b.date));if(!l.length)return;
  const a=(DATA.team||[]).find(x=>String(x.id)===String(agentId));
  otImprimerHTML("Dossier — "+(a?a.name.trim():l[0].agentName),otKP(a?a.club:l[0].club)+" · "+l.length+" document(s)",l.map(d=>"■ "+d.titre+" — faits du "+otFr(d.dateFaits)+" (enregistré le "+otFr(d.date)+")\n\n"+d.texte).join("\n\n────────────────────────\n\n"),"");
};
// Modèles personnels (texte collé, .txt ou .docx)
window.otModeleForm=function(id){
  const m=id?(otDocs().modeles||[]).find(x=>x.id===id):null;
  showModal(`<div class="form-title">${m?"Modifier":"Nouveau"} modèle</div>
    <div class="form-group"><label class="form-label">Titre</label><input class="form-input" id="otM_titre" value="${otEsc(m?m.titre:"")}"></div>
    <div class="form-group"><label class="form-label">Objet du mail (facultatif)</label><input class="form-input" id="otM_sujet" value="${otEsc(m?m.sujet||"":"")}" placeholder="{{kp}} — …"></div>
    <div class="form-group"><label class="form-label">Texte — champs automatiques : {{agent}} {{prenom}} {{kp}} {{club}} {{date}} {{cm}} ; tout autre {{champ}} devient une case à remplir</label><textarea class="form-textarea" id="otM_texte" style="min-height:220px">${otEsc(m?m.texte:"")}</textarea>
    <button class="btn-secondary" style="margin-top:6px;font-size:11px" onclick="otModeleFichier()">📄 Reprendre le texte d'un fichier Word ou .txt</button></div>
    <div class="form-actions"><button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="otModeleSave(${m?m.id:0})">Enregistrer</button></div>`);
};
window.otModeleFichier=function(){
  otPickFile(".docx,.txt",async f=>{
    try{let t="";
      if(/\.docx$/i.test(f.name)){const ok=await otLoadScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js",()=>!!window.mammoth);if(!ok)throw new Error("Lecteur Word indisponible");t=(await mammoth.extractRawText({arrayBuffer:await f.arrayBuffer()})).value}
      else t=await f.text();
      const el=document.getElementById("otM_texte");if(el)el.value=t.trim().slice(0,20000);
      const ti=document.getElementById("otM_titre");if(ti&&!ti.value)ti.value=f.name.replace(/\.[^.]+$/,"");
    }catch(e){showToast("⚠ "+e.message)}
  });
};
window.otModeleSave=function(id){
  const titre=document.getElementById("otM_titre").value.trim(),texte=document.getElementById("otM_texte").value.trim(),sujet=document.getElementById("otM_sujet").value.trim();
  if(!titre||!texte){showToast("⚠ Titre et texte requis");return}
  const d=otDocs();if(id){const m=d.modeles.find(x=>x.id===id);if(m)Object.assign(m,{titre,texte,sujet})}else d.modeles.push({id:Date.now(),titre,texte,sujet});
  closeModal();otSave("Modèle "+(id?"modifié":"ajouté")+" : "+titre);
};
window.otModeleSuppr=function(id){if(!confirm("Supprimer ce modèle ?"))return;const d=otDocs();d.modeles=d.modeles.filter(x=>x.id!==id);otSave("Modèle supprimé")};
function otRenderDocuments(){
  const ms=otModeles();
  const blocs=Object.keys(OT_CATS).map(cat=>{const l=ms.filter(m=>m.cat===cat);if(!l.length&&cat!=="perso")return "";
    return `<div style="margin-bottom:14px"><div style="font-size:12px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px">${OT_CATS[cat]}</div><div style="display:flex;flex-wrap:wrap;gap:6px">${l.map(m=>`<span style="display:inline-flex;gap:2px"><button class="btn-secondary" style="font-size:12px" onclick="otDocOuvrir('${m.id}')">${otEsc(m.titre.replace("Feedback WKD — ",""))}</button>${cat==="perso"?`<button class="btn-secondary" style="font-size:11px" title="Modifier" onclick="otModeleForm(${m.id})">✏️</button><button class="btn-secondary" style="font-size:11px" title="Supprimer" onclick="otModeleSuppr(${m.id})">✕</button>`:""}</span>`).join("")}${cat==="perso"?`<button class="btn-add" style="font-size:12px" onclick="otModeleForm()">+ Ajouter un modèle</button>`:""}</div></div>`}).join("");
  const sel=window._otDossierAgent||"";
  const gen=(otDocs().generes||[]);
  const aImp=gen.filter(d=>d.aImprimer);
  const parAgent={};gen.forEach(d=>parAgent[d.agentId]=(parAgent[d.agentId]||0)+1);
  const liste=sel?gen.filter(d=>String(d.agentId)===String(sel)).sort((a,b)=>b.date.localeCompare(a.date)):[];
  return `${aImp.length?`<div class="panel" style="margin-bottom:14px;border-left:4px solid #FE7F00"><div class="panel-header"><span class="panel-title">🖨 Prêts à imprimer (${aImp.length})</span></div><div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Document</th><th>Agent</th><th>Faits du</th><th>Préparé le</th><th></th></tr></thead><tbody>${aImp.map(d=>`<tr><td>${otEsc(d.titre)}</td><td>${otEsc(d.agentName)} <span style="color:#6B7280">· ${otEsc(otKP(d.club))}</span></td><td>${otFr(d.dateFaits)}</td><td>${fmtDate(d.date)}${d.source==="claude"?" 🤖":""}</td><td style="white-space:nowrap"><button class="btn-secondary" style="font-size:11px" onclick="otDocVoir(${d.id})">👁 Relire</button> <button class="btn-add" style="font-size:11px" onclick="otDocPrint(${d.id})">🖨 Imprimer</button></td></tr>`).join("")}</tbody></table></div></div>`:""}<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🗂 Modèles à remplir</span></div>
    <div style="padding:12px 20px">${blocs}
    <div style="font-size:11px;color:#6B7280;line-height:1.5">Les feedbacks reprennent la structure du process « Feedback WKD – TL+ » : constat daté, rappel de la règle et de sa raison, formule de clôture. À coller dans Workday → Performance → Fournir du feedback (sans rien saisir dans « Employés à notifier »). Les courriers d'avertissement sont tes modèles officiels, repris tels quels : seuls le nom de l'agent, la date des faits et la date du courrier sont remplis. Le reste se complète dans l'aperçu avant impression. Le modèle « Demande d'avertissement écrit » prépare au besoin ta demande au RH avec l'historique des feedbacks. Le dashboard te prévient si les faits ont plus de 2 mois. Relis toujours le texte avant de l'envoyer.</div></div></div>
    <div class="panel"><div class="panel-header"><span class="panel-title">📁 Dossiers des agents</span>
      <select class="form-select" style="max-width:280px" onchange="otDossier(this.value)"><option value="">— choisir un agent —</option>${(DATA.team||[]).map(a=>`<option value="${a.id}" ${String(a.id)===String(sel)?"selected":""}>${otEsc(a.name.trim())}${parAgent[a.id]?" ("+parAgent[a.id]+")":""}</option>`).join("")}</select></div>
      ${sel?(liste.length?`<div style="padding:8px 20px"><button class="btn-secondary" onclick="otDossierImprimer(${JSON.stringify(String(sel)).replace(/"/g,"&quot;")})">🖨 Imprimer tout le dossier</button></div><div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Document</th><th>Faits du</th><th>Enregistré le</th><th></th></tr></thead><tbody>${liste.map(d=>`<tr><td>${otEsc(d.titre)}</td><td>${otFr(d.dateFaits)}</td><td>${fmtDate(d.date)}</td><td style="white-space:nowrap"><button class="btn-secondary" style="font-size:11px" onclick="otDocVoir(${d.id})">👁</button> <button class="btn-secondary" style="font-size:11px" onclick="otDocPrint(${d.id})">🖨</button> <button class="btn-danger" style="font-size:11px" onclick="otDocSuppr(${d.id})">✕</button></td></tr>`).join("")}</tbody></table></div>`:'<div class="empty-state" style="padding:16px">Aucun document pour cet agent. Ouvre un modèle ci-dessus et enregistre-le au dossier.</div>'):'<div class="empty-state" style="padding:16px">Choisis un agent pour voir ses feedbacks, fiches de tenue et courriers.</div>'}
    </div>`;
}

// ═══════════════════════════════════════════════════════════════════════
// 4. PILOTAGE : suggestions, tournée, rappels pour fédérer l'équipe
// ═══════════════════════════════════════════════════════════════════════
function otDist(a,b){const R=6371,r=x=>x*Math.PI/180;const dl=r(b.lat-a.lat),dn=r(b.lng-a.lng);const h=Math.sin(dl/2)**2+Math.cos(r(a.lat))*Math.cos(r(b.lat))*Math.sin(dn/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
function otDerniereVisite(club){const v=(DATA.visits||[]).filter(x=>x.club===club&&x.date&&x.date.slice(0,10)<=otToday()).map(x=>x.date.slice(0,10)).concat((DATA.clubVisitLog||[]).filter(x=>x.club===club&&x.date).map(x=>x.date.slice(0,10))).sort();return v.length?v[v.length-1]:""}
function otContratH(role){const m=String(role||"").replace(",",".").match(/(\d+(?:\.\d+)?)/);return m?+m[1]:null}
function otSuggestions(){
  const t=otToday();const S=[];
  const due=otARelancer().filter(x=>x.due);
  if(due.length){const par={};due.forEach(x=>{const k=x.t.club||"Sans club";par[k]=(par[k]||0)+1});S.push({niv:2,txt:`${due.length} ticket(s) à relancer : ${Object.entries(par).map(([c,n])=>otKP(c)+" ("+n+")").join(", ")}`,action:`activeTab='xurrent';render()`,bouton:"Voir les relances"})}
  const echus=(DATA.reminders||[]).filter(r=>!r.done&&r.datetime&&r.datetime.slice(0,10)<t);
  if(echus.length)S.push({niv:2,txt:`${echus.length} rappel(s) échu(s) non cochés`,action:`activeTab='reminders';render()`,bouton:"Voir"});
  const sansVisite=(DATA.clubs||[]).map(c=>{const d=otDerniereVisite(c.name);return {c,j:d?otDaysBetween(d,t):null}}).filter(x=>x.j==null||x.j>14);
  if(sansVisite.length)S.push({niv:1,txt:`Visites non enregistrées depuis plus de 14 jours : ${sansVisite.map(x=>otKP(x.c.name)+(x.j==null?" (jamais)":" ("+x.j+" j)")).join(", ")}`,action:`activeTab='visits';render()`,bouton:"Visites"});
  try{const n=integNbAlertes();if(n)S.push({niv:2,txt:`${n} alerte(s) d'intégration (fin de CDD, formation, document)`,action:`activeTab='integration';render()`,bouton:"Intégration"})}catch(e){}
  (DATA.incidents||[]).filter(i=>!i.resolved&&i.date&&otDaysBetween(i.date,t)>14).forEach(i=>S.push({niv:1,txt:`Incident non clôturé depuis ${otDaysBetween(i.date,t)} j : ${i.type} (${otKP(i.club)})`,action:`activeTab='incidents';render()`,bouton:"Incidents"}));
  const cvs=(DATA.cvs||[]).filter(c=>c.status==="nouveau");if(cvs.length)S.push({niv:1,txt:`${cvs.length} CV à trier`,action:`activeTab='cv';render()`,bouton:"Recrutement"});
  const lf=Object.values(DATA.avisLastFetch||{}).sort().pop();if(!lf||otDaysBetween(lf.slice(0,10),t)>7)S.push({niv:1,txt:`Avis Google pas rafraîchis depuis ${lf?otDaysBetween(lf.slice(0,10),t)+" jours":"toujours"}`,action:`activeTab='avis';render()`,bouton:"Avis Google"});
  // Planning Workday : trous de couverture et dépassements d'heures
  const sh=otAG().workday.shifts||[];
  if(sh.length){
    const jours=[...Array(7)].map((_,i)=>otAddDays(t,i));
    (DATA.clubs||[]).forEach(c=>{if(jours.filter(j=>sh.some(s=>s.club===c.name&&s.date===j)).length<3)return;const vides=jours.filter(j=>!sh.some(s=>s.club===c.name&&s.date===j));if(vides.length)S.push({niv:2,txt:`${otKP(c.name)} : personne de planifié le ${vides.map(j=>new Date(j+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short",day:"numeric"})).join(", ")}`,action:`activeTab='agendas';render()`,bouton:"Planning"})});
    const lundi=otAddDays(t,-((new Date(t+"T12:00:00").getDay()+6)%7));const dim=otAddDays(lundi,6);
    (DATA.team||[]).forEach(a=>{const h=sh.filter(s=>s.agentId===a.id&&s.date>=lundi&&s.date<=dim).reduce((x,s)=>x+otHours(s.debut,s.fin),0);const c=otContratH(a.role);if(c&&h>c+0.5)S.push({niv:1,txt:`${a.name.trim()} : ${h.toFixed(1).replace(".0","")} h planifiées cette semaine pour un contrat de ${c} h`,action:`activeTab='agendas';render()`,bouton:"Planning"})});
  }
  // Agenda Outlook : jour le plus libre pour la tournée
  const ev=otAG().outlook.events||[];
  if(ev.length){const ouvres=[...Array(10)].map((_,i)=>otAddDays(t,i+1)).filter(j=>{const d=new Date(j+"T12:00:00").getDay();return d>0&&d<6}).slice(0,5);const charge=ouvres.map(j=>({j,n:ev.filter(e=>e.date===j&&!e.allDay).length}));const libre=charge.sort((a,b)=>a.n-b.n)[0];if(libre)S.push({niv:0,txt:`Jour le plus libre dans ton agenda : ${otJour(libre.j)} (${libre.n} rendez-vous) — idéal pour la tournée des clubs`,action:"",bouton:""})}
  const vides=otTousShiftsSS().filter(x=>x.vide&&x.date>=t&&x.date<=otAddDays(t,7));
  if(vides.length)S.push({niv:2,txt:`${vides.length} créneau(x) sans agent dans Smartsheet cette semaine : ${vides.slice(0,4).map(x=>otKP(x.club)+" "+new Date(x.date+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short",day:"numeric"})+" "+x.debut+"–"+x.fin).join(", ")}`,action:`activeTab='agendas';render()`,bouton:"Smartsheet"});
  const conf=otConflits().filter(c=>c.date<=otAddDays(t,7));
  if(conf.length)S.push({niv:2,txt:`${conf.length} conflit(s) entre tes shifts et ton agenda Outlook : ${conf.slice(0,3).map(c=>otFr(c.date)+" "+c.shift+" / "+c.rdv).join(" · ")}`,action:`activeTab='calendrier';render()`,bouton:"Calendrier"});
  {const pl=otPlans().filter(p=>p.statut!=="clos");const ret=pl.filter(p=>p.echeance<t);if(pl.length)S.push({niv:ret.length?2:1,txt:`${pl.length} plan(s) d'intervention en cours${ret.length?", dont "+ret.length+" en retard":""} : ${pl.slice(0,3).map(p=>otKP(p.club)+" ("+p.cause.slice(0,40)+")").join(", ")}`,action:`activeTab='mh';render()`,bouton:"Plans"})}
  {const ks=Object.keys(otMH().rapports).sort();const r=ks.length?otMH().rapports[ks[ks.length-1]]:null;if(r){const n=r.avis.filter((a,i)=>a.note<=3&&!(r.traites||[]).includes(i)).length;if(n)S.push({niv:1,txt:`${n} avis Member Happiness à 3/5 ou moins à traiter (rapport du ${otFr(r.date)})`,action:`activeTab='mh';render()`,bouton:"Member Happiness"})}}
  const ch=otAG().changes.filter(c=>!c.lu);if(ch.length)S.push({niv:1,txt:`${ch.reduce((x,c)=>x+c.total,0)} changement(s) non vus dans les agendas importés`,action:`activeTab='agendas';render()`,bouton:"Voir"});
  return S.sort((a,b)=>b.niv-a.niv);
}
function otTournee(){
  const t=otToday();
  const clubs=(DATA.clubs||[]).filter(c=>c.lat&&c.lng).map(c=>{const d=otDerniereVisite(c.name);return {c,j:d?otDaysBetween(d,t):999}}).sort((a,b)=>b.j-a.j).slice(0,3);
  if(!clubs.length)return null;
  let pos={lat:48.8706,lng:2.7826};const ordre=[];let km=0;const reste=[...clubs];
  while(reste.length){reste.sort((a,b)=>otDist(pos,a.c)-otDist(pos,b.c));const n=reste.shift();km+=otDist(pos,n.c);pos=n.c;ordre.push(n)}
  return {ordre,km:Math.round(km*1.3)};
}
window.otPlanifierTournee=function(){
  const tr=otTournee();if(!tr)return;
  let j=otAddDays(otToday(),1);while([0,6].includes(new Date(j+"T12:00:00").getDay()))j=otAddDays(j,1);
  const ev=otAG().outlook.events||[];
  const cand=[...Array(10)].map((_,i)=>otAddDays(otToday(),i+1)).filter(x=>{const d=new Date(x+"T12:00:00").getDay();return d>0&&d<6}).slice(0,5);
  if(ev.length)j=cand.sort((a,b)=>ev.filter(e=>e.date===a).length-ev.filter(e=>e.date===b).length)[0]||j;
  const heures=["09:30","11:30","14:30"];
  tr.ordre.forEach((x,i)=>addReminder("Visite "+otKP(x.c.name)+" (tournée)",j,heures[i]||"16:00","normale",x.c.name));
  render();showToast("✓ Tournée ajoutée à tes rappels le "+otFr(j));
};
const OT_COHESION=[
  {id:"reunion",titre:"Réunion d'équipe mensuelle (une par club)",desc:"Un rappel de préparation par club, la 1re semaine de chaque mois, sur 3 mois"},
  {id:"hebdo",titre:"Message de la semaine à la team (lundi 9 h)",desc:"Objectifs, planning, bonnes nouvelles — 8 semaines"},
  {id:"bravo",titre:"Valoriser un agent (vendredi 16 h)",desc:"Remercier ou féliciter un agent pour une réussite de la semaine — 8 semaines"},
  {id:"terrain",titre:"Moment terrain avec l'équipe pendant la visite (mercredi 10 h)",desc:"Brief de 10 minutes, écoute des remontées — 8 semaines"}
];
window.otCohesion=function(){
  const choix=OT_COHESION.filter(c=>document.getElementById("otC_"+c.id)?.checked).map(c=>c.id);
  if(!choix.length){showToast("Coche au moins un type de rappel");return}
  const t=otToday();const existe=(titre,date)=>(DATA.reminders||[]).some(r=>r.title===titre&&r.datetime.slice(0,10)===date);
  const prochain=(jourSemaine,depuis)=>{let d=depuis;while(new Date(d+"T12:00:00").getDay()!==jourSemaine)d=otAddDays(d,1);return d};
  let n=0;const ajoute=(titre,date,heure,club)=>{if(date<t||existe(titre,date))return;addReminder(titre,date,heure,"normale",club||"Tous");n++};
  if(choix.includes("reunion")){
    for(let k=0;k<3;k++){const d0=new Date();d0.setDate(1);d0.setMonth(d0.getMonth()+k+(new Date().getDate()>7?1:0));const debut=prochain(1,otIso(d0));
      (DATA.clubs||[]).forEach((c,i)=>{const jour=otAddDays(debut,i%5);ajoute("Préparer et convoquer la réunion d'équipe — "+otKP(c.name),jour,"10:00",c.name)})}
  }
  for(let k=0;k<8;k++){
    if(choix.includes("hebdo"))ajoute("Envoyer le message de la semaine à la team",otAddDays(prochain(1,otAddDays(t,1)),7*k),"09:00");
    if(choix.includes("bravo"))ajoute("Valoriser un agent pour sa semaine (message ou mot en visite)",otAddDays(prochain(5,t),7*k),"16:00");
    if(choix.includes("terrain"))ajoute("Moment terrain avec l'équipe : brief 10 min et écoute",otAddDays(prochain(3,t),7*k),"10:00");
  }
  render();showToast(n?"✓ "+n+" rappels créés":"Ces rappels existent déjà");
};
window.otDemanderClaude=function(){
  const s=otSuggestions().map(x=>"- "+x.txt).join("\n");
  const tr=otTournee();
  const q="Propose-moi une organisation optimisée pour mes 5 prochains jours ouvrés : priorités, ordre des visites de clubs, relances de tickets et créneaux pour l'équipe. Points relevés par le dashboard :\n"+(s||"- rien de particulier")+(tr?"\nTournée suggérée : "+tr.ordre.map(x=>otKP(x.c.name)).join(" → ")+" (≈"+tr.km+" km)":"")+"\nReste factuel, concret, et ne crée rien sans me le proposer d'abord.";
  if(typeof claudeAsk!=="function"){otCopy(q);showToast("Assistant indisponible : la demande est copiée");return}
  if(typeof claudeToggle==="function")claudeToggle(true);
  claudeAsk(q);
};
function otRenderPilotage(){
  const S=otSuggestions();const tr=otTournee();const R=otRecapSemaine();
  const jours=[...Array(7)].map((_,i)=>otAddDays(R.lundi,i));
  const semaine=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">📅 Ma semaine du ${otFr(R.lundi)}</span><span style="font-size:12px;color:#6B7280">${R.heuresSem.toFixed(1).replace(".0","")} h prévues · ${R.shifts.length} shift(s) · ${R.rdv.length} rendez-vous</span></div>
    <div style="overflow-x:auto;padding:0 12px 12px"><table class="data-table"><thead><tr>${jours.map(j=>`<th style="text-transform:capitalize;${j===otToday()?"color:#FE7F00":""}">${new Date(j+"T12:00:00").toLocaleDateString("fr-FR",{weekday:"short",day:"numeric"})}</th>`).join("")}</tr></thead><tbody><tr>${jours.map(j=>{const h=(DATA.heures||[]).find(x=>x.date===j);const ev=(otAG().outlook.events||[]).filter(e=>e.date===j);const cf=R.conflits.filter(c=>c.date===j);
      return `<td style="vertical-align:top;font-size:11px;min-width:110px;${cf.length?"background:#FEF2F2":""}">${h&&h.note?`<div style="font-weight:700">${otEsc(h.note)}</div>`:""}${(h&&h.slots||[]).filter(s=>s.debut).map(s=>`<div>${s.source==="smartsheet"?"🧍":"🕐"} ${otEsc(s.debut)}–${otEsc(s.fin)}${s.club?" "+otEsc(s.club.split(" ")[0]):""}</div>`).join("")}${ev.map(e=>`<div style="color:#4338CA">📧 ${e.allDay?"":otEsc(e.time)+" "}${otEsc(e.title.slice(0,30))}</div>`).join("")}${cf.length?'<div style="color:#DC2626;font-weight:600">⚠ conflit</div>':""}</td>`}).join("")}</tr></tbody></table></div>
    <div style="padding:0 20px 12px;font-size:12px;color:#374151">${otEsc(otRecapTexte(R))}</div></div>`;
  const coul=["#6B7280","#C2410C","#DC2626"];
  return semaine+`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🧭 Suggestions du jour</span><button class="btn-add" onclick="otDemanderClaude()">🤖 Demander à Claude d'optimiser ma semaine</button></div>
    ${S.length?`<div style="padding:6px 20px 14px">${S.map(x=>`<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #F3F4F6"><div style="font-size:13px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${coul[x.niv]};margin-right:8px"></span>${otEsc(x.txt)}</div>${x.bouton?`<button class="btn-secondary" style="font-size:11px;white-space:nowrap" onclick="${x.action}">${x.bouton}</button>`:""}</div>`).join("")}</div>`:'<div class="empty-state" style="padding:16px;color:#16A34A">✓ Rien à signaler</div>'}</div>
  ${tr?`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🚗 Tournée suggérée</span><button class="btn-secondary" onclick="otPlanifierTournee()">📅 Ajouter à mes rappels</button></div><div style="padding:12px 20px;font-size:13px">${tr.ordre.map(x=>`<strong>${otEsc(otKP(x.c.name))}</strong> <span style="color:#6B7280">(${x.j===999?"aucune visite enregistrée":"dernière visite enregistrée il y a "+x.j+" j"})</span>`).join(" → ")}<div style="font-size:12px;color:#6B7280;margin-top:6px">Les 3 clubs sans visite enregistrée depuis le plus longtemps (onglet Visites), dans l'ordre le plus court depuis chez toi (≈${tr.km} km aller). Le jour proposé est le plus libre de ton agenda Outlook importé.</div></div></div>`:""}
  <div class="panel"><div class="panel-header"><span class="panel-title">🤝 Rappels pour fédérer l'équipe</span><button class="btn-add" onclick="otCohesion()">Créer les rappels cochés</button></div>
    <div style="padding:12px 20px">${OT_COHESION.map(c=>`<label style="display:flex;gap:10px;align-items:flex-start;padding:6px 0;cursor:pointer"><input type="checkbox" id="otC_${c.id}" ${c.id!=="terrain"?"checked":""} style="margin-top:3px"><span><span style="font-size:13px;font-weight:600">${c.titre}</span><br><span style="font-size:12px;color:#6B7280">${c.desc}</span></span></label>`).join("")}
    <div style="font-size:11px;color:#6B7280;margin-top:6px">Les rappels arrivent dans l'onglet Rappels avec une notification à l'heure prévue. Aucun doublon n'est créé si tu relances la création. Le modèle « Convocation à la réunion d'équipe » est dans Modèles & dossiers.</div></div></div>`;
}

// ═══════════════════════════════════════════════════════════════════════
// 5. IMPORT DE CV (PDF, Word, texte) pour le tri
// ═══════════════════════════════════════════════════════════════════════
// Critères tirés de la fiche de poste « Agent d'accueil (H/F) » Basic-Fit — poids 2 = tâche ou exigence principale de la fiche
const CV_FICHE_AGENT=[
  {s:"Accueil clientèle",p:2,re:/(accueil|hote|hotesse|reception|relation client|service client|clientele)/,fiche:"Premier interlocuteur des membres, accueil enthousiaste et convivial"},
  {s:"Vente / Objectifs",p:2,re:/(vente|vendeu|commercial|objectif|conseill|adhesion|abonnement|fidelis|prospect)/,fiche:"Sens commercial : nouvelles adhésions et fidélisation"},
  {s:"Ménage / Entretien",p:2,re:/(menage|entretien|nettoyage|proprete|rangement|hygiene)/,fiche:"Nettoyage et rangement intérieur / extérieur, hygiène du club"},
  {s:"Sécurité / Contrôle d'accès",p:2,re:/(securite|controle d.acces|surveillance|filtrage|gardien|\bssiap\b|\bsst\b|secouris|premiers secours|\bpsc ?1\b)/,fiche:"Contrôle des cartes de membre, ordre, sécurité et tranquillité"},
  {s:"Horaires flexibles (soirs / week-ends)",p:2,re:/(week.?end|soiree|\bsoirs?\b|horaires decales|horaires flexibles|travail de nuit|flexib)/,fiche:"Disposé à travailler selon un horaire flexible (soirées / week-ends)"},
  {s:"Ouverture / Fermeture",p:1,re:/(ouverture|fermeture)/,fiche:"Ouvrir et fermer le club aux heures prévues"},
  {s:"Gestion des plaintes",p:1,re:/(reclamation|litige|plainte|conflit|mediation|incivilit)/,fiche:"Signaler les plaintes et problèmes, interpeller poliment"},
  {s:"Administratif / Réception",p:1,re:/(administratif|standard|telephon|caisse|encaissement|caissier|saisie)/,fiche:"Tâches administratives et activités à la réception"},
  {s:"Communication / Relationnel",p:1,re:/(communication|relationnel|sens du contact|aisance|bilingue|anglais)/,fiche:"Bonnes aptitudes communicationnelles et relationnelles"},
  {s:"Intérêt pour le sport",p:1,re:/(sport|fitness|musculation|salle de sport|running|crossfit|football|basket|natation|boxe)/,fiche:"S'intéresse au sport, de préférence au fitness"},
  {s:"Travail en équipe",p:1,re:/(equipe|collabor)/,fiche:"Contribue à la bonne ambiance de l'équipe"},
  {s:"Fiabilité / Ponctualité",p:1,re:/(ponctu|rigueur|rigoureu|assidu|fiable|fiabilite|serieu|honnet|confiance|sens des responsabilites)/,fiche:"Personne de confiance, honnête et intègre, grand sens des responsabilités"},
  {s:"Initiative / Polyvalence",p:1,re:/(autonom|initiative|polyval|adaptab|dynamique|energi|motiv)/,fiche:"Flexibilité, initiative et énergie positive"}
];
// Anciens libellés de compétences (CV déjà enregistrés) → nouveaux critères
const CV_ALIAS={"Encaissement":"Administratif / Réception","Sport / Fitness":"Intérêt pour le sport","Communication":"Communication / Relationnel","Ponctualité":"Fiabilité / Ponctualité","Autonomie":"Initiative / Polyvalence","Polyvalence":"Initiative / Polyvalence"};
window.CV_FICHE_AGENT=CV_FICHE_AGENT;window.CV_ALIAS=CV_ALIAS;
const OT_CV_MOTS=CV_FICHE_AGENT.map(c=>[c.s,c.re]);
// Profil recherché : peu d'expérience, pas de profil RH / coach / manager (qui viseraient un autre poste et partiraient vite).
// Seuls des critères professionnels sont lus (jamais l'âge ni la date de naissance).
const OT_CV_PROFIL={
  rh:/(ressources humaines|\brh\b|\bdrh\b|\bhrbp\b|charge(e)? de recrutement|recruteu|talent acquisition|gestionnaire (de )?paie|responsable paie|gestion du personnel|assistant(e)? rh)/,
  coach:/(coach|bpjeps|staps|preparateur physique|educat(eur|rice) sporti|personal trainer|moniteur (de )?(sport|fitness|musculation)|instructeur)/,
  manager:/(manager|management d.equipe|responsable (de |d.|du )?(magasin|boutique|equipe|secteur|rayon|site|salle|club|agence|restaurant|point de vente)|chef d.equipe|directeur|directrice|gerant|team leader|superviseu)/,
  recherche:/(recherche (d.un |un )?(emploi|poste|cdi|travail)|en recherche active|disponible immediatement|disponibilite immediate)/
};
function otAnneesExperience(texte){
  const lignes=String(texte||"").split(/\n/);let enFormation=false;const iv=[];let declare=0;
  const now=new Date(),anNow=now.getFullYear()+now.getMonth()/12;
  for(const l0 of lignes){
    const l=otNorm(l0);if(!l)continue;
    if(/^(formations?|diplomes?|etudes|scolarite|education|cursus)\b/.test(l)&&l.length<40){enFormation=true;continue}
    if(/^(experiences?|parcours professionnel|emplois?|postes? occupes?)\b/.test(l)&&l.length<45){enFormation=false;continue}
    const d=l.match(/(\d{1,2})\s*ans? d.experience/);if(d)declare=Math.max(declare,+d[1]);
    if(enFormation||/(\bbac\b|\bbts\b|\bdut\b|licence|master|diplome|lycee|college|universite|ecole|formation|cap |brevet)/.test(l))continue;
    const re=/(?:(\d{1,2})[\/.\-])?((?:19|20)\d{2})\s*(?:-|–|—|a|au|jusqu.a)\s*(?:(\d{1,2})[\/.\-])?((?:19|20)\d{2}|aujourd.hui|ce jour|present|actuel(?:lement)?|maintenant|en cours)/g;let m;
    while((m=re.exec(l))){
      const a=+m[2]+(m[1]?(+m[1]-1)/12:0);
      const b=/^\d/.test(m[4])?+m[4]+(m[3]?(+m[3]-1)/12:0.5):anNow;
      if(b>=a&&b-a<45&&a<=anNow)iv.push([a,Math.min(b,anNow)]);
    }
  }
  iv.sort((x,y)=>x[0]-y[0]);let tot=0,cur=null;
  for(const [a,b] of iv){if(!cur||a>cur[1]){if(cur)tot+=cur[1]-cur[0];cur=[a,b]}else cur[1]=Math.max(cur[1],b)}
  if(cur)tot+=cur[1]-cur[0];
  const ans=Math.max(Math.round(tot),declare);
  return iv.length||declare?Math.min(ans,40):null;
}
function otProfilCV(texte){
  const tn=otNorm(texte);
  if(!tn)return {analyse:false};
  return {analyse:true,rh:OT_CV_PROFIL.rh.test(tn),coach:OT_CV_PROFIL.coach.test(tn),manager:OT_CV_PROFIL.manager.test(tn),recherche:OT_CV_PROFIL.recherche.test(tn),annees:otAnneesExperience(texte)};
}
window.otProfilCV=otProfilCV;
// Localisation du candidat (code postal + ville lus sur le CV) → coordonnées via la Base Adresse Nationale (IGN / data.gouv)
function otAdresseCV(texte){
  const t=String(texte||"").slice(0,3000);
  const m=t.match(/\b((?:0[1-9]|[1-8]\d|9[0-5])\d{3})[ ,]+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' \-]{1,40})/);
  if(m)return (m[1]+" "+m[2].split(/\s{2,}|\n/)[0]).trim();
  const m2=t.match(/([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'\-]{1,30}(?: [A-Za-zÀ-ÿ'\-]{2,30}){0,2})[ ,]+((?:0[1-9]|[1-8]\d|9[0-5])\d{3})\b/);
  if(m2)return m2[2]+" "+m2[1];
  const m3=t.match(/\b(7[5-7]\d{3}|9[1-5]\d{3}|60\d{3}|02\d{3}|51\d{3})\b/);
  return m3?m3[1]:"";
}
async function otGeocode(q){
  q=String(q||"").trim();if(!q)return null;
  const urls=["https://data.geopf.fr/geocodage/search?limit=1&q=","https://api-adresse.data.gouv.fr/search/?limit=1&q="];
  for(const u of urls){
    try{
      const r=await fetch(u+encodeURIComponent(q));if(!r.ok)continue;
      const f=((await r.json()).features||[])[0];if(!f)continue;
      const [lng,lat]=f.geometry.coordinates;const pr=f.properties||{};
      return {lat,lng,ville:pr.city||"",cp:pr.postcode||"",saisie:q};
    }catch(e){}
  }
  return null;
}
window.otGeocode=otGeocode;
window.otAdresseCV=otAdresseCV;
async function otTexteFichier(f){
  if(/\.pdf$/i.test(f.name)){
    const ok=await otLoadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",()=>!!window.pdfjsLib);if(!ok)return "";
    pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;let t="";
    for(let p=1;p<=Math.min(3,pdf.numPages);p++){const c=await (await pdf.getPage(p)).getTextContent();t+=c.items.map(i=>i.str+(i.hasEOL?"\n":" ")).join("")+"\n"}
    return t;
  }
  if(/\.docx$/i.test(f.name)){const ok=await otLoadScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js",()=>!!window.mammoth);if(!ok)return "";return (await mammoth.extractRawText({arrayBuffer:await f.arrayBuffer()})).value}
  if(/\.(txt|md)$/i.test(f.name))return await f.text();
  return "";
}
function otNomCandidat(fichier,texte){
  let n=fichier.replace(/\.[^.]+$/,"").replace(/[_\-.()]+/g," ").replace(/\b(curriculum|vitae|cv|candidature|lettre|motivation|resume|final|v\d+|\d+)\b/gi," ").replace(/\s+/g," ").trim();
  if(n.split(" ").length<2){const l=String(texte||"").split(/\n/).map(x=>x.trim()).find(x=>/^[A-Za-zÀ-ÿ' -]{4,40}$/.test(x)&&x.split(" ").length>=2&&x.split(" ").length<=4&&!/(curriculum|vitae|profil|experience|formation|contact)/i.test(x));if(l)n=l}
  return n.split(" ").map(w=>w.length>1?w[0].toUpperCase()+w.slice(1).toLowerCase():w).join(" ")||fichier;
}
window.otImportCVs=function(){
  otPickFile(".pdf,.docx,.txt",async files=>{
    showToast("📄 Lecture de "+files.length+" CV…");
    if(!DATA.cvs)DATA.cvs=[];let n=0;const dbl=[];
    for(const f of files){
      let texte="";try{texte=await otTexteFichier(f)}catch(e){}
      const email=(texte.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)||[""])[0];
      const tel=((texte.match(/(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/)||[""])[0]).replace(/[\s.-]/g,"").replace(/^\+33/,"0").replace(/(\d{2})(?=\d)/g,"$1 ");
      const nom=otNomCandidat(f.name,texte);
      if(DATA.cvs.some(c=>(email&&c.email===email)||otNorm(c.name)===otNorm(nom))){dbl.push(nom);continue}
      const tn=otNorm(texte);
      const skills=OT_CV_MOTS.filter(([,re])=>re.test(tn)).map(([s])=>s);
      const club=otFindClub(texte.slice(0,2000));
      DATA.cvs.push({id:Date.now()+n,name:nom,phone:tel,email,club:club||"Tous",contrat:"Temps plein 35h",dispo:"",skills,profil:otProfilCV(texte),geo:await otGeocode(otAdresseCV(texte)),note:"Importé depuis « "+f.name+" »"+(texte?"":" (texte non lisible : compléter à la main)"),status:"nouveau",dateRecu:otToday(),rating:0,fichier:f.name});
      n++;
    }
    if(n)addNotification("📄 "+n+" CV importé(s)","À trier dans Recrutement / CV","info");
    otSave(n?"Import de "+n+" CV":"");
    showToast("✓ "+n+" CV importé(s)"+(dbl.length?" · "+dbl.length+" déjà présent(s)":""));
  },true);
};


// ═══════════════════════════════════════════════════════════════════════
// 6. MEMBER HAPPINESS (rapports Power BI hebdomadaires en PDF)
// ═══════════════════════════════════════════════════════════════════════
const OT_MOIS_EN=["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const OT_MOIS_FR=["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."];
const OT_CAT_FR={CROWDEDNESS:"Affluence",ATMOSPHERE:"Ambiance",EQUIPMENT:"Équipement",HYGIENE:"Hygiène",STAFF:"Personnel",WORKOUT:"Entraînement"};
function otMH(){if(!DATA.mh)DATA.mh={rapports:{},classement:null};if(!DATA.mh.rapports)DATA.mh.rapports={};return DATA.mh}
async function otPdfLignes(f){
  const ok=await otLoadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",()=>!!window.pdfjsLib);if(!ok)throw new Error("Lecteur PDF indisponible");
  pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer()}).promise;const out=[];
  for(let p=1;p<=pdf.numPages;p++){const c=await (await pdf.getPage(p)).getTextContent();const L={};
    c.items.forEach(i=>{if(!String(i.str).trim())return;const y=Math.round(i.transform[5]/3)*3;(L[y]=L[y]||[]).push(i)});
    Object.keys(L).map(Number).sort((a,b)=>b-a).forEach(y=>out.push(L[y].sort((a,b)=>a.transform[4]-b.transform[4]).map(i=>String(i.str).trim()).filter(Boolean)));}
  return out;
}
function otDateEn(t){const m=String(t).match(/^(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),\s*(\d{4})$/i);if(!m)return "";const i=["january","february","march","april","may","june","july","august","september","october","november","december"].indexOf(m[1].toLowerCase());return m[3]+"-"+String(i+1).padStart(2,"0")+"-"+m[2].padStart(2,"0")}
function otParseMH(lignes){
  const r={clubs:[],cm:null,avis:[],classement:null,mois:[]};let cat="";
  const head=lignes.find(l=>l[0]==="Club Name");if(head)r.mois=head.slice(1).filter(x=>OT_MOIS_EN.includes(x.toLowerCase().slice(0,3))).map(x=>x.toLowerCase().slice(0,3));
  const nb=r.mois.length||12;
  lignes.forEach(l=>{
    const t=l.join(" ");
    if(/^Basic-Fit /.test(l[0])&&l.length>=3){
      const vals=l.slice(1).filter(x=>/^\d\.\d{2}$/.test(x)).slice(0,nb).map(Number);const g=l.slice(1).find(x=>/^\d\.\d$/.test(x));
      const club=otFindClub(l[0]);if(club&&vals.length)r.clubs.push({club,nom:l[0],mois:vals,google:g?Number(g):null});return;
    }
    if(/virama/i.test(l[0])&&l.slice(1).filter(x=>/^\d\.\d{2}$/.test(x)).length>=3&&!r.cm){r.cm=l.slice(1).filter(x=>/^\d\.\d{2}$/.test(x)).map(Number);return}
    if(l.length===1&&/^(CROWDEDNESS|ATMOSPHERE|EQUIPMENT|HYGIENE|STAFF|WORKOUT)$/.test(l[0])){cat=l[0];return}
    const d=otDateEn(l[0]);
    if(d&&cat&&l.length>=3){const note=l.find((x,i)=>i>=2&&/^[1-5]$/.test(x));const iN=l.indexOf(note);const club=otFindClub(l[1]);
      if(note&&club)r.avis.push({cat,date:d,club,note:+note,commentaire:l.slice(iN+1).join(" ").replace(/\s+/g," ").trim().slice(0,300)});return}
  });
  // Classement (rapport « Scoreboard »)
  const rangs=lignes.filter(l=>/^20\d\d( Q\d)?$/.test(l[0])&&/^\d+$/.test(l[1]||""));
  if(rangs.length){const moi=rangs.filter(l=>/virama/i.test(l.join(" ")));
    const bloc=per=>{const all=rangs.filter(l=>l[0]===per);const m=moi.find(l=>l[0]===per);return m?{periode:per,rang:+m[1],sur:Math.max(...all.map(l=>+l[1])),score:Number(m[m.length-1]),premier:(all.find(l=>l[1]==="1")||[]).slice(2).join(" ")}:null};
    const pers=[...new Set(rangs.map(l=>l[0]))];r.classement=pers.map(bloc).filter(Boolean);}
  return r;
}
function otProchainOuvre(iso){let d=iso;do{d=otAddDays(d,1)}while([0,6].includes(new Date(d+"T12:00:00").getDay()));return d}
function otMHRappels(rap,cle){
  const t=otToday();const jour=t>cle?otProchainOuvre(otAddDays(t,-1)):otProchainOuvre(otAddDays(cle,-1));let n=0;
  const existe=titre=>(DATA.reminders||[]).some(r=>r.title===titre);
  rap.avis.filter(a=>a.note<=3).forEach(a=>{const titre=otKP(a.club)+" — avis "+(OT_CAT_FR[a.cat]||a.cat)+" "+a.note+"/5 du "+otFr(a.date)+" : « "+a.commentaire.slice(0,80)+" » — à traiter";if(existe(titre))return;addReminder(titre,jour,a.note<=2?"09:30":"10:30",a.note<=2?"haute":"normale",a.club);n++});
  rap.clubs.forEach(c=>{const m=c.mois.length-1;if(m<1)return;const a=c.mois[m],b=c.mois[m-1];if(Math.round((b-a)*100)>=20){const titre=otKP(c.club)+" — Member Happiness en baisse : "+a.toFixed(2)+" ce mois-ci contre "+b.toFixed(2)+" le mois dernier — point avec l'équipe";if(existe(titre))return;addReminder(titre,jour,"11:00","haute",c.club);n++}});
  return n;
}

// ─── Plans d'intervention (anomalies Member Happiness / avis / Google) ───
const OT_CLUB_COULEURS=["#257de0","#f47230","#00b894","#f2a600","#ee7fac","#008a17"];
function otCouleurClub(club){const i=(DATA.clubs||[]).findIndex(c=>c.name===club);return OT_CLUB_COULEURS[(i<0?0:i)%OT_CLUB_COULEURS.length]}
const OT_PLAN_ACTIONS={
  STAFF:["Brief de l'équipe : accueil proactif, présence en salle, aller vers les adhérents","Vérifier sur le planning que le créneau concerné était bien couvert","Visite sur le créneau concerné pour observer l'accueil","Si un manquement est constaté : feedback Workday factuel à l'agent concerné"],
  HYGIENE:["Contrôle de la zone concernée lors de la prochaine visite","Rappel au prestataire de nettoyage si la prestation est en cause","Affichage des règles (serviette, nettoyage des machines après usage)","Vérifier la check-list ménage de l'équipe"],
  EQUIPMENT:["Vérifier l'état de l'appareil ou de la zone signalée","Créer ou relancer le ticket Xurrent","Signalétique « hors service » si besoin"],
  CROWDEDNESS:["Analyser les heures de pointe du club","Afficher les heures creuses pour les adhérents"],
  ATMOSPHERE:["Brief équipe : aller vers les nouveaux adhérents","Vérifier la musique, la température et l'éclairage du club"],
  WORKOUT:["Vérifier la disponibilité des coachs et des zones d'entraînement"],
  MH:["Analyser les avis du mois par thème (onglet Member Happiness)","Point avec l'équipe du club en réunion team","Renforcer les visites du club pendant 2 semaines","Bilan à l'échéance avec le nouveau score"],
  GOOGLE:["Lire les nouveaux avis Google et y répondre","Identifier le thème qui revient","Mettre en place l'action corrective et suivre la note la semaine suivante"]
};
function otPlans(){const mh=otMH();if(!mh.plans)mh.plans=[];return mh.plans}
function otCreerPlan(cle,club,cause,type,detail){
  const pl=otPlans();if(pl.some(x=>x.cle===cle))return false;
  const t=otToday();const ech=otAddDays(t,7);
  pl.unshift({id:Date.now()+pl.length,cle,club,cause,detail:detail||"",type,date:t,echeance:ech,actions:(OT_PLAN_ACTIONS[type]||OT_PLAN_ACTIONS.MH).map(x=>({t:x,ok:false})),statut:"ouvert",bilan:""});
  if(pl.length>60)pl.length=60;
  addReminder("Bilan du plan d'intervention — "+otKP(club)+" : "+cause.slice(0,80),ech,"10:00","haute",club);
  return true;
}
function otPlansDepuisRapport(rap,cle){
  let n=0;
  rap.avis.filter(a=>a.note<=2).forEach(a=>{if(otCreerPlan("avis|"+cle+"|"+a.club+"|"+a.cat+"|"+a.date+"|"+a.commentaire.slice(0,30),a.club,"Avis "+(OT_CAT_FR[a.cat]||a.cat)+" "+a.note+"/5 du "+otFr(a.date),a.cat,"« "+a.commentaire+" »"))n++});
  rap.clubs.forEach(c=>{const m=c.mois.length-1;if(m<0)return;const a=c.mois[m],b=m>0?c.mois[m-1]:null;const mois=OT_MOIS_FR[OT_MOIS_EN.indexOf(rap.mois[m])]||"";
    if(b!=null&&Math.round((b-a)*100)>=20){if(otCreerPlan("mhbaisse|"+c.club+"|"+rap.mois[m],c.club,"Member Happiness en baisse : "+a.toFixed(2)+" en "+mois+" contre "+b.toFixed(2),"MH"))n++}
    else if(a<4){if(otCreerPlan("mhbas|"+c.club+"|"+rap.mois[m],c.club,"Member Happiness sous 4 : "+a.toFixed(2)+" en "+mois,"MH"))n++}});
  return n;
}
// Historique Google : une photo des notes à chaque changement (relevé du lundi ou saisie)
function otGoogleSnapshot(){
  const mh=otMH();if(!mh.google)mh.google=[];const H=mh.google;const t=otToday();
  const cur={};(DATA.clubs||[]).forEach(c=>{if(c.googleRating)cur[c.name]={r:+c.googleRating,c:+c.googleCount||0}});
  if(!Object.keys(cur).length)return false;
  const last=H[H.length-1];
  if(last&&JSON.stringify(last.clubs)===JSON.stringify(cur))return false;
  if(last&&last.date===t){last.clubs=cur}else H.push({date:t,clubs:cur});
  if(H.length>60)H.splice(0,H.length-60);
  const prev=H.length>1?H[H.length-2]:null;
  if(prev)Object.keys(cur).forEach(club=>{const a=prev.clubs[club];if(a&&Math.round((a.r-cur[club].r)*10)>=1)otCreerPlan("google|"+club+"|"+t,club,"Note Google en baisse : "+cur[club].r.toFixed(1)+" contre "+a.r.toFixed(1)+" le "+otFr(prev.date),"GOOGLE")});
  return true;
}
window.otPlanAction=function(id,i){const p=otPlans().find(x=>x.id===id);if(!p)return;p.actions[i].ok=!p.actions[i].ok;otSave()};
window.otPlanAjout=function(id){const p=otPlans().find(x=>x.id===id);if(!p)return;const t=prompt("Action à ajouter au plan :");if(t&&t.trim()){p.actions.push({t:t.trim(),ok:false});otSave("Action ajoutée au plan "+otKP(p.club))}};
window.otPlanClore=function(id){const p=otPlans().find(x=>x.id===id);if(!p)return;const b=prompt("Bilan factuel du plan (résultat constaté) :",p.bilan||"");if(b===null)return;p.bilan=b;p.statut="clos";p.closLe=otToday();otSave("Plan d'intervention clos — "+otKP(p.club))};
window.otPlanRouvrir=function(id){const p=otPlans().find(x=>x.id===id);if(!p)return;p.statut="ouvert";otSave()};
function otRenderPlans(){
  const pl=otPlans();const ouverts=pl.filter(p=>p.statut!=="clos");const clos=pl.filter(p=>p.statut==="clos").slice(0,5);const t=otToday();
  const carte=p=>{const fait=p.actions.filter(a=>a.ok).length;const retard=p.statut!=="clos"&&p.echeance<t;
    return `<div style="border:1px solid #E5E7EB;border-left:4px solid ${p.statut==="clos"?"#16A34A":retard?"#DC2626":"#FE7F00"};border-radius:10px;padding:12px 14px;margin-bottom:10px;${p.statut==="clos"?"opacity:.65":""}">
      <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><div><strong>${otEsc(otKP(p.club))}</strong> — ${otEsc(p.cause)}${p.detail?`<div style="font-size:12px;color:#6B7280">${otEsc(p.detail)}</div>`:""}</div>
      <div style="font-size:12px;color:${retard?"#DC2626":"#6B7280"};white-space:nowrap">${p.statut==="clos"?"✓ clos le "+otFr(p.closLe):"échéance "+otFr(p.echeance)} · ${fait}/${p.actions.length}</div></div>
      <div style="margin-top:8px">${p.actions.map((a,i)=>`<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;padding:2px 0;cursor:pointer"><input type="checkbox" ${a.ok?"checked":""} ${p.statut==="clos"?"disabled":""} onchange="otPlanAction(${p.id},${i})" style="margin-top:3px"><span style="${a.ok?"text-decoration:line-through;color:#9CA3AF":""}">${otEsc(a.t)}</span></label>`).join("")}</div>
      ${p.bilan?`<div style="font-size:12px;margin-top:6px"><strong>Bilan :</strong> ${otEsc(p.bilan)}</div>`:""}
      <div style="margin-top:8px;display:flex;gap:6px">${p.statut==="clos"?`<button class="btn-secondary" style="font-size:11px" onclick="otPlanRouvrir(${p.id})">↺ Rouvrir</button>`:`<button class="btn-secondary" style="font-size:11px" onclick="otPlanAjout(${p.id})">+ Action</button><button class="btn-add" style="font-size:11px" onclick="otPlanClore(${p.id})">✓ Clore avec bilan</button>`}</div></div>`};
  return `<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🛠 Plans d'intervention (${ouverts.length} en cours)</span></div>
    <div style="padding:12px 20px">${ouverts.length?ouverts.map(carte).join(""):'<div class="empty-state" style="padding:10px;color:#16A34A">✓ Aucune anomalie en cours</div>'}${clos.length?`<details style="margin-top:6px"><summary style="font-size:12px;color:#6B7280;cursor:pointer">Plans clos récents (${clos.length})</summary><div style="margin-top:8px">${clos.map(carte).join("")}</div></details>`:""}
    <div style="font-size:11px;color:#6B7280;margin-top:6px">Un plan est ouvert automatiquement pour : un avis adhérent à 2/5 ou moins, un club sous 4 ou en baisse d'au moins 0,2 en Member Happiness, une note Google en baisse d'au moins 0,1. Un rappel « Bilan » est créé à l'échéance (7 jours).</div></div></div>`;
}
// ─── Graphiques (Chart.js) ───
window._otCharts=window._otCharts||[];
async function otMHCharts(){
  const c1=document.getElementById("otChartMH"),c2=document.getElementById("otChartGoogle"),c3=document.getElementById("otChartGoogleN");if(!c1&&!c2)return;
  const ok=await otLoadScript("https://cdnjs.cloudflare.com/ajax/libs/Chart.js/4.4.1/chart.umd.min.js",()=>!!window.Chart);if(!ok)return;
  window._otCharts.forEach(ch=>{try{ch.destroy()}catch(e){}});window._otCharts=[];
  const mh=otMH();const ks=Object.keys(mh.rapports).sort();const cle=mh.courant&&mh.rapports[mh.courant]?mh.courant:ks[ks.length-1];const rap=mh.rapports[cle];
  const opts=(min,max,step)=>({responsive:true,maintainAspectRatio:false,interaction:{mode:"index",intersect:false},plugins:{legend:{position:"bottom",labels:{boxWidth:10,boxHeight:10,font:{size:11}}},tooltip:{callbacks:{label:x=>" "+x.dataset.label+" : "+(x.parsed.y!=null?(step?x.parsed.y.toFixed(step):x.parsed.y):"—")}}},scales:{y:{min,max,grid:{color:"rgba(0,0,0,.06)"},ticks:{font:{size:11}}},x:{grid:{display:false},ticks:{font:{size:11}}}},elements:{line:{borderWidth:2,tension:.25},point:{radius:3,hoverRadius:5}}});
  if(c1&&rap){
    const labels=rap.mois.map(m=>OT_MOIS_FR[OT_MOIS_EN.indexOf(m)]);
    const ds=rap.clubs.map(c=>({label:otKP(c.club),data:c.mois,borderColor:otCouleurClub(c.club),backgroundColor:otCouleurClub(c.club)}));
    if(rap.cm)ds.push({label:"Ton cluster",data:rap.cm,borderColor:"#111827",backgroundColor:"#111827",borderDash:[5,4]});
    window._otCharts.push(new Chart(c1,{type:"line",data:{labels,datasets:ds},options:opts(3.6,5,2)}));
  }
  const H=mh.google||[];
  if(c2&&H.length){
    const labels=H.map(h=>otFr(h.date).slice(0,5));const clubs=(DATA.clubs||[]).map(c=>c.name);
    window._otCharts.push(new Chart(c2,{type:"line",data:{labels,datasets:clubs.map(cl=>({label:otKP(cl),data:H.map(h=>h.clubs[cl]?h.clubs[cl].r:null),borderColor:otCouleurClub(cl),backgroundColor:otCouleurClub(cl),spanGaps:true}))},options:opts(3.5,5,1)}));
    if(c3)window._otCharts.push(new Chart(c3,{type:"line",data:{labels,datasets:clubs.map(cl=>({label:otKP(cl),data:H.map(h=>h.clubs[cl]?h.clubs[cl].c:null),borderColor:otCouleurClub(cl),backgroundColor:otCouleurClub(cl),spanGaps:true}))},options:opts(undefined,undefined,0)}));
  }
}
function otRenderGraphiques(){
  const H=otMH().google||[];
  return `<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">📈 Member Happiness par mois</span></div><div style="padding:10px 16px;height:300px"><canvas id="otChartMH" aria-label="Score Member Happiness par club et par mois"></canvas></div></div>
  <div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">⭐ Note Google par club</span><span style="font-size:12px;color:#6B7280">${H.length} relevé(s), mis à jour chaque lundi</span></div>${H.length?`<div style="padding:10px 16px;height:260px"><canvas id="otChartGoogle" aria-label="Note Google par club"></canvas></div><div style="padding:0 16px;font-size:12px;font-weight:600;color:#374151">Nombre d'avis Google</div><div style="padding:6px 16px 12px;height:220px"><canvas id="otChartGoogleN" aria-label="Nombre d'avis Google par club"></canvas></div>`:'<div class="empty-state" style="padding:14px">Le premier relevé arrive lundi</div>'}</div>`;
}
window.otImportMH=function(){
  otPickFile(".pdf",async files=>{
    const bilan=[];const mh=otMH();const auto=mh.rappelsAuto!==false;
    for(const f of files){
      try{
        const r=otParseMH(await otPdfLignes(f));
        const cle=(f.name.match(/(20\d\d-\d\d-\d\d)/)||[])[1]||otToday();
        if(r.classement&&r.classement.length&&!r.clubs.length&&!r.avis.length){mh.classement={date:cle,blocs:r.classement};bilan.push("Classement du "+otFr(cle)+" : "+r.classement.map(b=>b.periode+" "+b.rang+"e sur "+b.sur+" ("+b.score.toFixed(2)+")").join(" · "));continue}
        if(!r.clubs.length&&!r.avis.length){bilan.push(f.name+" : ⚠ format non reconnu");continue}
        const ancien=mh.rapports[cle];
        mh.rapports[cle]={date:cle,fichier:f.name,mois:r.mois,clubs:r.clubs,cm:r.cm,avis:r.avis,import:new Date().toISOString(),traites:ancien?ancien.traites||[]:[]};
        const ks=Object.keys(mh.rapports).sort();ks.slice(0,Math.max(0,ks.length-12)).forEach(k=>delete mh.rapports[k]);
        const n=auto?otMHRappels(r,cle):0;const bas=r.avis.filter(a=>a.note<=3).length;
        r.plansFaits=true;const np=otPlansDepuisRapport(r,cle);if(np)bilan.push("🛠 "+np+" plan(s) d'intervention ouvert(s)");
        bilan.push("Rapport du "+otFr(cle)+" : "+r.clubs.length+" clubs, "+r.avis.length+" avis adhérents dont "+bas+" à 3/5 ou moins"+(n?", "+n+" rappel(s) créé(s) pour les traiter":""));
        logChange("Import Member Happiness du "+otFr(cle)+" : "+r.avis.length+" avis, "+n+" rappel(s)");
      }catch(e){bilan.push(f.name+" : ⚠ "+e.message)}
    }
    saveData();render();
    showModal(`<div class="form-title">😊 Import Member Happiness</div><div style="font-size:13px;line-height:1.8">${bilan.map(b=>"<div>"+otEsc(b)+"</div>").join("")}</div><div class="form-actions"><button class="form-submit" onclick="closeModal()">OK</button></div>`);
  },true);
};
window.otMHChoix=function(v){otMH().courant=v;render()};
window.otMHAuto=function(v){otMH().rappelsAuto=v;saveData()};
window.otMHRappel=function(cle,i){const rap=otMH().rapports[cle];const a=rap&&rap.avis[i];if(!a)return;const titre=otKP(a.club)+" — avis "+(OT_CAT_FR[a.cat]||a.cat)+" "+a.note+"/5 du "+otFr(a.date)+" : « "+a.commentaire.slice(0,80)+" » — à traiter";if((DATA.reminders||[]).some(r=>r.title===titre)){showToast("Rappel déjà créé");return}addReminder(titre,otProchainOuvre(otAddDays(otToday(),-1)),"10:00",a.note<=2?"haute":"normale",a.club);render();showToast("📅 Rappel créé")};
window.otMHTraite=function(cle,i){const rap=otMH().rapports[cle];if(!rap)return;rap.traites=rap.traites||[];const k=rap.traites.indexOf(i);if(k>=0)rap.traites.splice(k,1);else rap.traites.push(i);otSave()};
function otRenderMH(){
  const mh=otMH();const ks=Object.keys(mh.rapports).sort();const cle=mh.courant&&mh.rapports[mh.courant]?mh.courant:ks[ks.length-1];const rap=cle?mh.rapports[cle]:null;
  const entete=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">😊 Member Happiness</span><span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${ks.length?`<select class="form-select" style="font-size:12px;padding:4px" onchange="otMHChoix(this.value)">${ks.slice().reverse().map(k=>`<option value="${k}" ${k===cle?"selected":""}>Rapport du ${otFr(k)}</option>`).join("")}</select>`:""}<button class="btn-add" onclick="otImportMH()">📥 Importer les rapports PDF</button></span></div>
    <div style="padding:10px 20px;font-size:12px;color:#6B7280">Importe chaque semaine les PDF Power BI « Member Happiness » et « Ranking » (plusieurs à la fois). <label><input type="checkbox" ${mh.rappelsAuto!==false?"checked":""} onchange="otMHAuto(this.checked)"> Créer automatiquement un rappel pour chaque avis à 3/5 ou moins et pour chaque club en baisse</label> : tu les traites dans la semaine qui suit.</div></div>`;
  if(!rap){setTimeout(otMHCharts,0);return entete+otRenderPlans()+otRenderGraphiques()+'<div class="panel"><div class="empty-state" style="padding:20px">Aucun rapport Member Happiness importé</div></div>';}
  const n=rap.mois.length;const mm=i=>OT_MOIS_FR[OT_MOIS_EN.indexOf(rap.mois[i])]||"";
  const cls=mh.classement;
  const classement=cls?`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🏆 Classement des Cluster Managers</span><span style="font-size:12px;color:#6B7280">au ${otFr(cls.date)}</span></div><div style="padding:12px 20px;display:flex;gap:24px;flex-wrap:wrap">${cls.blocs.map(b=>`<div><div style="font-size:12px;color:#6B7280">${otEsc(b.periode)}</div><div style="font-size:22px;font-weight:800">${b.rang}<span style="font-size:13px;font-weight:600">e / ${b.sur}</span></div><div style="font-size:12px">moyenne ${b.score.toFixed(2)}${b.premier?` · 1er : ${otEsc(b.premier)}`:""}</div></div>`).join("")}</div></div>`:"";
  const fl=(a,b)=>a==null||b==null?"":a-b>=0.05?'<span style="color:#16A34A">▲</span>':b-a>=0.05?'<span style="color:#DC2626">▼</span>':'<span style="color:#9CA3AF">=</span>';
  const table=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">📊 Score par club</span>${rap.cm?`<span style="font-size:12px;color:#6B7280">Ton cluster : ${rap.cm[rap.cm.length-1].toFixed(2)} ${fl(rap.cm[rap.cm.length-1],rap.cm[rap.cm.length-2])} (${mm(n-1)})</span>`:""}</div>
    <div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Club</th>${[n-3,n-2,n-1].filter(i=>i>=0).map(i=>`<th>${mm(i)}</th>`).join("")}<th></th><th>Google</th></tr></thead><tbody>
    ${rap.clubs.map(c=>{const a=c.mois[n-1],b=c.mois[n-2];return `<tr style="${Math.round((b-a)*100)>=20?"background:#FEF2F2":""}"><td><strong>${otEsc(otKP(c.club))}</strong></td>${[n-3,n-2,n-1].filter(i=>i>=0).map(i=>`<td style="${c.mois[i]<4?"color:#DC2626;font-weight:600":""}">${c.mois[i]!=null?c.mois[i].toFixed(2):"—"}</td>`).join("")}<td>${fl(a,b)}</td><td>${c.google!=null?c.google.toFixed(1):"—"}</td></tr>`}).join("")}
    </tbody></table></div></div>`;
  const avis=rap.avis.map((a,i)=>({...a,i})).sort((x,y)=>x.note-y.note||y.date.localeCompare(x.date));
  const liste=`<div class="panel"><div class="panel-header"><span class="panel-title">💬 Avis adhérents de la semaine (${rap.avis.length})</span><span style="font-size:12px;color:#6B7280">${rap.avis.filter(a=>a.note<=3).length} à 3/5 ou moins</span></div>
    <div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Note</th><th>Club</th><th>Thème</th><th>Commentaire</th><th>Date</th><th></th></tr></thead><tbody>
    ${avis.map(a=>{const tr=(rap.traites||[]).includes(a.i);return `<tr style="${tr?"opacity:.5":a.note<=2?"background:#FEF2F2":a.note===3?"background:#FFF7ED":""}"><td><strong>${a.note}/5</strong></td><td>${otEsc(otKP(a.club))}</td><td>${otEsc(OT_CAT_FR[a.cat]||a.cat)}</td><td>${otEsc(a.commentaire)}</td><td>${otFr(a.date)}</td><td style="white-space:nowrap">${a.note<=3?`<button class="btn-secondary" style="font-size:11px" onclick="otMHRappel('${cle}',${a.i})">📅 Rappel</button> `:""}<button class="btn-secondary" style="font-size:11px" onclick="otMHTraite('${cle}',${a.i})">${tr?"↺":"✓ Traité"}</button></td></tr>`}).join("")}
    </tbody></table></div></div>`;
  setTimeout(otMHCharts,0);
  return entete+(typeof moRender==="function"?moRender():"")+otRenderPlans()+classement+otRenderGraphiques()+table+liste;
}
// ═══════════════════════════════════════════════════════════════════════
// Onglets, badges et alertes
// ═══════════════════════════════════════════════════════════════════════
window.OUTILS_TABS={mh:otRenderMH,xurrent:otRenderXurrent,agendas:otRenderAgendas,documents:otRenderDocuments,pilotage:otRenderPilotage};
function otBadge(id){
  try{
    if(id==="xurrent"){const n=otARelancer().filter(x=>x.due).length;return n?`<span class="tab-badge" style="background:#FE7F00">${n}</span>`:""}
    if(id==="agendas"){const n=(otAG().changes||[]).filter(c=>!c.lu).length;return n?`<span class="tab-badge" style="background:#FE7F00">${n}</span>`:""}
    if(id==="mh"){const n=otPlans().filter(p=>p.statut!=="clos").length;return n?`<span class="tab-badge" style="background:#FE7F00">${n}</span>`:""}
    if(id==="documents"){const n=(otDocs().generes||[]).filter(d=>d.aImprimer).length;return n?`<span class="tab-badge" style="background:#FE7F00">${n}</span>`:""}
    if(id==="pilotage"){const n=otSuggestions().filter(x=>x.niv===2).length;return n?`<span class="tab-badge">${n}</span>`:""}
  }catch(e){}
  return "";
}
function otCheck(){
  if(typeof DATA==="undefined"||!DATA||!DATA.clubs)return;
  const s=otXS();const t=otToday();
  // Notifications ajoutées depuis l'appli Claude (en fin de liste) : on les remet en tête, par date
  const N=DATA.notifications||[];if(N.some((n,i)=>i>0&&String(n.time||"")>String(N[i-1].time||""))){N.sort((a,b)=>String(b.time||"").localeCompare(String(a.time||"")));if(N.length>100)DATA.notifications=N.slice(0,100);saveData();try{renderTabs()}catch(e){}}
  try{if(otGoogleSnapshot())saveData()}catch(err){}
  // Smartsheet séparé des heures de travail et du calendrier : on retire ce qui y avait été recopié
  try{const ag=otAG();if(!ag.ssSepare){ag.ssSepare=true;(DATA.heures||[]).forEach(h=>{h.slots=(h.slots||[]).filter(x=>x.source!=="smartsheet")});DATA.heures=(DATA.heures||[]).filter(h=>(h.slots||[]).length||h.note||h.pause);DATA.calEvents=(DATA.calEvents||[]).filter(e=>e.source!=="shift");saveData();try{render()}catch(e){}}}catch(err){}
  // Plans d'intervention du dernier rapport Member Happiness (rapports importés avant la mise à jour)
  try{const mh=DATA.mh;if(mh&&mh.rapports){const ks=Object.keys(mh.rapports).sort();const k=ks[ks.length-1];const r=k&&mh.rapports[k];if(r&&!r.plansFaits){r.plansFaits=true;const np=otPlansDepuisRapport(r,k);if(np)addNotification("🛠 Plans d'intervention",np+" plan(s) ouvert(s) d'après le rapport Member Happiness du "+otFr(k),"warning");saveData();try{render()}catch(e){}}}}catch(err){}
  if(new Date().getDay()===1&&new Date().getHours()>=6&&s.lastRecap!==t){s.lastRecap=t;addNotification("📅 Ta semaine",otRecapTexte(otRecapSemaine()),"info")}
  if(new Date().getHours()>=8&&s.lastAlert!==t){
    s.lastAlert=t;
    const due=otARelancer().filter(x=>x.due);
    if(due.length){const par={};due.forEach(x=>{const k=x.t.club||"Sans club";par[k]=(par[k]||0)+1});addNotification("🔄 "+due.length+" ticket(s) à relancer",Object.entries(par).map(([c,n])=>otKP(c)+" : "+n).join(" · "),"reminder")}
    else saveData();
  }
}
setTimeout(()=>{otCheck();setInterval(otCheck,60000)},15000);

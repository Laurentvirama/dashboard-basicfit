// ═══════════════════════════════════════════════════════════════════════
// ANJ (absences non justifiées) : import du fichier Excel régional,
// tri sur les clubs du cluster, fiche disciplinaire officielle pré-remplie
// ═══════════════════════════════════════════════════════════════════════
function anjData(){if(!DATA.anj)DATA.anj={lignes:[],imports:[]};return DATA.anj}
const ANJ_JOURS=["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"];
function anjCle(nom,club){return otNorm(nom).replace(/[^a-z ]/g," ").split(" ").filter(Boolean).sort().join(" ")+"|"+club}

// Date de l'ANJ : la semaine (S45) + le jour (Samedi) sont fiables ; le champ date mélange jj/mm et mm/jj
function anjDate(brut,sem,jour){
  let y=null;const s=brut instanceof Date?otIso(brut):String(brut||"").trim();
  let m=s.match(/(\d{4})/);if(m)y=+m[1];else{m=s.match(/\/(\d{2})$/);if(m)y=2000+ +m[1]}
  const w=+(String(sem||"").match(/(\d{1,2})/)||[])[1];const j=ANJ_JOURS.indexOf(otNorm(jour));
  if(w&&j>=0){
    const ys=y?[y,y-1,y+1]:[new Date().getFullYear()];
    for(const yy of ys){const d=otAddDays(otWeekStart(yy,w),j);if(!y||+d.slice(0,4)===y)return d}
    return otAddDays(otWeekStart(ys[0],w),j);
  }
  if(brut instanceof Date)return otIso(brut);
  m=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if(m){const a=+m[1],b=+m[2],yy=+m[3]<100?2000+ +m[3]:+m[3];const [jj,mm]=b>12?[b,a]:[a,b];return yy+"-"+String(mm).padStart(2,"0")+"-"+String(jj).padStart(2,"0")}
  return otParseDate(brut)||"";
}

window.anjImport=function(){
  otPickFile(".xlsx,.xls,.csv",async files=>{
    const ok=await loadXLSX();if(!ok){alert("Lecteur Excel indisponible (connexion ?)");return}
    const A=anjData();const bilan=[];let ajout=0,deja=0,autres=0,matr=0;const nouveaux=new Set();
    for(const f of files){
      try{
        const wb=XLSX.read(await f.arrayBuffer(),{type:"array",cellDates:false});
        for(const sn of wb.SheetNames){
          const a=XLSX.utils.sheet_to_json(wb.Sheets[sn],{header:1,raw:false,defval:""});
          const h=a.findIndex(r=>r.some(c=>/nom\s*\+\s*pr[ée]nom/i.test(String(c))));if(h<0)continue;
          const H=a[h].map(c=>otNorm(c));const col=re=>H.findIndex(x=>re.test(x));
          const cN=col(/nom.*prenom/),cD=col(/date/),cC=col(/^club/),cR=col(/responsable/),cS=col(/^semaine/),cJ=col(/^jour/),cM=col(/matricule/),cNb=col(/nombre/),cT=col(/type/);
          const cX=a[h].length-1;let n=0;
          a.slice(h+1).forEach(r=>{
            const nom=String(r[cN]||"").trim();if(!nom)return;
            const clubTxt=String(r[cC]||"");const club=otFindClub(clubTxt);
            if(!club){autres++;return}
            const date=anjDate(r[cD],cS>=0?r[cS]:"",cJ>=0?r[cJ]:"");if(!date)return;
            const resp=cR>=0?String(r[cR]||"").trim():"";
            const cle=anjCle(nom,club);
            if(A.lignes.some(l=>l.cle===cle&&l.date===date)){deja++;return}
            A.lignes.push({id:Date.now()+"_"+Math.random().toString(36).slice(2,7),cle,nom,club,clubTxt,date,resp,matricule:cM>=0?String(r[cM]||"").trim():"",nb:cNb>=0?String(r[cNb]||""):"",type:cT>=0?String(r[cT]||""):"",remarque:cX>cJ?String(r[cX]||"").trim():"",statut:"a_traiter",feuille:sn,fichier:f.name,importe:new Date().toISOString()});
            ajout++;n++;nouveaux.add(cle);
            if(cM>=0&&String(r[cM]||"").trim()){const pr=otNorm(nom).split(/\s+/)[0];const ag=otMatchAgent(nom)||(DATA.team||[]).find(t=>t.club===club&&otNorm(t.name).split(/\s+/)[0]===pr);if(ag&&!ag.matricule){ag.matricule=String(r[cM]).trim();matr++}}
          });
          bilan.push(f.name+" · "+sn+" : "+n+" ANJ de tes clubs");
        }
      }catch(e){bilan.push(f.name+" : ⚠ "+e.message)}
    }
    A.lignes.sort((x,y)=>y.date.localeCompare(x.date));
    A.imports.unshift({date:new Date().toISOString(),fichiers:files.map(f=>f.name),ajout});A.imports=A.imports.slice(0,20);
    if(ajout)addNotification("🚫 ANJ : "+ajout+" absence(s) non justifiée(s) à traiter",[...nouveaux].map(k=>{const l=A.lignes.find(x=>x.cle===k);return l.nom+" ("+otKP(l.club)+")"}).slice(0,6).join(", "),"urgent");
    logChange("Import ANJ : "+ajout+" nouvelle(s), "+deja+" déjà connue(s)");
    saveData();activeTab="anj";render();
    showModal(`<div class="form-title">🚫 Import ANJ</div><div style="font-size:13px;line-height:1.8">${bilan.map(b=>"<div>"+otEsc(b)+"</div>").join("")}<div><strong>${ajout}</strong> nouvelle(s) ANJ, ${deja} déjà importée(s), ${autres} ligne(s) d'autres clubs ignorée(s).${matr?` ${matr} matricule(s) ajouté(s) aux dossiers salariés.`:""}</div></div><div class="form-actions"><button class="form-submit" onclick="closeModal()">OK</button></div>`);
  },true);
};

// Regroupe par agent : une fiche disciplinaire reprend toutes ses ANJ non traitées
function anjGroupes(tout){
  const A=anjData();const g={};
  A.lignes.filter(l=>tout||l.statut==="a_traiter").forEach(l=>{(g[l.cle]=g[l.cle]||{cle:l.cle,nom:l.nom,club:l.club,lignes:[]}).lignes.push(l)});
  return Object.values(g).map(x=>{x.lignes.sort((a,b)=>a.date.localeCompare(b.date));x.der=x.lignes[x.lignes.length-1].date;return x}).sort((a,b)=>b.der.localeCompare(a.der));
}
function anjFrJour(d){const j=new Date(d+"T12:00:00").getDay();return ANJ_JOURS[(j+6)%7]+" "+otFr(d)}

// Valeurs pré-remplies de la fiche (modifiables avant de télécharger)
function anjPrefill(cle,ids){
  const A=anjData();const L=A.lignes.filter(l=>l.cle===cle&&(!ids||ids.includes(l.id))).sort((a,b)=>a.date.localeCompare(b.date));const l0=L[0];
  const pr=otNorm(l0.nom).split(/\s+/)[0];const ag=otMatchAgent(l0.nom)||(DATA.team||[]).find(t=>t.club===l0.club&&otNorm(t.name).split(/\s+/)[0]===pr);const nomComplet=l0.nom.trim();
  const p=nomComplet.split(/\s+/);const prenom=p[0]||"",nom=p.slice(1).join(" ");
  const role=ag?String(ag.role||""):"";
  const contrat=(ag&&ag.contrat)||(/cdd/i.test(role)?"CDD":/cdi/i.test(role)?"CDI":"");
  const hm=(ag&&ag.heures?String(ag.heures)+"h":role).match(/(\d+(?:[.,]\d+)?)\s*h/i);const heures=hm?hm[1].replace(".",",")+" h":"";
  const dates=L.map(l=>otFr(l.date));
  return {ids:L.map(l=>l.id),nom,prenom,club:otKP(l0.club),agentId:ag?ag.id:null,poste:(ag&&ag.poste)||"Agent d'accueil",embauche:ag&&ag.embauche?otFr(ag.embauche):"",contrat,heures,
    dates:"Absence non justifiée : "+dates.join(", "),enPoste:"NON",
    constate:"Absence non justifiée (aucun justificatif transmis)",
    parQui:"Laurent Virama, Cluster Manager, responsable hiérarchique",
    faits:(L.length>1?"Le salarié ne s'est pas présenté à son poste aux dates suivantes, sans justificatif : ":"Le salarié ne s'est pas présenté à son poste le ")+L.map(l=>anjFrJour(l.date)).join(", ")+".",
    impacts:"",preuves:{cerfa:false,video:false,photos:false,pointage:false}};
}

window.anjFiche=function(cle){
  const v=anjPrefill(cle);window._anjFiche={cle,v};
  const ch=(k,lab,long)=>`<div class="form-group"><label class="form-label">${lab}</label>${long?`<textarea class="form-textarea" id="anj_${k}" rows="3">${otEsc(v[k])}</textarea>`:`<input class="form-input" id="anj_${k}" value="${otEsc(v[k])}"${k==="embauche"?' placeholder="jj/mm/aaaa"':""}>`}</div>`;
  const L=anjData().lignes.filter(l=>v.ids.includes(l.id));
  showModal(`<div class="form-title">📄 Fiche disciplinaire — ${otEsc(v.prenom+" "+v.nom)}</div>
    <div style="font-size:12px;color:#6B7280;margin-bottom:10px">La fiche officielle reste telle quelle : seules les lignes ci-dessous sont écrites dessus. Vérifie avant de télécharger.</div>
    <div style="font-size:12px;margin-bottom:10px">${L.map(l=>`<label style="display:block"><input type="checkbox" class="anjSel" value="${l.id}" checked onchange="anjMajDates()"> ${otEsc(anjFrJour(l.date))}${l.remarque?" — "+otEsc(l.remarque):""}</label>`).join("")}</div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 12px">${ch("nom","Nom")}${ch("prenom","Prénom")}${ch("club","Club")}${ch("poste","Poste")}${ch("embauche","Date d'embauche")}${ch("contrat","Nature du contrat (CDI, CDD)")}${ch("heures","Nombre d'heures / sem")}${ch("enPoste","En poste au moment des faits ?")}</div>
    ${ch("dates","Date des faits")}${ch("constate","Comment cela a-t-il été constaté ?")}${ch("parQui","Par qui ?")}${ch("faits","Faits",true)}${ch("impacts","Impacts sur le club")}
    <div class="form-group"><label class="form-label">Preuve PJ</label>${[["cerfa","Cerfa"],["video","Capture vidéo"],["photos","Photos"],["pointage","Capture pointage"]].map(([k,t])=>`<label style="margin-right:14px;font-size:13px"><input type="checkbox" id="anj_p_${k}"> ${t}</label>`).join("")}</div>
    ${v.agentId?`<label style="display:block;font-size:12px;margin-bottom:8px"><input type="checkbox" id="anj_save" checked> Enregistrer poste, date d'embauche, contrat et heures dans le dossier salarié</label>`:""}<div class="form-actions"><button class="btn-secondary" onclick="closeModal()">Annuler</button><button class="btn-secondary" onclick="anjGenerer(false)">⬇ Télécharger</button><button class="form-submit" onclick="anjGenerer(true)">🖨 Imprimer</button></div>`);
};
window.anjMajDates=function(){
  const F=window._anjFiche;if(!F)return;const ids=[...document.querySelectorAll(".anjSel:checked")].map(x=>x.value);if(!ids.length)return;
  const v=anjPrefill(F.cle,ids);["dates","faits"].forEach(k=>{const e=document.getElementById("anj_"+k);if(e)e.value=v[k]});
};

// Écriture sur la fiche PDF officielle (pdf-lib), aux emplacements des pointillés
const ANJ_POS={nom:[111,209],prenom:[119,230],club:[112,250],poste:[122,271],embauche:[169,291],contrat:[229,312],heures:[187,332],dates:[142,399],enPoste:[345,421],constate:[234,444,[466,488]],parQui:[316,511,[533]],faits:[101,556,[578,601,623,646,668,691]],impacts:[165,713]};
function anjTxt(s){return String(s||"").replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/ /g," ").replace(/[^\x20-\x7E -ÿ–—…€]/g,c=>c.normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^\x20-\x7E]/g,""))}
window.anjGenerer=async function(imprimer){
  const F=window._anjFiche;if(!F)return;
  const v={};Object.keys(ANJ_POS).forEach(k=>{const e=document.getElementById("anj_"+k);v[k]=e?e.value:""});
  const pv={};["cerfa","video","photos","pointage"].forEach(k=>{pv[k]=!!(document.getElementById("anj_p_"+k)||{}).checked});
  const ids=[...document.querySelectorAll(".anjSel:checked")].map(x=>x.value);
  const ok=await otLoadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js",()=>!!window.PDFLib);
  if(!ok){alert("Impossible de charger l'outil PDF (connexion ?)");return}
  let bytes;try{const r=await fetch("fiche_disciplinaire.pdf");if(!r.ok)throw 0;bytes=await r.arrayBuffer()}catch(e){alert("Fiche disciplinaire introuvable");return}
  const {PDFDocument,StandardFonts,rgb}=PDFLib;
  const doc=await PDFDocument.load(bytes);const font=await doc.embedFont(StandardFonts.Helvetica);const p=doc.getPages()[0];const H=p.getHeight();
  const ecrire=(t,x,top,size)=>{t=anjTxt(t);if(t)p.drawText(t,{x,y:H-(top+3),size,font,color:rgb(0,0,0)})};
  const coupe=(t,x0,premiere,suite)=>{ // remplit la ligne puis les lignes de pointillés suivantes
    const mots=anjTxt(t).split(/\s+/).filter(Boolean);const lignes=[[premiere,x0],...(suite||[]).map(y=>[y,75])];let i=0;
    lignes.forEach(([top,x])=>{let l="";while(i<mots.length){const essai=l?l+" "+mots[i]:mots[i];if(font.widthOfTextAtSize(essai,10.5)>478-x&&l)break;l=essai;i++}if(l)ecrire(l,x,top,10.5)});
    if(i<mots.length){const [top,x]=lignes[lignes.length-1];/* reste : police réduite sur la dernière ligne */}
  };
  Object.entries(ANJ_POS).forEach(([k,pos])=>{
    const t=v[k];if(!t)return;const [x,top,suite]=pos;
    if(suite){coupe(t,x,top,suite);return}
    let size=10.5;while(size>6.5&&font.widthOfTextAtSize(anjTxt(t),size)>480-x)size-=0.5;ecrire(t,x,top,size);
  });
  const CB={cerfa:89,video:171,photos:288,pointage:374};Object.entries(pv).forEach(([k,on])=>{if(on)p.drawText("X",{x:CB[k]+2,y:H-767,size:10,font,color:rgb(0,0,0)})});
  const out=await doc.save();const blob=new Blob([out],{type:"application/pdf"});const url=URL.createObjectURL(blob);
  const nomFichier=("Fiche disciplinaire ANJ "+v.prenom+" "+v.nom).replace(/[^\p{L}\p{N} ._-]/gu,"").replace(/\s+/g," ").trim()+".pdf";
  if(imprimer){const w=window.open(url,"_blank");if(!w){const a=document.createElement("a");a.href=url;a.download=nomFichier;a.click()}}
  else{const a=document.createElement("a");a.href=url;a.download=nomFichier;document.body.appendChild(a);a.click();a.remove()}
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  try{const F2=window._anjFiche;const sv=document.getElementById("anj_save");const ag=F2&&F2.v.agentId?(DATA.team||[]).find(x=>x.id===F2.v.agentId):null;
    if(ag&&sv&&sv.checked){if(v.poste)ag.poste=v.poste;const m=String(v.embauche||"").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);if(m)ag.embauche=m[3]+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");if(/^(CDI|CDD)$/i.test(v.contrat.trim()))ag.contrat=v.contrat.trim().toUpperCase();const h=String(v.heures).match(/(\d+(?:[.,]\d+)?)/);if(h)ag.heures=h[1].replace(",",".")}}catch(e){}
  const A=anjData();const t=new Date().toISOString();
  A.lignes.forEach(l=>{if(ids.includes(l.id)){l.statut="fiche";l.ficheLe=t}});
  logChange("Fiche disciplinaire ANJ : "+v.prenom+" "+v.nom+" ("+ids.length+" date(s))");
  saveData();closeModal();render();
};
window.anjStatut=function(id,st){const l=anjData().lignes.find(x=>x.id===id);if(!l)return;l.statut=st;if(st==="a_traiter")delete l.ficheLe;saveData();render()};
window.anjSansSuite=function(cle){if(!confirm("Classer sans suite toutes les ANJ en attente de cet agent ?"))return;anjData().lignes.forEach(l=>{if(l.cle===cle&&l.statut==="a_traiter")l.statut="sans_suite"});saveData();render()};
window.anjToutVoir=function(v){window._anjTout=v;render()};

function anjRender(){
  const A=anjData();const G=anjGroupes(false);const tout=!!window._anjTout;
  const fc=typeof selectedClub!=="undefined"&&selectedClub!=="all"?selectedClub:null;
  const ok=x=>!fc||x.club===fc;
  const entete=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">🚫 ANJ — absences non justifiées</span><button class="btn-add" onclick="anjImport()">📥 Importer le fichier ANJ (Excel)</button></div>
    <div style="padding:10px 20px;font-size:12px;color:#6B7280">Importe le fichier ANJ de la région (toutes les feuilles : octobre, novembre…). Seules les ANJ de tes clubs sont gardées, sans doublon. Pour chaque agent, « Fiche disciplinaire » remplit la fiche officielle (nom, club, dates, absent au poste) : tu vérifies, puis tu télécharges ou imprimes.${A.imports.length?` Dernier import : ${fmtDate(A.imports[0].date)} (${otEsc(A.imports[0].fichiers.join(", "))}).`:""}</div></div>`;
  const cartes=G.filter(ok).map(g=>{const autreResp=g.lignes.filter(l=>l.resp&&!/virama/i.test(l.resp));
    return `<div class="panel-row" style="align-items:flex-start;gap:10px;flex-wrap:wrap"><div class="row-left" style="align-items:flex-start"><div class="dot" style="background:#DC2626;margin-top:6px"></div><div><div class="row-name">${otEsc(g.nom)} · ${otEsc(otKP(g.club))}</div>
      <div class="row-sub">${g.lignes.length} ANJ : ${g.lignes.map(l=>otEsc(anjFrJour(l.date))).join(", ")}</div>
      ${g.lignes.some(l=>l.remarque)?`<div class="row-sub" style="color:#C2410C">${g.lignes.filter(l=>l.remarque).map(l=>otEsc(otFr(l.date).slice(0,5)+" : "+l.remarque)).join(" · ")}</div>`:""}
      ${autreResp.length?`<div class="row-sub" style="color:#6B7280">Responsable indiqué dans le fichier : ${otEsc([...new Set(autreResp.map(l=>l.resp))].join(", "))}</div>`:""}</div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="form-submit" style="padding:6px 12px;font-size:12px" onclick="anjFiche('${g.cle.replace(/'/g,"\\'")}')">📄 Fiche disciplinaire</button><button class="btn-secondary" style="font-size:12px" onclick="anjSansSuite('${g.cle.replace(/'/g,"\\'")}')">Sans suite</button></div></div>`}).join("");
  const aTraiter=`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">À traiter (${G.filter(ok).length} agent(s))</span></div>${cartes||'<div class="empty-state" style="padding:16px">Aucune ANJ en attente</div>'}</div>`;
  const hist=A.lignes.filter(l=>l.statut!=="a_traiter"&&ok(l));
  const lib={fiche:"Fiche faite",sans_suite:"Sans suite"};
  const histo=`<div class="panel"><div class="panel-header"><span class="panel-title">Traitées (${hist.length})</span><label style="font-size:12px"><input type="checkbox" ${tout?"checked":""} onchange="anjToutVoir(this.checked)"> Afficher</label></div>
    ${tout&&hist.length?`<div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Date</th><th>Agent</th><th>Club</th><th>Statut</th><th></th></tr></thead><tbody>${hist.map(l=>`<tr><td>${otFr(l.date)}</td><td>${otEsc(l.nom)}</td><td>${otEsc(otKP(l.club))}</td><td>${lib[l.statut]||l.statut}${l.ficheLe?" le "+otFr(l.ficheLe.slice(0,10)):""}</td><td><button class="btn-secondary" style="font-size:11px" onclick="anjStatut('${l.id}','a_traiter')">↺ Remettre à traiter</button></td></tr>`).join("")}</tbody></table></div>`:""}</div>`;
  return entete+aTraiter+histo;
}
window.OUTILS_TABS=window.OUTILS_TABS||{};window.OUTILS_TABS.anj=anjRender;
if(typeof otBadge==="function"){const _anjBadge=otBadge;otBadge=function(id){if(id==="anj"){try{const n=anjGroupes(false).length;return n?`<span class="tab-badge" style="background:#DC2626">${n}</span>`:""}catch(e){return ""}}return _anjBadge(id)}}

// ═══════════════════════════════════════════════════════════════════════
// MEMBER HAPPINESS → ÉQUIPES : feuille de route à imprimer et mail bienveillant par club
// Textes rédigés sans IA (gratuit). Jamais de nom d'agent, jamais d'avis négatif cité.
// ═══════════════════════════════════════════════════════════════════════
const MO_JOURS=28; // on regarde les avis des 4 semaines qui précèdent le rapport
const MO_THEMES={
  STAFF:{titre:"Présence et accueil",fort:"votre accueil",constat:"notre présence en salle et les échanges avec les adhérents",
    actions:c=>["Aller saluer les adhérents en salle"+(c.peakPM?", surtout entre "+c.peakPM.replace("-"," et "):""),"À chaque shift, proposer son aide à au moins un adhérent que l'on ne connaît pas"]},
  HYGIENE:{titre:"Propreté",fort:"la propreté du club",constat:"la propreté du club",
    actions:()=>["Faire un tour des vestiaires et des sanitaires à chaque shift, et remettre papier et savon si besoin","Rappeler avec le sourire la serviette et le nettoyage des machines après usage"]},
  EQUIPMENT:{titre:"Équipement",fort:"les équipements",constat:"le suivi du matériel",
    actions:()=>["Faire un tour des machines en début de shift et signaler toute panne sur Orange Connect","Inviter les adhérents à ranger leur matériel après usage"]},
  CROWDEDNESS:{titre:"Affluence",fort:"le confort d'entraînement",constat:"l'accueil aux heures chargées",
    actions:c=>["Rester visible en salle pendant les heures de pointe"+(c.peakPM?" ("+c.peakPM+")":""),"Conseiller les heures plus calmes aux adhérents qui cherchent de la place"]},
  ATMOSPHERE:{titre:"Ambiance",fort:"l'ambiance du club",constat:"l'ambiance et le confort de la salle",
    actions:()=>["Vérifier la musique, la température et l'éclairage en début de shift","Prendre un moment pour mettre à l'aise les nouveaux adhérents"]},
  WORKOUT:{titre:"Entraînement",fort:"la qualité de l'entraînement",constat:"l'accompagnement des adhérents dans leur entraînement",
    actions:()=>["Orienter les adhérents qui débutent vers l'application et les coachs du club","Demander à un adhérent où il en est de son objectif"]}
};
const MO_OUVERTURES=["J'espère que vous allez bien. Avant tout, merci pour le travail que vous faites au club au quotidien.","J'espère que vous allez bien. Je prends un moment pour vous remercier de votre engagement auprès de nos adhérents.","J'espère que tout le monde va bien. Merci à chacun de vous pour l'énergie que vous mettez dans le club."];
const MO_FERMETURES=["Je sais que je peux compter sur vous. Si quelque chose vous bloque ou si vous avez une idée, dites-le-moi : on cherchera la solution ensemble.","Chaque sourire et chaque échange compte pour nos adhérents. Vos idées sont les bienvenues, et je suis là si vous avez besoin de moi.","On avance ensemble, étape par étape. N'hésitez pas à me dire ce qui vous aiderait au quotidien."];

function moRapport(){const mh=otMH();const ks=Object.keys(mh.rapports).sort();const cle=mh.courant&&mh.rapports[mh.courant]?mh.courant:ks[ks.length-1];return cle?{cle,rap:mh.rapports[cle]}:null}
function moAvis(club,cle){
  const debut=otAddDays(cle,-MO_JOURS),vus={},out=[];
  Object.values(otMH().rapports).forEach(r=>(r.avis||[]).forEach(a=>{
    if(a.club!==club||a.date<debut||a.date>cle)return;
    const k=[a.date,a.cat,a.note,a.commentaire].join("|");if(vus[k])return;vus[k]=1;out.push(a)}));
  return out.sort((x,y)=>y.date.localeCompare(x.date));
}
function moAnalyse(club){
  const x=moRapport();if(!x)return null;const {cle,rap}=x;
  const c=(DATA.clubs||[]).find(k=>k.name===club)||{name:club};const s=rap.clubs.find(k=>k.club===club);
  const n=s?s.mois.length-1:-1;const score=n>=0?s.mois[n]:null,avant=n>0?s.mois[n-1]:null;
  const nom=i=>["janvier","février","mars","avril","mai","juin","juillet","août","septembre","octobre","novembre","décembre"][OT_MOIS_EN.indexOf(rap.mois[i])]||"";
  const avis=moAvis(club,cle);const par={};avis.forEach(a=>(par[a.cat]=par[a.cat]||[]).push(a.note));
  const cats=Object.keys(par).filter(k=>MO_THEMES[k]);
  const bas=k=>par[k].filter(v=>v<=3).length,moy=k=>par[k].reduce((p,v)=>p+v,0)/par[k].length;
  const reelles=cats.filter(k=>bas(k)>0).sort((a,b)=>bas(b)-bas(a)||moy(a)-moy(b)).slice(0,2);
  const forts=cats.filter(k=>k!=="CROWDEDNESS"&&par[k].length>=2&&bas(k)===0&&moy(k)>=4.5);
  const citations=[...new Set(avis.filter(a=>a.note===5&&a.cat!=="CROWDEDNESS"&&a.commentaire.trim().length>=8).map(a=>a.commentaire.trim()))].slice(0,3);
  const d=score!=null&&avant!=null?Math.round((score-avant)*100)/100:null;
  return {c,club,cle,score,avant,d,mois:nom(n),moisAvant:nom(n-1),priorites:reelles.length?reelles:["STAFF","HYGIENE"],reelles:reelles.length>0,forts,citations,
    objectif:score!=null?Math.min(5,Math.max(4,Math.round((score+0.1)*20)/20)).toFixed(2):""};
}
const moN=v=>Number(v).toFixed(2).replace(".",",");
function moPhraseScore(a){
  if(a.score==null)return "Je n'ai pas encore de score pour le club ce mois-ci, mais chaque retour d'adhérent compte.";
  const base="Le score Member Happiness du club est de "+moN(a.score)+"/5 en "+a.mois+" (relevé du "+otFr(a.cle)+")";
  if(a.d==null)return base+".";
  if(a.d>=0.05)return base+", contre "+moN(a.avant)+" en "+a.moisAvant+". Bravo, c'est une belle progression et elle vient de vous.";
  if(a.d<=-0.05)return base+", contre "+moN(a.avant)+" en "+a.moisAvant+". C'est un peu moins bien, et c'est rattrapable : on sait déjà sur quoi avancer.";
  return base+", stable par rapport à "+a.moisAvant+". C'est une bonne base pour aller plus loin.";
}
function moMail(club,v){
  const a=moAnalyse(club);if(!a)return null;v=v||0;
  const L=["Bonjour à tous,","",MO_OUVERTURES[v%MO_OUVERTURES.length],"",moPhraseScore(a)];
  if(a.forts.length)L.push("","Nos adhérents apprécient "+a.forts.map(k=>MO_THEMES[k].fort).join(" et ")+"."); 
  if(a.citations.length)L.push("","Ce que nos adhérents nous écrivent :",...a.citations.slice(0,2).map(t=>"« "+t+" »"));
  if(a.reelles)L.push("","D'après les derniers avis, on peut encore progresser sur "+a.priorites.map(k=>MO_THEMES[k].constat).join(" et sur ")+".","","Ce que je vous propose :");
  else L.push("","Pour garder cette dynamique, je vous propose :");
  a.priorites.forEach(k=>MO_THEMES[k].actions(a.c).forEach(t=>L.push("- "+t)));
  if(a.objectif)L.push("","Notre objectif commun : "+moN(a.objectif)+"/5 le mois prochain.");
  L.push("",MO_FERMETURES[v%MO_FERMETURES.length],"","Merci à tous et bon courage,","","Laurent Virama","Cluster Manager");
  return {sujet:otKP(club)+" — Merci à l'équipe et nos objectifs Member Happiness",corps:L.join("\n")};
}
function moFeuille(club){
  const a=moAnalyse(club);if(!a)return null;
  return {club,date:a.cle,score:a.score,avant:a.avant,mois:a.mois,moisAvant:a.moisAvant,d:a.d,objectif:a.objectif,
    forts:[...a.forts.map(k=>"Les adhérents apprécient "+MO_THEMES[k].fort),...a.citations.map(t=>"« "+t+" »")].slice(0,4),
    actions:a.priorites.flatMap(k=>MO_THEMES[k].actions(a.c).map(t=>MO_THEMES[k].titre+" : "+t)),
    mot:"Merci pour votre engagement. Chaque sourire et chaque échange compte : on avance ensemble, et je suis là si vous avez besoin de moi."};
}
function moPageHTML(f){
  const sc=v=>v==null?"—":moN(v);const ev=f.d==null?"":f.d>=0.05?"▲ en progrès":f.d<=-0.05?"À reconquérir ensemble":"Stable";
  return `<section><header><div class="s">Feuille de route de l'équipe</div><h1>${otEsc(otKP(f.club))}</h1><div class="d">Member Happiness, rapport du ${otFr(f.date)}</div></header>
  <div class="k"><div><span>Score ${otEsc(f.mois)}</span><b>${sc(f.score)}</b><i>${ev}</i></div><div><span>${otEsc(f.moisAvant||"Mois précédent")}</span><b>${sc(f.avant)}</b></div><div class="o"><span>Notre objectif</span><b>${otEsc(String(f.objectif||"—").replace(".",","))}</b><i>le mois prochain</i></div></div>
  ${f.forts.length?`<h2>Ce que nos adhérents apprécient</h2><ul>${f.forts.map(t=>`<li>${otEsc(t)}</li>`).join("")}</ul>`:""}
  <h2>Ce qu'on fait ensemble à chaque shift</h2><ul class="c">${f.actions.map(t=>`<li>${otEsc(t)}</li>`).join("")}</ul>
  <h2>Nos idées pour le club</h2><div class="l"></div><div class="l"></div><div class="l"></div>
  ${f.mot?`<p class="m">${otEsc(f.mot)}</p>`:""}<p class="g">Laurent Virama, Cluster Manager</p></section>`;
}
const MO_CSS="@page{size:A4;margin:14mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}body{font-family:Arial,sans-serif;font-size:12pt;line-height:1.4;color:#111;margin:0}section{page-break-after:always;max-width:182mm;margin:0 auto}section:last-child{page-break-after:auto}header{background:#FE7F00;color:#111;padding:14px 18px;border-radius:8px}h1{font-size:22pt;margin:2px 0}.d,.s{font-size:11pt}h2{font-size:14pt;margin:20px 0 8px}.k{display:flex;gap:10px;margin-top:14px}.k div{flex:1;border:1px solid #bbb;border-radius:8px;padding:10px 12px}.k span,.k i{display:block;font-size:10.5pt;font-style:normal}.k b{font-size:22pt}.k .o{border:2px solid #FE7F00}ul{margin:0;padding-left:20px}li{margin:5px 0}ul.c{list-style:none;padding:0}ul.c li{position:relative;padding-left:28px;margin:9px 0}ul.c li:before{content:'';position:absolute;left:0;top:2px;width:15px;height:15px;border:1.5px solid #111;border-radius:3px}.l{border-bottom:1px solid #999;height:26px}.m{margin:22px 0 4px;font-weight:bold}.g{margin:0}";
function moImprimer(fs){
  fs=fs.filter(Boolean);if(!fs.length){showToast("Importe d'abord un rapport Member Happiness");return}
  const w=window.open("","_blank");if(!w){showToast("⚠ Autorise les fenêtres pour imprimer");return}
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${otEsc(fs.length>1?"Feuilles de route Member Happiness":"Feuille de route "+otKP(fs[0].club))}</title><style>${MO_CSS}</style></head><body>${fs.map(moPageHTML).join("")}<script>window.onload=()=>window.print()<\/script></body></html>`);w.document.close();
}
window.moToutImprimer=function(){moImprimer((DATA.clubs||[]).map(c=>moFeuille(c.name)))};
window.moOuvrirFeuille=function(i){
  const c=(DATA.clubs||[])[i];const f=c&&moFeuille(c.name);if(!f)return;window._moF=f;
  const z=(id,l,v,h)=>`<div class="form-group"><label class="form-label" for="${id}">${l}</label><textarea class="form-textarea" id="${id}" style="min-height:${h}px">${otEsc(v)}</textarea></div>`;
  showModal(`<div class="form-title">🖨 Feuille de route — ${otEsc(otKP(c.name))}</div>
    ${z("moForts","Points forts (une ligne par point)",f.forts.join("\n"),80)}${z("moActions","Actions de l'équipe (une ligne par action)",f.actions.join("\n"),140)}
    <div class="form-group"><label class="form-label" for="moObj">Objectif du mois prochain (sur 5)</label><input class="form-input" id="moObj" inputmode="decimal" value="${otEsc(String(f.objectif).replace(".",","))}"></div>
    ${z("moMot","Ton mot pour l'équipe",f.mot,70)}
    <div class="form-actions"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="form-submit" onclick="moImprimerModif()">🖨 Imprimer / PDF</button></div>`);
};
window.moImprimerModif=function(){
  const v=id=>document.getElementById(id).value,l=id=>v(id).split("\n").map(x=>x.trim()).filter(Boolean);
  moImprimer([{...window._moF,forts:l("moForts"),actions:l("moActions"),objectif:v("moObj").trim(),mot:v("moMot").trim()}]);
};
window.moOuvrirMail=function(i,v){
  const c=(DATA.clubs||[])[i];const m=c&&moMail(c.name,v||0);if(!m)return;const mh=otMH();const dest=(mh.mailsEquipe||{})[c.name]||"";
  showModal(`<div class="form-title">✉ Mail à l'équipe — ${otEsc(otKP(c.name))}</div>
    <div class="form-group"><label class="form-label" for="moDest">Adresses de l'équipe, séparées par des virgules (gardées pour ce club, envoyées en copie cachée)</label><input class="form-input" id="moDest" value="${otEsc(dest)}" onchange="moDest(${i},this.value)"></div>
    <div class="form-group"><label class="form-label" for="moSujet">Objet</label><input class="form-input" id="moSujet" value="${otEsc(m.sujet)}"></div>
    <div class="form-group"><label class="form-label" for="moCorps">Message (modifiable)</label><textarea class="form-textarea" id="moCorps" style="min-height:300px">${otEsc(m.corps)}</textarea></div>
    <div class="form-actions" style="flex-wrap:wrap"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="btn-secondary" onclick="moOuvrirMail(${i},${(v||0)+1})">🔄 Autre formulation</button><button class="btn-secondary" onclick="otCopy(document.getElementById('moSujet').value+'\\n\\n'+document.getElementById('moCorps').value)">📋 Copier</button><button class="form-submit" onclick="moEnvoyer()">Ouvrir dans la messagerie</button></div>`);
};
window.moDest=function(i,v){const c=(DATA.clubs||[])[i];if(!c)return;const mh=otMH();mh.mailsEquipe=mh.mailsEquipe||{};mh.mailsEquipe[c.name]=v.trim();saveData()};
window.moEnvoyer=function(){
  const g=id=>document.getElementById(id).value;const d=g("moDest").split(/[,;\s]+/).filter(Boolean).map(encodeURIComponent).join(",");
  window.location.href="mailto:?"+(d?"bcc="+d+"&":"")+"subject="+encodeURIComponent(g("moSujet"))+"&body="+encodeURIComponent(g("moCorps").replace(/\r?\n/g,"\r\n"));
};
function moRender(){
  const x=moRapport();if(!x)return "";
  return `<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">💪 Motiver les équipes</span><button class="btn-secondary" onclick="moToutImprimer()">🖨 Toutes les feuilles</button></div>
  <div style="padding:6px 20px 12px">${(DATA.clubs||[]).map((c,i)=>{const a=moAnalyse(c.name);return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid #E5E7EB"><div><strong>${otEsc(otKP(c.name))}</strong><div style="font-size:12px;color:#6B7280">${a.score!=null?moN(a.score)+" en "+a.mois+" · ":""}${a.reelles?"À travailler : ":"À entretenir : "}${a.priorites.map(k=>MO_THEMES[k].titre.toLowerCase()).join(", ")}</div></div><div style="display:flex;gap:6px"><button class="btn-secondary" onclick="moOuvrirFeuille(${i})">🖨 Feuille de route</button><button class="btn-add" onclick="moOuvrirMail(${i})">✉ Mail</button></div></div>`}).join("")}
  <div style="font-size:12px;color:#6B7280;margin-top:8px">D'après le rapport du ${otFr(x.cle)} et les avis des 4 semaines précédentes. Aucun nom d'agent ni avis négatif n'est cité. Relis et ajuste avant d'imprimer ou d'envoyer.</div></div></div>`;
}

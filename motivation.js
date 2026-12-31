// ═══════════════════════════════════════════════════════════════════════
// MEMBER HAPPINESS → ÉQUIPES : feuille de route à imprimer et mail bienveillant par club
// Textes rédigés sans IA (gratuit). Jamais de nom d'agent, jamais d'avis négatif cité (reformulé en positif).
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
  <div style="padding:6px 20px 12px">${(DATA.clubs||[]).map((c,i)=>{const a=moAnalyse(c.name);return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid #E5E7EB"><div><strong>${otEsc(otKP(c.name))}</strong><div style="font-size:12px;color:#6B7280">${a.score!=null?moN(a.score)+" en "+a.mois+" · ":""}${a.reelles?"À travailler : ":"À entretenir : "}${a.priorites.map(k=>MO_THEMES[k].titre.toLowerCase()).join(", ")}</div></div><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn-secondary" onclick="moOuvrirPartage(${i})">📤 Bilan à partager</button><button class="btn-secondary" onclick="moOuvrirFeuille(${i})">🖨 Feuille de route</button><button class="btn-add" onclick="moOuvrirMail(${i})">✉ Mail</button></div></div>`}).join("")}
  <div style="font-size:12px;color:#6B7280;margin-top:8px">D'après le rapport du ${otFr(x.cle)} et les avis des 4 semaines précédentes. Aucun nom d'agent ni avis négatif n'est cité : les points à améliorer sont dits positivement. Relis et ajuste avant d'imprimer ou d'envoyer.</div></div></div>`;
}

// ─── Bilan d'équipe à partager (PDF ou image, une page) : les points du rapport importé, pour un seul club ───
const MO_MAX_PLUS=4,MO_MAX_PISTES=6;
// Avis à 3/5 ou moins → la même idée, dite positivement (les mots exacts ne sortent pas du dashboard)
const MO_REFORM=[
  ["*",/serviette/,"La serviette utilisée par tous les adhérents"],["*",/essuie|essais? mains?|papiers? .*(sol|machine)/,"Des essuie-mains jetés après usage"],
  ["HYGIENE",/(pas|manque|plus) de papier/,"Du papier toujours disponible dans les sanitaires"],["HYGIENE",/savon|produit/,"Du savon toujours disponible dans les sanitaires"],
  ["HYGIENE",/douche|siphon/,"Des douches plus propres"],["HYGIENE",/^(?!.*papier).*(toilette|wc|sanitaire|urinoir)/,"Des toilettes plus propres"],["HYGIENE",/vestiaire/,"Des vestiaires plus propres"],["HYGIENE",/\bsol\b/,"Des sols plus propres"],
  ["EQUIPMENT",/panne|hors service|\bhs\b|cass|defect|entreten|abime|repar/,"Des machines en bon état, avec des pannes vite signalées"],["EQUIPMENT",/rang|poids/,"Du matériel mieux rangé après usage"],["EQUIPMENT",/douche/,"Des douches en bon état"],
  ["ATMOSPHERE",/musique|son\b|bruit/,"Une musique au bon volume"],["ATMOSPHERE",/chaud|froid|clim|chaleur|degre/,"Une température plus agréable en salle"],
  ["CROWDEDNESS",/monde|rempli|plein|gens|attente|etudiant/,"Un accueil attentif quand le club est chargé"],
  ["STAFF",/personne|personnel|vu|absent|inexistant|present|contact|crois/,"Une équipe encore plus visible en salle"]
];
function moReform(a){const t=otNorm(a.commentaire);return MO_REFORM.filter(x=>(x[0]==="*"||x[0]===a.cat)&&x[1].test(t)).map(x=>x[2])}
function moPoints(club){
  const x=moRapport();if(!x)return null;
  const utile=a=>{const t=otNorm(a.commentaire);return t.length>=4&&!/^r\W*a\W*s\W*$/.test(t)};
  const avis=moAvis(club,x.cle).filter(utile);
  const plus=avis.filter(a=>a.note===5).map(a=>({...a,ok:a.cat!=="CROWDEDNESS"&&a.commentaire.trim().length>=8}));
  let k=0;plus.forEach(a=>{if(a.ok&&++k>MO_MAX_PLUS)a.ok=false});
  const bas=avis.filter(a=>a.note<=3).map(a=>({...a,r:moReform(a)}));const nb={};bas.forEach(a=>a.r.forEach(t=>nb[t]=(nb[t]||0)+1));
  return {plus,bas,pistes:Object.keys(nb).sort((a,b)=>nb[b]-nb[a]).slice(0,MO_MAX_PISTES)};
}
window.moOuvrirPartage=function(i){
  const c=(DATA.clubs||[])[i];const a=c&&moAnalyse(c.name),p=c&&moPoints(c.name);if(!a||!p)return;window._moP={i,a,p};
  const liste=(l,g)=>l.length?l.map((q,k)=>`<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;padding:6px 0;cursor:pointer"><input type="checkbox" data-mo="${g}" value="${k}" ${q.ok?"checked":""} style="margin-top:3px"><span>${otEsc(q.commentaire)} <span style="color:#6B7280">(${otEsc(MO_THEMES[q.cat]?MO_THEMES[q.cat].titre:q.cat)}, ${q.note}/5)</span></span></label>`).join(""):'<div style="font-size:13px;color:#6B7280">Aucun commentaire sur les 4 dernières semaines</div>';
  const actions=a.priorites.flatMap(k=>MO_THEMES[k].actions(a.c)).join("\n");
  showModal(`<div class="form-title">📤 Bilan à partager — ${otEsc(otKP(c.name))}</div>
    <div class="form-group"><div class="form-label">Ce que nos adhérents apprécient (${MO_MAX_PLUS} maximum)</div>${liste(p.plus,"plus")}</div>
    <div class="form-group"><label class="form-label" for="moPPistes">Ce qu'on peut améliorer (une ligne par point, ${MO_MAX_PISTES} maximum)</label><textarea class="form-textarea" id="moPPistes" style="min-height:110px">${otEsc(p.pistes.join("\n"))}</textarea>
    ${p.bas.length?`<details style="font-size:12px;color:#6B7280;margin-top:6px"><summary style="cursor:pointer">Voir les avis d'origine, pour toi seulement (${p.bas.length})</summary>${p.bas.map(q=>`<div style="padding:4px 0">${q.note}/5, ${otEsc(MO_THEMES[q.cat]?MO_THEMES[q.cat].titre:q.cat)} : ${otEsc(q.commentaire)}${q.r.length?"":" <strong>(non repris, à ajouter si utile)</strong>"}</div>`).join("")}</details>`:""}</div>
    <div class="form-group"><label class="form-label" for="moPActions">Nos actions (une ligne par action)</label><textarea class="form-textarea" id="moPActions" style="min-height:110px">${otEsc(actions)}</textarea></div>
    <div class="form-group"><label class="form-label" for="moPMot">Ton mot pour l'équipe</label><textarea class="form-textarea" id="moPMot" style="min-height:80px">Merci à chacun de vous pour votre travail. Ces retours sont là pour nous aider à avancer, pas pour juger. Vos idées comptent : parlez-m'en !</textarea></div>
    <div class="form-actions" style="flex-wrap:wrap"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="btn-secondary" onclick="moPartager('jpg')">🖼 Image</button><button class="form-submit" onclick="moPartager('pdf')">📤 Partager le PDF</button></div>`);
};
function moBilanCanvas(d,e){
  const W=1240,H=1754,M=80,L=W-2*M,cv=document.createElement("canvas");cv.width=W;cv.height=H;const g=cv.getContext("2d");
  const F=(t,b)=>{g.font=(b?"bold ":"")+Math.round(t*e)+"px 'DM Sans',Arial,sans-serif"};
  const lignes=(t,l)=>{const o=[];let c="";String(t).split(/\s+/).forEach(m=>{const n=c?c+" "+m:m;if(g.measureText(n).width>l&&c){o.push(c);c=m}else c=n});if(c)o.push(c);return o};
  const boite=(x,y,w,h,r)=>{g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()};
  g.fillStyle="#fff";g.fillRect(0,0,W,H);g.textBaseline="alphabetic";
  g.fillStyle="#FE7F00";g.fillRect(0,0,W,190);g.fillStyle="#111";
  g.font="28px 'DM Sans',Arial,sans-serif";g.fillText("Nos résultats d'équipe",M,62);
  g.font="bold 54px 'DM Sans',Arial,sans-serif";g.fillText(otKP(d.club),M,120);
  g.font="26px 'DM Sans',Arial,sans-serif";g.fillText("Member Happiness, relevé du "+otFr(d.cle),M,160);
  let y=215;
  const cw=(L-40)/3;[["Score "+d.mois,d.score==null?"—":moN(d.score),d.d==null?"":d.d>=0.05?"En progrès, bravo !":d.d<=-0.05?"À reconquérir ensemble":"Stable"],[d.moisAvant||"Mois précédent",d.avant==null?"—":moN(d.avant),""],["Notre objectif",d.objectif?moN(d.objectif):"—","le mois prochain"]].forEach((k,i)=>{
    const x=M+i*(cw+20);boite(x,y,cw,150,14);g.lineWidth=i===2?4:2;g.strokeStyle=i===2?"#FE7F00":"#BBB";g.stroke();g.fillStyle="#111";
    g.font="24px 'DM Sans',Arial,sans-serif";g.fillText(k[0],x+20,y+36);g.font="bold 54px 'DM Sans',Arial,sans-serif";g.fillText(k[1],x+20,y+92);g.font="22px 'DM Sans',Arial,sans-serif";g.fillText(k[2],x+20,y+130)});
  y+=150;
  const titre=t=>{y+=54*e;F(32,true);g.fillStyle="#111";g.fillText(t,M,y);y+=10*e};
  // Courbe des mois
  const s=d.serie;if(s.length>1){
    titre("Notre évolution");const h=170*e,y0=y+34*e,mi=Math.min(...s.map(p=>p.v))-0.1,ma=Math.max(...s.map(p=>p.v))+0.05;
    const X=i=>M+30+i*(L-60)/(s.length-1),Y=v=>y0+h-(v-mi)/(ma-mi)*h;
    g.strokeStyle="#FE7F00";g.lineWidth=5;g.lineJoin="round";g.beginPath();s.forEach((p,i)=>i?g.lineTo(X(i),Y(p.v)):g.moveTo(X(i),Y(p.v)));g.stroke();
    g.textAlign="center";s.forEach((p,i)=>{g.fillStyle="#FE7F00";g.beginPath();g.arc(X(i),Y(p.v),8,0,7);g.fill();g.fillStyle="#111";F(21,i===s.length-1);const cr=(i===0||s[i-1].v>p.v)&&(i===s.length-1||s[i+1].v>p.v)&&s.length>1;g.fillText(moN(p.v),X(i),Y(p.v)+(cr?32*e:-16));F(21);g.fillText(p.m,X(i),y0+h+66*e)});g.textAlign="left";y=y0+h+70*e}
  const points=(l,puce)=>l.forEach(t=>{F(26);const ls=lignes(t,L-46);y+=14*e;ls.forEach((x,i)=>{y+=32*e;if(!i)puce(y);g.fillStyle="#111";F(26);g.fillText(x,M+46,y)})});
  if(d.plus.length){titre("Ce que nos adhérents apprécient");points(d.plus.map(t=>"« "+t+" »"),b=>{g.fillStyle="#FE7F00";g.beginPath();g.arc(M+16,b-9*e,8,0,7);g.fill()})}
  if(d.pistes.length){titre("Ce qu'on peut améliorer ensemble");points(d.pistes,b=>{g.strokeStyle="#111";g.lineWidth=3;g.beginPath();g.moveTo(M+8,b-9*e);g.lineTo(M+24,b-9*e);g.moveTo(M+17,b-16*e);g.lineTo(M+25,b-9*e);g.lineTo(M+17,b-2*e);g.stroke()})}
  if(d.actions.length){titre("Ce qu'on fait à chaque shift");points(d.actions,b=>{g.strokeStyle="#111";g.lineWidth=2.5;g.strokeRect(M+6,b-20*e,20*e,20*e)})}
  if(d.mot){y+=34*e;F(26,true);lignes(d.mot,L).forEach(x=>{y+=34*e;g.fillStyle="#111";g.fillText(x,M,y)})}
  y+=40*e;F(24);g.fillText("Laurent Virama, Cluster Manager",M,y);
  return {cv,y};
}
// PDF d'une page A4 contenant l'image : fabriqué ici, sans bibliothèque externe
function moPdf(jpeg,w,h){
  const enc=new TextEncoder(),parts=[],off=[];let n=0;const add=x=>{const b=typeof x==="string"?enc.encode(x):x;parts.push(b);n+=b.length};const obj=(i,t)=>{off[i]=n;add(i+" 0 obj\n"+t+"\nendobj\n")};
  add("%PDF-1.4\n");obj(1,"<</Type/Catalog/Pages 2 0 R>>");obj(2,"<</Type/Pages/Kids[3 0 R]/Count 1>>");
  obj(3,"<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I 4 0 R>>>>/Contents 5 0 R>>");
  off[4]=n;add(`4 0 obj\n<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpeg.length}>>\nstream\n`);add(jpeg);add("\nendstream\nendobj\n");
  const c="q 595.28 0 0 841.89 0 0 cm /I Do Q";obj(5,`<</Length ${c.length}>>\nstream\n${c}\nendstream`);
  const x=n;add("xref\n0 6\n0000000000 65535 f \n"+[1,2,3,4,5].map(i=>String(off[i]).padStart(10,"0")+" 00000 n \n").join("")+`trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts,{type:"application/pdf"});
}
window.moPartager=async function(type){
  const {a,p}=window._moP;const pris=g=>[...document.querySelectorAll('[data-mo="'+g+'"]:checked')].map(el=>p[g][+el.value].commentaire.trim());
  const plus=pris("plus"),pistes=document.getElementById("moPPistes").value.split("\n").map(x=>x.trim()).filter(Boolean);
  if(plus.length>MO_MAX_PLUS||pistes.length>MO_MAX_PISTES){showToast("Garde "+MO_MAX_PLUS+" points forts et "+MO_MAX_PISTES+" points à améliorer au maximum");return}
  const rap=moRapport().rap,s=rap.clubs.find(k=>k.club===a.club);
  const d={...a,plus,pistes,serie:s?s.mois.map((v,i)=>({v,m:OT_MOIS_FR[OT_MOIS_EN.indexOf(rap.mois[i])]||""})):[],actions:document.getElementById("moPActions").value.split("\n").map(x=>x.trim()).filter(Boolean),mot:document.getElementById("moPMot").value.trim()};
  let r;for(const e of [1.1,1,0.92,0.85]){r=moBilanCanvas(d,e);if(r.y<=1700)break}
  if(r.y>1700){showToast("⚠ Trop de texte pour une page : décoche un point ou raccourcis ton mot");return}
  const bin=atob(r.cv.toDataURL("image/jpeg",0.9).split(",")[1]);const jpeg=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)jpeg[i]=bin.charCodeAt(i);
  const blob=type==="pdf"?moPdf(jpeg,r.cv.width,r.cv.height):new Blob([jpeg],{type:"image/jpeg"});
  const nom=("Bilan equipe KP "+otKPnum(a.club)+" "+a.club+" "+a.cle).normalize("NFD").replace(/[\u0300-\u036f]/g,"")+"."+type;
  const f=new File([blob],nom,{type:blob.type});
  if(/iPhone|iPad|Android|Mobile/i.test(navigator.userAgent)&&navigator.canShare&&navigator.canShare({files:[f]})){try{await navigator.share({files:[f]});return}catch(err){if(err&&err.name==="AbortError")return}}
  const u=URL.createObjectURL(blob),l=document.createElement("a");l.href=u;l.download=nom;document.body.appendChild(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);showToast("✓ Bilan téléchargé, prêt à partager");
};

// ═══════════════════════════════════════════════════════════════════════
// POINT HEBDO : une page factuelle par semaine pour le BM (aucun nom d'agent, aucun motif d'absence)
// ═══════════════════════════════════════════════════════════════════════
function hbClub(c){
  const t=otToday(),lundi=absMonday(t),dim=otAddDays(lundi,6),a=moAnalyse(c.name);
  const tk=otARelancer().filter(x=>x.t.club===c.name),abs=new Set();
  absList().filter(x=>x.statut==="approuvé"&&absAgentClub(x)===c.name&&x.dateDebut<=dim&&(x.dateFin||x.dateDebut)>=lundi).forEach(x=>abs.add(otNorm(absAgentName(x))));
  (DATA.arrets||[]).filter(x=>getAgentClub(x.agentId)===c.name&&x.dateDebut<=dim&&(!x.dateFin||x.dateFin>=lundi)).forEach(x=>abs.add(otNorm(getAgentName(x.agentId))));
  const actions=[...otPlans().filter(p=>p.club===c.name&&p.statut!=="clos").map(p=>({txt:p.cause,ech:p.echeance})),
    ...auditPointsOuverts(c.name).map(p=>({txt:"Audit : "+p.point,ech:p.echeance}))].sort((x,y)=>(x.ech||"9999").localeCompare(y.ech||"9999"));
  return {kp:otKP(c.name),
    mh:a&&a.score!=null?moN(a.score)+"/5 en "+a.mois+(a.avant!=null?" ("+moN(a.avant)+" en "+a.moisAvant+")":""):"pas de score importé",
    tickets:tk.length+" ouvert(s), dont "+tk.filter(x=>x.due).length+" à relancer",
    absents:abs.size+" agent(s) absent(s) dans la semaine",
    actions:actions.map(x=>x.txt+(x.ech?" (échéance "+otFr(x.ech)+(x.ech<t?", dépassée":"")+")":" (sans échéance)")),
    alerte:!actions.length&&((a&&a.d!=null&&a.d<=-0.05)||tk.some(x=>x.due))};
}
function hbTexte(){
  return (DATA.clubs||[]).map(hbClub).map(x=>[x.kp,"- Member Happiness : "+x.mh,"- Tickets : "+x.tickets,"- Absences : "+x.absents,
    ...(x.actions.length?["- Actions en cours :",...x.actions.slice(0,4).map(a=>"   • "+a),...(x.actions.length>4?["   • et "+(x.actions.length-4)+" autre(s)"]:[])]:["- Actions en cours : aucune"])].join("\n")).join("\n\n");
}
function hbRender(){
  const l=(DATA.clubs||[]).map(hbClub),al=l.filter(x=>x.alerte);
  return `<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">📨 Point hebdo du cluster, semaine du ${otFr(absMonday(otToday()))}</span><span style="display:flex;gap:8px"><button class="btn-secondary" onclick="window.print()">🖨 Imprimer</button><button class="btn-add" onclick="hbMail()">✉ Préparer le mail</button></span></div>
    ${al.length?`<div class="hb-perso" style="padding:10px 20px;font-size:13px;color:#C2410C">À compléter avant d'envoyer (score en baisse ou tickets à relancer, sans action en cours) : ${al.map(x=>otEsc(x.kp)).join(", ")}</div>`:""}</div>
  ${l.map(x=>`<div class="panel" style="margin-bottom:14px"><div class="panel-header"><span class="panel-title">${otEsc(x.kp)}</span></div><div style="padding:10px 20px;font-size:13px;line-height:1.7"><div><strong>Member Happiness :</strong> ${otEsc(x.mh)}</div><div><strong>Tickets :</strong> ${otEsc(x.tickets)}</div><div><strong>Absences :</strong> ${otEsc(x.absents)}</div><div><strong>Actions en cours :</strong> ${x.actions.length?"":"aucune"}</div>${x.actions.length?`<ul style="margin:0 0 0 18px">${x.actions.map(a=>`<li>${otEsc(a)}</li>`).join("")}</ul>`:""}</div></div>`).join("")}`;
}
// Prénom tiré de l'adresse prenom.nom@… du destinataire
function hbBonjour(d){const m=/^([a-zà-ÿ-]+)\./i.exec(d||"");return "Bonjour"+(m?" "+m[1][0].toUpperCase()+m[1].slice(1):"")+","}
window.hbDest=function(v){DATA.hebdoDest=v.trim();saveData();const c=document.getElementById("hbCorps");c.value=c.value.replace(/^Bonjour[^\n]*/,hbBonjour(DATA.hebdoDest))};
window.hbMail=function(){
  const s=otFr(absMonday(otToday()));
  showModal(`<div class="form-title">✉ Point hebdo</div>
    <div class="form-group"><label class="form-label" for="hbDestinataire">Destinataire (gardé pour la prochaine fois)</label><input class="form-input" id="hbDestinataire" type="email" value="${otEsc(DATA.hebdoDest||"")}" onchange="window.hbDest(this.value)"></div>
    <div class="form-group"><label class="form-label" for="hbSujet">Objet</label><input class="form-input" id="hbSujet" value="Cluster BFFR03.36 – Point hebdo, semaine du ${s}"></div>
    <div class="form-group"><label class="form-label" for="hbCorps">Message (relis et ajuste avant d'envoyer)</label><textarea class="form-textarea" id="hbCorps" style="min-height:320px">${otEsc(hbBonjour(DATA.hebdoDest)+"\n\nVoici le point de la semaine du "+s+" pour mes clubs.\n\n"+hbTexte()+"\n\nJe reste disponible si tu souhaites revoir un point.\n\nLaurent Virama\nCluster Manager")}</textarea></div>
    <div class="form-actions" style="flex-wrap:wrap"><button class="form-cancel" onclick="closeModal()">Fermer</button><button class="btn-secondary" onclick="otCopy(document.getElementById('hbSujet').value+'\\n\\n'+document.getElementById('hbCorps').value)">📋 Copier</button><button class="form-submit" onclick="hbEnvoyer()">✉ Ouvrir le mail</button></div>`);
};
window.hbEnvoyer=function(){
  const g=id=>document.getElementById(id).value;
  window.location.href="mailto:"+encodeURIComponent(g("hbDestinataire").trim())+"?subject="+encodeURIComponent(g("hbSujet"))+"&body="+encodeURIComponent(g("hbCorps").replace(/\r?\n/g,"\r\n"));
};
OUTILS_TABS.hebdo=hbRender;

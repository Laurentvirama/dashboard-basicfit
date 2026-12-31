// ═══════════════════════════════════════════════════════════════════════
// PRESTATAIRES — annuaire sécurité / nettoyage / intérim (onglet Contacts)
// Données : DATA.prestataires[] = {id, nom, type, horaires, note, contacts:[{id, nom, fonction, email, tel, quand, prio}]}
// prio : 1 = astreinte / à privilégier, 2 = courant, 3 = escalade / direction
// ═══════════════════════════════════════════════════════════════════════
const PRESTA_TYPES=[{id:"securite",label:"Sécurité",icon:"🛡",color:"#3B82F6"},{id:"nettoyage",label:"Nettoyage",icon:"🧹",color:"#0D9488"},{id:"interim",label:"Intérim",icon:"👥",color:"#8B5CF6"},{id:"autre",label:"Autre",icon:"🏢",color:"#6B7280"}];
// Contacts de la société de nettoyage du club, pris dans l'annuaire (astreintes d'abord)
function prestaClubContacts(c){
  const s=otNorm((c.cleaning||{}).societe);if(!s)return [];
  const p=(DATA.prestataires||[]).find(x=>s.includes(otNorm(x.nom)));
  return p?p.contacts.filter(x=>x.tel||x.email).sort((a,b)=>(a.prio||2)-(b.prio||2)):[];
}
function prestaClubHtml(c,col){
  const ligne=x=>`<div style="font-size:12px;color:#6B7280;margin-top:8px"><strong style="color:#374151">${otEsc(x.nom)}</strong>${x.quand?" · "+otEsc(x.quand):""}</div><div style="display:flex;gap:6px;margin-top:4px;flex-wrap:wrap">${x.tel?`<a href="${prestaTelHref(x.tel)}" class="btn-add" style="font-size:11px;padding:4px 10px;background:${col};text-decoration:none">📞 ${otEsc(x.tel)}</a>`:""}${/^(0|\+33 ?)[67]/.test(x.tel||"")?`<a href="${prestaWa(x.tel)}" target="_blank" class="btn-secondary" style="font-size:11px;padding:4px 10px;text-decoration:none">💬 WA</a>`:""}${x.email?`<a href="mailto:${otEsc(x.email.replace(/ \/ /g,","))}" class="btn-secondary" style="font-size:11px;padding:4px 10px;text-decoration:none">✉ Mail</a>`:""}</div>`;
  const l=prestaClubContacts(c),urg=l.filter(x=>x.prio===1),autres=l.filter(x=>x.prio!==1);
  return urg.map(ligne).join("")+(autres.length?`<details style="margin-top:10px"><summary style="cursor:pointer;font-size:12px;color:#6B7280">Autres contacts (${autres.length})</summary>${autres.map(ligne).join("")}</details>`:"");
}
let _prestaFilter="";
function prestaType(id){return PRESTA_TYPES.find(t=>t.id===id)||PRESTA_TYPES[3]}
function prestaSeed(){if(!DATA.prestataires)DATA.prestataires=[]} // l'annuaire vit uniquement dans la base protégée, jamais dans le code
function prestaTelHref(t){return "tel:"+String(t||"").replace(/[^0-9+]/g,"")}
function prestaWa(t){let n=String(t||"").replace(/[^0-9+]/g,"");if(n.startsWith("0"))n="33"+n.slice(1);return "https://wa.me/"+n.replace("+","")}
function renderPrestataires(){
  prestaSeed();
  const q=_prestaFilter.toLowerCase();
  const list=DATA.prestataires.filter(p=>!q||(p.nom+" "+prestaType(p.type).label+" "+p.horaires+" "+p.contacts.map(c=>c.nom+" "+c.fonction+" "+c.email+" "+c.tel+" "+c.quand).join(" ")).toLowerCase().includes(q));
  const astreintes=DATA.prestataires.flatMap(p=>p.contacts.filter(c=>c.prio===1&&c.tel).map(c=>({p,c})));
  let html=`<div class="panel" style="border-left:4px solid #DC2626"><div class="panel-header"><span class="panel-title">🚨 Astreintes — à appeler en premier</span><span class="badge" style="background:#FEE2E2;color:#991B1B">${astreintes.length}</span></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px;padding:12px 16px">${astreintes.map(({p,c})=>`<a href="${prestaTelHref(c.tel)}" style="text-decoration:none;color:inherit;border:1px solid #F0F0F3;border-radius:10px;padding:10px 12px;display:block;border-left:4px solid ${prestaType(p.type).color}"><div style="font-size:11px;color:#6B7280">${prestaType(p.type).icon} ${p.nom}</div><div style="font-weight:600;font-size:13px">${c.nom}</div><div style="font-size:14px;font-weight:700;color:#0D9488;margin-top:2px">📞 ${c.tel}</div><div style="font-size:11px;color:#9CA3AF">${c.quand||""}</div></a>`).join("")}</div></div>`;
  html+=`<div class="panel"><div class="panel-header"><span class="panel-title">🏢 Prestataires sécurité, nettoyage & intérim</span><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><input class="form-input" style="padding:6px 10px;font-size:12px;width:200px" placeholder="🔍 Rechercher (nom, société, rôle…)" value="${_prestaFilter.replace(/"/g,'&quot;')}" oninput="_prestaFilter=this.value;render();document.querySelector('#prestaSearchFocus')?.focus()" id="prestaSearchFocus"><button class="btn-add" onclick="prestaForm()">+ Prestataire</button></div></div>
    <div style="padding:12px 16px;display:flex;flex-direction:column;gap:12px">`;
  if(!list.length)html+=`<div class="empty-state" style="padding:20px">Aucun prestataire ne correspond</div>`;
  list.forEach(p=>{
    const t=prestaType(p.type);
    html+=`<div style="border:1px solid #F0F0F3;border-radius:12px;border-left:4px solid ${t.color};overflow:hidden">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:12px 14px;background:${t.color}0D;flex-wrap:wrap"><div><span class="badge-sm" style="background:${t.color};color:#fff;margin-right:8px">${t.icon} ${t.label}</span><strong style="font-size:15px">${p.nom}</strong><div style="font-size:12px;color:#6B7280;margin-top:3px">🕒 ${p.horaires||"Horaires non renseignés"}</div>${p.note?`<div style="font-size:12px;color:#B45309;margin-top:2px">📝 ${p.note}</div>`:""}</div><div style="display:flex;gap:4px"><button class="btn-secondary" style="font-size:11px" onclick="prestaContactForm(${p.id})">+ Contact</button><button class="btn-secondary" style="font-size:11px" onclick="prestaForm(${p.id})">✏</button></div></div>
      <div style="overflow-x:auto"><table class="data-table" style="font-size:12px"><thead><tr><th></th><th>Nom / fonction</th><th>Téléphone</th><th>Email</th><th>Quand contacter</th><th></th></tr></thead><tbody>
      ${[...p.contacts].sort((a,b)=>(a.prio||2)-(b.prio||2)).map(c=>`<tr><td>${c.prio===1?'<span class="badge-sm" style="background:#FEE2E2;color:#991B1B">Astreinte</span>':c.prio===3?'<span class="badge-sm" style="background:#FEF3C7;color:#92400E">Escalade</span>':''}</td><td><strong>${c.nom}</strong><div style="color:#6B7280">${c.fonction||""}</div></td><td style="white-space:nowrap">${c.tel?`<a href="${prestaTelHref(c.tel)}" class="btn-secondary" style="font-size:11px;padding:3px 8px;text-decoration:none">📞 ${c.tel}</a> <a href="${prestaWa(c.tel)}" target="_blank" class="btn-secondary" style="font-size:11px;padding:3px 6px;text-decoration:none" title="WhatsApp">💬</a>`:'—'}</td><td>${c.email?c.email.split(" / ").map(e=>`<a href="mailto:${e}" style="color:#0D9488">${e}</a>`).join("<br>"):'—'}</td><td style="color:#6B7280">${c.quand||""}</td><td><button class="btn-secondary" style="font-size:10px;padding:3px 6px" onclick="prestaContactForm(${p.id},${c.id})">✏</button></td></tr>`).join("")}
      </tbody></table></div></div>`;
  });
  html+=`</div></div>`;
  return html;
}
window.prestaForm=function(id){
  prestaSeed();const p=id?DATA.prestataires.find(x=>x.id===id):null;
  showModal(`<div class="form-title">${p?'✏ Modifier':'🏢 Nouveau'} prestataire</div>
    <div class="form-group"><label class="form-label">Société *</label><input class="form-input" id="fPrNom" value="${p?p.nom.replace(/"/g,'&quot;'):''}"></div>
    <div class="form-group"><label class="form-label">Type</label><select class="form-select" id="fPrType">${PRESTA_TYPES.map(t=>`<option value="${t.id}" ${p&&p.type===t.id?'selected':''}>${t.icon} ${t.label}</option>`).join("")}</select></div>
    <div class="form-group"><label class="form-label">Horaires / joignabilité</label><input class="form-input" id="fPrHor" value="${p?(p.horaires||'').replace(/"/g,'&quot;'):''}" placeholder="Ex : 7j/7 24h/24"></div>
    <div class="form-group"><label class="form-label">Note</label><input class="form-input" id="fPrNote" value="${p?(p.note||'').replace(/"/g,'&quot;'):''}" placeholder="Ex : mettre les 3 adresses en copie"></div>
    <div class="form-actions">${p?`<button class="btn-danger" style="margin-right:auto" onclick="if(confirm('Supprimer ${p.nom} et tous ses contacts ?')){DATA.prestataires=DATA.prestataires.filter(x=>x.id!==${p.id});saveData();closeModal();render()}">Supprimer</button>`:''}<button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="prestaSave(${p?p.id:0})">Enregistrer</button></div>`);
};
window.prestaSave=function(id){
  const nom=document.getElementById("fPrNom").value.trim();if(!nom){showToast("⚠ Nom de la société requis");return}
  const f={nom,type:document.getElementById("fPrType").value,horaires:document.getElementById("fPrHor").value.trim(),note:document.getElementById("fPrNote").value.trim()};
  if(id){Object.assign(DATA.prestataires.find(x=>x.id===id),f)}else DATA.prestataires.push(Object.assign({id:Date.now(),contacts:[]},f));
  logChange("Prestataire "+(id?"modifié":"ajouté")+" : "+nom);saveData();closeModal();render();
};
window.prestaContactForm=function(pid,cid){
  const p=DATA.prestataires.find(x=>x.id===pid);if(!p)return;const c=cid?p.contacts.find(x=>x.id===cid):null;
  const v=k=>c?(c[k]||'').replace(/"/g,'&quot;'):'';
  showModal(`<div class="form-title">${c?'✏ Modifier':'+ Nouveau'} contact — ${p.nom}</div>
    <div class="form-group"><label class="form-label">Nom *</label><input class="form-input" id="fPcNom" value="${v('nom')}"></div>
    <div class="form-group"><label class="form-label">Fonction</label><input class="form-input" id="fPcFn" value="${v('fonction')}"></div>
    <div style="display:flex;gap:10px"><div class="form-group" style="flex:1"><label class="form-label">Téléphone</label><input class="form-input" id="fPcTel" value="${v('tel')}"></div><div class="form-group" style="flex:1"><label class="form-label">Email</label><input class="form-input" id="fPcMail" value="${v('email')}"></div></div>
    <div class="form-group"><label class="form-label">Quand le contacter</label><input class="form-input" id="fPcQuand" value="${v('quand')}"></div>
    <div class="form-group"><label class="form-label">Priorité</label><select class="form-select" id="fPcPrio"><option value="1" ${c&&c.prio===1?'selected':''}>🚨 Astreinte / à privilégier</option><option value="2" ${!c||c.prio===2?'selected':''}>Courant</option><option value="3" ${c&&c.prio===3?'selected':''}>Escalade / direction</option></select></div>
    <div class="form-actions">${c?`<button class="btn-danger" style="margin-right:auto" onclick="if(confirm('Supprimer ce contact ?')){const p=DATA.prestataires.find(x=>x.id===${pid});p.contacts=p.contacts.filter(x=>x.id!==${cid});saveData();closeModal();render()}">Supprimer</button>`:''}<button class="form-cancel" onclick="closeModal()">Annuler</button><button class="form-submit" onclick="prestaContactSave(${pid},${cid||0})">Enregistrer</button></div>`);
};
window.prestaContactSave=function(pid,cid){
  const p=DATA.prestataires.find(x=>x.id===pid);if(!p)return;
  const nom=document.getElementById("fPcNom").value.trim();if(!nom){showToast("⚠ Nom requis");return}
  const f={nom,fonction:document.getElementById("fPcFn").value.trim(),tel:document.getElementById("fPcTel").value.trim(),email:document.getElementById("fPcMail").value.trim(),quand:document.getElementById("fPcQuand").value.trim(),prio:parseInt(document.getElementById("fPcPrio").value)};
  if(cid){Object.assign(p.contacts.find(x=>x.id===cid),f)}else p.contacts.push(Object.assign({id:Date.now()},f));
  saveData();closeModal();render();
};

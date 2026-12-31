// ═══════════════════════════════════════════════════════════════════════
// SYNCHRO : fusion des modifications PC / iPhone et sauvegarde quotidienne
// ═══════════════════════════════════════════════════════════════════════
const _egal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const _estObjet=x=>!!x&&typeof x==="object"&&!Array.isArray(x);
// Champ qui identifie les éléments d'une liste (id, sinon date), ou null si la liste n'en a pas
function fusionCle(listes){
  return ["id","date"].find(k=>listes.every(l=>l.every(x=>_estObjet(x)&&x[k]!=null)&&new Set(l.map(x=>String(x[k]))).size===l.length))||null;
}
// base = dernière version commune, cloud = version de l'autre appareil, moi = version de cet appareil.
// Un vrai conflit (même champ modifié des deux côtés) garde ma version ; une suppression ne gagne pas sur une modification.
function fusion3(base,cloud,moi){
  if(_egal(moi,base)||_egal(cloud,moi))return cloud;
  if(_egal(cloud,base))return moi;
  if(_estObjet(cloud)&&_estObjet(moi)){
    const b=_estObjet(base)?base:{},out={};
    new Set([...Object.keys(moi),...Object.keys(cloud)]).forEach(k=>{const v=fusion3(b[k],cloud[k],moi[k]);if(v!==undefined)out[k]=v});
    return out;
  }
  if(Array.isArray(cloud)&&Array.isArray(moi)){
    const b=Array.isArray(base)?base:[],cle=fusionCle([b,cloud,moi]);
    if(!cle)return moi;
    const M=l=>new Map(l.map(x=>[String(x[cle]),x]));const mb=M(b),mc=M(cloud),mm=M(moi),out=[];
    let max=Math.max(0,...[...cloud,...moi].map(x=>Number(x[cle])||0));
    // Les ajouts de l'autre appareil restent en tête si la liste commence par les plus récents
    const ajouts=cloud.filter(x=>!mb.has(String(x[cle]))&&!mm.has(String(x[cle])));
    const enTete=ajouts.length&&_egal(cloud[0],ajouts[0])&&cloud.length>ajouts.length;
    moi.forEach(x=>{
      const k=String(x[cle]);
      // Deux éléments différents créés en même temps avec le même numéro : on garde les deux
      if(cle==="id"&&!mb.has(k)&&mc.has(k)&&!_egal(mc.get(k),x)){out.push(mc.get(k));out.push({...x,id:typeof x.id==="number"?++max:x.id+"-2"});return}
      const v=fusion3(mb.get(k),mc.get(k),x);if(v!==undefined)out.push(v);
    });
    const repris=cloud.filter(x=>{const k=String(x[cle]);return mb.has(k)&&!mm.has(k)&&!_egal(mb.get(k),x)});
    return enTete?[...ajouts,...out,...repris]:[...out,...repris,...ajouts];
  }
  return moi===undefined?cloud:moi;
}

// ─── Sauvegarde quotidienne : 7 copies, une par jour de la semaine ───
const SAUV_JOURS=["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"];
const sauvRef=nom=>firestoreDB.collection("dashboards").doc(STORAGE_KEY+"_sauv_"+nom);
async function sauvQuotidienne(payload){
  const jour=otToday(),ref=sauvRef(SAUV_JOURS[new Date().getDay()]);
  try{
    const s=await ref.get();if(s.exists&&s.data().jour===jour)return;
    await ref.set({payload,jour});
  }catch(e){console.log("Sauvegarde quotidienne impossible :",e);showToast("⚠ Sauvegarde quotidienne impossible : "+(e.code||e.message))}
}
window.sauvOuvrir=async function(){
  showModal('<div class="form-title">🛟 Revenir à une sauvegarde</div><p>Chargement…</p>');
  let l;
  try{l=await Promise.all([...SAUV_JOURS,"avant_retour"].map(async n=>{const s=await sauvRef(n).get();return s.exists?{n,...s.data()}:null}))}
  catch(e){showModal(`<div class="form-title">🛟 Revenir à une sauvegarde</div><p>Lecture impossible : ${otEsc(e.code||e.message)}</p><div class="form-actions"><button class="form-cancel" onclick="closeModal()">Fermer</button></div>`);return}
  l=l.filter(Boolean).sort((a,b)=>b.jour.localeCompare(a.jour));
  showModal(`<div class="form-title">🛟 Revenir à une sauvegarde</div>
    <p style="font-size:13px;color:#6B7280">Une copie est faite à la première ouverture de chaque jour, et gardée 7 jours. Avant un retour en arrière, la version actuelle est copiée aussi.</p>
    ${l.map(s=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #E5E7EB"><span>${s.n==="avant_retour"?"Avant le dernier retour en arrière, ":""}${otEsc(otJour(s.jour))} · ${Math.round(s.payload.length/1024)} Ko</span><button class="btn-secondary" onclick="sauvRestaurer('${s.n}')">Revenir ici</button></div>`).join("")||"<p>Aucune sauvegarde pour l'instant.</p>"}
    <div class="form-actions"><button class="form-cancel" onclick="closeModal()">Fermer</button></div>`);
};
window.sauvRestaurer=async function(n){
  try{
    const s=await sauvRef(n).get();if(!s.exists)return;
    if(!confirm("Remplacer toutes les données par la version du "+otFr(s.data().jour)+" ?"))return;
    const d=JSON.parse(s.data().payload);
    await sauvRef("avant_retour").set({payload:JSON.stringify(DATA),jour:otToday()});
    DATA=d;hydrateData();logChange("Retour à la sauvegarde du "+otFr(s.data().jour));saveData();closeModal();render();showToast("✓ Sauvegarde restaurée");
  }catch(e){showToast("⚠ Retour impossible, rien n'a été changé : "+(e.code||e.message))}
};

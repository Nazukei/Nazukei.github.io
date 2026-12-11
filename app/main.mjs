import {
  KEY, LEGACY, ORIGINAL, allSessions, copy, draftKey, finishStrength, goalFor, goalKey,
  lastPerf, makeDraft, makeItem, mergeStates, migrate, newProfile, newSet,
  parseJSON, previewImport, programFor, progression, readState, resolveConflict,
  resolveMovement, setupKey, uid,
} from "./data.mjs";
import {
  HYBRID, RACE, RUN_DEFAULTS, START, STATUS, WEEK_PLAN, addDays, daysBetween,
  isHybrid, isoDate, monday, movementId, parseReps, phasesFor, planConflict,
  planEntries, repsPat, runConfig, targetLabel, targetSets, totalSeconds,
} from "./training.mjs";
import {advanceRun, changeRest, changeRun, restRemaining, runElapsed, startRest} from "./timers.mjs";
import {SyncClient} from "./sync.mjs";

const JOURS=["Dim","Lun","Mar","Mer","Jeu","Ven","Sam"];
const MOIS=["janv.","févr.","mars","avr.","mai","juin","juil.","août","sept.","oct.","nov.","déc."];
const $ = (selector, scope = document) => scope.querySelector(selector);
let state, rawState, savedState, loadError, sync, saveStatus = "", saveDetail = "";
let tab="seance", openHisto=null, editing=null, progEx=null;
let pickedSession=null, pickedEvent=null, currentRunKey=null, agendaWeek=null;
let workoutView=null, editModal=null;

const P = () => state?.profiles.find((profile) => profile.id === state.active);
const blankProfile = (name) => newProfile(name || "Moi");

/* Bibliothèque de suggestions — exercices classiques, à choisir, jamais imposés */
var LIB=[
 {k:["ischio","posterieur","postérieur","fessier","hanche"],g:"Ischio-jambiers et chaîne postérieure",e:[
  ["Soulevé de terre roumain",4,8],["Leg curl allongé",3,12],["Leg curl assis",3,12],["Good morning",3,10],
  ["Hip thrust",4,10],["Fente bulgare",3,10],["Soulevé de terre jambes tendues",4,8],["Extension lombaire au banc",3,12]]},
 {k:["pec","pectoraux","epaule","épaule","poitrine","push","pousse"],g:"Pectoraux et épaules",e:[
  ["Développé couché à la barre",4,8],["Développé incliné aux haltères",4,10],["Écarté à la poulie vis-à-vis",3,12],
  ["Dips",3,10],["Développé militaire",4,8],["Élévations latérales",3,15],["Oiseau (élévations postérieures)",3,15],["Pompes lestées",3,12]]},
 {k:["dos","tirage","pull","traction"],g:"Dos",e:[
  ["Traction en pronation",4,8],["Tirage vertical à la poulie",4,10],["Rowing barre",4,8],["Rowing haltère unilatéral",3,10],
  ["Tirage horizontal à la poulie",3,12],["Pull-over à la poulie",3,12],["Shrug (trapèzes)",3,15],["Face pull",3,15]]},
 {k:["quadri","cuisse","jambe","squat"],g:"Quadriceps",e:[
  ["Squat barre",4,8],["Presse à cuisses",4,10],["Leg extension",3,12],["Fente marchée",3,12],
  ["Hack squat",4,10],["Squat gobelet",3,12],["Split squat bulgare",3,10],["Mollets debout",4,15]]},
 {k:["bras","biceps","triceps"],g:"Bras",e:[
  ["Curl barre EZ",4,10],["Curl haltères alterné",3,12],["Curl marteau",3,12],["Curl au pupitre",3,12],
  ["Extension triceps à la poulie haute",4,12],["Barre au front",3,10],["Extension nuque à l'haltère",3,12],["Dips sur banc",3,12]]},
 {k:["abdo","gainage","core","ceinture"],g:"Abdominaux et gainage",e:[
  ["Planche",3,45],["Gainage latéral",3,40],["Relevé de jambes suspendu",3,12],["Crunch à la poulie",3,15],
  ["Roulette abdominale",3,10],["Hollow hold",3,30]]}
];
function libFor(name){
  var n=(name||"").toLowerCase();
  var hit=LIB.filter(function(c){ return c.k.some(function(k){ return n.indexOf(k)>=0; }); });
  return hit.length?hit.concat(LIB.filter(function(c){return hit.indexOf(c)<0})):LIB;
}

/* ---------- helpers ---------- */
function fmtDate(ts){ var d=new Date(ts); return d.getDate()+" "+MOIS[d.getMonth()]; }
function fmtLong(ts){ var d=new Date(ts); return JOURS[d.getDay()]+" "+d.getDate()+" "+MOIS[d.getMonth()]; }
function nextSession(p,offset){
  if(!programFor(p).sessions.length) return null;
  return programFor(p).sessions[((programFor(p).rotation||0)+(offset||0))%programFor(p).sessions.length];
}
function toast(msg){
  var t=document.createElement("div"); t.className="toast"; t.textContent=msg;
  document.body.appendChild(t); setTimeout(function(){t.remove()},1900);
}
function esc(s){ return String(s==null?"":s).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;", "'":"&#39;"}[c]}); }

/* --- onboarding --- */
function onboarding(){
  var d=el('<div class="stack" style="margin-top:28px">'+
    '<div class="hero"><div class="eyebrow">Première utilisation</div>'+
    '<h1>Créez votre profil</h1>'+
    '<p class="muted small" style="margin:0 0 12px">Chaque profil a ses propres séances et son propre historique. Vous pourrez en ajouter d\'autres à tout moment.</p>'+
    '<input type="text" id="pname" placeholder="Votre prénom" autocomplete="off">'+
    '<button class="btn btn-primary btn-block" id="pgo" style="margin-top:10px">Commencer</button></div></div>');
  d.querySelector("#pgo").onclick=function(){
    var n=d.querySelector("#pname").value.trim()||"Moi";
    var p=blankProfile(n); state.profiles.push(p); state.active=p.id; tab="seance"; save(); render();
  };
  d.querySelector("#pname").addEventListener("keydown",function(e){ if(e.key==="Enter") d.querySelector("#pgo").click(); });
  d.firstChild.append(syncSettings());
  return d;
}

/* --- historique --- */
function setsLabel(sets){
  var out="";
  (sets||[]).forEach(function(x,i){
    var t=esc(x.w===""||x.w==null?"—":x.w)+"×"+esc(x.r===""||x.r==null?"—":x.r)+(x.rir==null||x.rir===""?"":" (RIR "+esc(x.rir)+")");
    out += (i===0) ? t : (x.drop ? " ↳ "+t : "  ·  "+t);
  });
  return out;
}
function volume(h){
  return h.items.reduce(function(t,it){ return t+it.sets.reduce(function(u,x){ return u+((+x.w||0)*(+x.r||0)); },0); },0);
}
function strengthProgress(p){
  const wrap = element("div");
  const names = new Map();
  for (const h of p.history) for (const it of h.items) {
    const id = it.movementId ?? movementId(it.name);
    const canonical = resolveMovement(p,id);
    if (!names.has(canonical) || id === canonical) names.set(canonical,it.name);
  }
  if (!names.size) return wrap;
  if (!names.has(progEx)) progEx = names.keys().next().value;
  const selector = select([...names],progEx);
  selector.setAttribute("aria-label","Exercice suivi");
  selector.onchange = () => { progEx = selector.value; render(); };
  const stats = p.history.flatMap((h) => h.items
    .filter((it) => it.sets.length && resolveMovement(p,it.movementId ?? movementId(it.name)) === progEx)
    .map((it) => ({
      date:h.date, brand:h.brand ?? "", max:Math.max(...it.sets.map((set) => +set.w || 0)),
      vol:it.sets.reduce((sum,set) => sum + (+set.w || 0) * (+set.r || 0),0),
    }))).sort((a,b) => a.date-b.date);
  const known = [...new Set(stats.map((item) => item.brand).filter(Boolean))];
  const brands = select([["","Toutes les marques"],...known.map((brand) => [brand,brand])],"");
  brands.setAttribute("aria-label","Marque suivie");
  const grid = element("div","","form-grid");
  grid.append(selector,brands);
  const table = element("table","","prog");
  table.style.width = "100%";
  const paint = () => {
    const header = element("tr","","muted small");
    for (const label of ["Date","Machines","Charge max","Volume"]) header.append(element("th",label));
    const selected = stats.filter((item) => !brands.value || item.brand === brands.value).slice(-8);
    const rows = selected.map((item,i) => {
      const row = element("tr");
      const prior = item.brand && selected.slice(0,i).findLast((other) => other.brand === item.brand);
      for (const value of [fmtDate(item.date),item.brand || "—",item.max ? item.max + " kg" : "—"]) row.append(element("td",value));
      row.append(element("td",item.vol ? Math.round(item.vol) + " kg" : "—",prior && item.vol > prior.vol ? "up" : "dn"));
      return row;
    });
    table.replaceChildren(header,...rows);
  };
  brands.onchange = paint;
  paint();
  const card = element("div","","card stack");
  card.append(grid,table,element("p","Volume = charges × répétitions. La comparaison en vert porte sur les séances de la même marque.","small muted"));
  wrap.append(section("Progression en musculation"),card);
  return wrap;
}
function viewStrengthHistory(){
  var p=P();
  var w=el('<div style="margin-top:14px"></div>');
  w.appendChild(el('<h2 class="section">Historique</h2>'));
  var addOld=el('<button class="btn btn-block" style="margin-bottom:10px">+ Enregistrer une séance passée</button>').firstChild;
  addOld.onclick=function(){
    var s=nextSession(p)||programFor(p).sessions[0];
    var h={id:uid(),date:Date.now(),programId:programFor(p).id,sessionId:s?s.id:null,sessionName:s?s.name:"Séance",
      items:(s?s.exercises:[]).map(function(ex){ return {name:ex.name,movementId:ex.movementId ?? movementId(ex.name),note:"",sets:[{w:"",r:""}]}; }),note:"",minutes:null};
    editHisto(p,h,true);
  };
  w.appendChild(addOld);
  if(!p.history.length){ w.appendChild(el('<div class="empty">Aucune séance enregistrée pour l\'instant.</div>')); return w; }
  var list=document.createElement("div"); list.className="stack";
  p.history.slice().reverse().forEach(function(h){
    var open=openHisto===h.id;
    var c=el('<div class="item" style="flex-direction:column;align-items:stretch" data-hid="'+esc(h.id)+'">'+
      '<div class="row" style="cursor:pointer" data-h><div class="date num">'+fmtDate(h.date)+'</div>'+
      '<div class="name" style="margin-right:auto">'+esc(h.sessionName)+'</div>'+
      (h.brand?'<span class="pill pill-quiet">'+esc(h.brand)+'</span>':'')+
      '<span class="pill pill-quiet">'+h.items.length+' ex.'+(h.partial?' · partielle':'')+'</span></div>'+
      (open?('<div class="detail"><table>'+h.items.map(function(it){
        return '<tr><td>'+esc(it.name)+'</td><td class="num">'+setsLabel(it.sets)+'</td></tr>'+
          (it.setup?'<tr><td colspan="2" class="muted small">Réglages : '+esc(it.setup)+'</td></tr>':'')+
          (it.note?'<tr><td colspan="2" class="muted small" style="padding-bottom:6px">'+esc(it.note)+'</td></tr>':'');
      }).join("")+'</table>'+
      '<p class="small muted num" style="margin:8px 0 0">Volume total : '+Math.round(volume(h))+' kg'+
      (h.minutes?' · Durée : '+h.minutes+' min':'')+'</p>'+
      (h.note?'<p class="small muted" style="margin:8px 0 0">'+esc(h.note)+'</p>':'')+
      [...(h.pains ?? []), ...h.items.flatMap((it) => (it.pains ?? []).map((pain) => ({...pain,exercise:it.name})))].map((pain) =>
        '<p class="small muted">'+esc([pain.exercise,pain.zone,pain.phase,(pain.level === "" ? "" : pain.level+"/10")].filter(Boolean).join(" · "))+'</p>').join("")+
      '<div class="row" style="margin-top:6px;gap:8px"><button class="btn" data-edit>Modifier</button>'+
      '<button class="btn btn-ghost" data-del>Supprimer</button></div></div>'):'')+
      '</div>').firstChild;
    c.querySelector("[data-h]").onclick=function(){ openHisto=open?null:h.id; render(); };
    var ed=c.querySelector("[data-edit]");
    if(ed) ed.onclick=function(){ editHisto(p,h,false); };
    var del=c.querySelector("[data-del]");
    if(del) del.onclick=function(){
      if(!confirm("Supprimer la séance du "+fmtLong(h.date)+" ?")) return;
      p.history=p.history.filter(function(x){return x.id!==h.id}); save(); render();
    };
    list.appendChild(c);
  });
  w.appendChild(list);
  return w;
}

/* --- agenda : calendrier des séances faites --- */
function abbrOf(name,custom){
  if(custom) return custom;
  var parts=(name||"").split(/[\s\-–_/]+/).filter(Boolean);
  if(!parts.length) return "?";
  if(parts.length===1) return parts[0].slice(0,1).toUpperCase();
  return parts.slice(0,3).map(function(x){return x.slice(0,1).toUpperCase()}).join("");
}
function hueOf(p,h){
  var i=allSessions(p).findIndex(function(x){return x.id===h.sessionId});
  if(i>=0) return (i*67)%360;
  var n=h.sessionName||"", t=0;
  for(var k=0;k<n.length;k++) t=(t*31+n.charCodeAt(k))%360;
  return t;
}
function badgeOf(p,h,size){
  var s=allSessions(p).find(function(x){return x.id===h.sessionId});
  var b=document.createElement("span");
  b.className="bdg "+(size||"sm"); b.style.setProperty("--h",hueOf(p,h));
  b.textContent=abbrOf(h.sessionName,s&&s.abbr);
  return b;
}
function dayKey(ts){ var d=new Date(ts); return d.getFullYear()+"-"+d.getMonth()+"-"+d.getDate(); }

var bubbleEl=null;
function closeBubble(){ if(bubbleEl){ bubbleEl.remove(); bubbleEl=null; } }
function showBubble(anchor,p,entries){
  closeBubble();
  var b=document.createElement("div"); b.className="bubble";
  b.innerHTML=entries.map(function(h){
    var v=Math.round(volume(h));
    return '<h4>'+esc(h.sessionName)+'</h4>'+
      '<div class="k">'+fmtLong(h.date)+(h.brand?' · '+esc(h.brand):'')+'</div>'+
      '<div class="k">'+h.items.length+' exercice'+(h.items.length>1?'s':'')+(v?' · '+v+' kg de volume':'')+(h.minutes?' · '+h.minutes+' min':'')+'</div>'+
      '<ul>'+h.items.slice(0,4).map(function(it){
        return '<li>'+esc(it.name)+' <span class="k">'+setsLabel(it.sets)+'</span></li>';
      }).join("")+(h.items.length>4?'<li class="k">+ '+(h.items.length-4)+' autre'+(h.items.length-4>1?'s':'')+'</li>':'')+'</ul>'+
      (h.note?'<p class="small muted" style="margin:8px 0 0">'+esc(h.note)+'</p>':'');
  }).join('<hr style="border:0;border-top:1px solid var(--line);margin:10px 0">')+
  '<button class="btn btn-block" data-more style="margin-top:10px">En savoir plus</button>';
  document.body.appendChild(b);
  var r=anchor.getBoundingClientRect(), bw=b.offsetWidth, bh=b.offsetHeight;
  var left=Math.min(Math.max(8,r.left+r.width/2-bw/2), window.innerWidth-bw-8);
  var top=r.bottom+8; if(top+bh>window.innerHeight-8) top=Math.max(8,r.top-bh-8);
  b.style.left=left+"px"; b.style.top=top+"px";
  b.querySelector("[data-more]").onclick=function(){
    openHisto=entries[0].id; tab="histo"; closeBubble(); render();
    setTimeout(function(){
      var t=document.querySelector('[data-hid="'+CSS.escape(entries[0].id)+'"]');
      if(t) t.scrollIntoView({block:"center",behavior:"smooth"});
    },40);
  };
  bubbleEl=b;
  setTimeout(function(){
    document.addEventListener("click",function once(e){
      if(bubbleEl && !bubbleEl.contains(e.target)){ closeBubble(); document.removeEventListener("click",once); }
      else if(!bubbleEl) document.removeEventListener("click",once);
    });
  },0);
}
function recentStrip(p){
  if(!p.history.length) return null;
  var w=el('<div class="card" style="padding:10px 12px"><div class="lbl" style="font-family:var(--display);text-transform:uppercase;letter-spacing:.1em;font-size:12px;color:var(--muted);font-weight:600;margin-bottom:6px">Séances récentes</div><div class="strip"></div></div>').firstChild;
  var st=w.querySelector(".strip");
  p.history.slice().reverse().slice(0,10).forEach(function(h){
    var b=document.createElement("button"); b.type="button"; b.className="u";
    var bg=badgeOf(p,h,"lg"); b.appendChild(bg);
    var d=document.createElement("div"); d.className="d"; d.textContent=fmtDate(h.date); b.appendChild(d);
    b.onclick=function(e){ e.stopPropagation(); showBubble(b,p,[h]); };
    b.onmouseenter=function(){ if(window.matchMedia("(hover:hover)").matches) showBubble(b,p,[h]); };
    st.appendChild(b);
  });
  return w;
}
var calY=null, calM=null;
function viewPastAgenda(){
  var p=P();
  var now=new Date();
  if(calY==null){ calY=now.getFullYear(); calM=now.getMonth(); }
  var w=el('<div style="margin-top:14px"><h2 class="section">Séances faites</h2></div>');
  if(!p.history.length){ w.appendChild(el('<div class="empty">Le calendrier se remplit au fur et à mesure des séances enregistrées.</div>')); return w; }

  var byDay={};
  p.history.forEach(function(h){ (byDay[dayKey(h.date)]=byDay[dayKey(h.date)]||[]).push(h); });

  var card=el('<div class="card"><div class="calhead">'+
    '<button class="btn btn-ghost" data-prev aria-label="Mois précédent">‹</button>'+
    '<div class="m"></div>'+
    '<button class="btn btn-ghost" data-next aria-label="Mois suivant">›</button></div>'+
    '<div class="cal"></div><div class="legend"></div></div>').firstChild;
  card.querySelector(".m").textContent=["Janvier","Février","Mars","Avril","Mai","Juin","Juillet","Août","Septembre","Octobre","Novembre","Décembre"][calM]+" "+calY;
  card.querySelector("[data-prev]").onclick=function(){ calM--; if(calM<0){calM=11;calY--;} closeBubble(); render(); };
  card.querySelector("[data-next]").onclick=function(){ calM++; if(calM>11){calM=0;calY++;} closeBubble(); render(); };

  var grid=card.querySelector(".cal");
  ["L","M","M","J","V","S","D"].forEach(function(d){
    var h=document.createElement("div"); h.className="hd"; h.textContent=d; grid.appendChild(h);
  });
  var first=new Date(calY,calM,1), start=(first.getDay()+6)%7;
  var dim=new Date(calY,calM+1,0).getDate(), count=0;
  for(var i=0;i<start;i++){ var e=document.createElement("div"); e.className="cell off"; grid.appendChild(e); }
  for(var d=1;d<=dim;d++){
    var ts=new Date(calY,calM,d).getTime(), ent=byDay[dayKey(ts)];
    var isToday=(d===now.getDate()&&calM===now.getMonth()&&calY===now.getFullYear());
    var cell=document.createElement(ent?"button":"div");
    cell.className="cell"+(isToday?" today":"");
    if(ent){
      cell.type="button"; count+=ent.length;
      cell.appendChild(badgeOf(p,ent[0],"sm"));
      if(ent.length>1){ var pl=document.createElement("span"); pl.className="n"; pl.textContent="+"+(ent.length-1); cell.appendChild(pl); }
      (function(cell,ent){
        cell.onclick=function(e){ e.stopPropagation(); showBubble(cell,p,ent); };
        cell.onmouseenter=function(){ if(window.matchMedia("(hover:hover)").matches) showBubble(cell,p,ent); };
      })(cell,ent);
    }
    var n=document.createElement("div"); n.className="n"; n.textContent=d; cell.appendChild(n);
    grid.appendChild(cell);
  }
  var lg=card.querySelector(".legend");
  programFor(p).sessions.forEach(function(s,i){
    var row=document.createElement("div");
    var b=document.createElement("span"); b.className="bdg sm"; b.style.setProperty("--h",(i*67)%360);
    b.textContent=abbrOf(s.name,s.abbr);
    row.appendChild(b);
    var t=document.createElement("span"); t.textContent=s.name; row.appendChild(t);
    lg.appendChild(row);
  });
  w.appendChild(card);
  w.appendChild(el('<p class="small muted" style="margin-top:10px">'+count+' séance'+(count>1?'s':'')+' ce mois-ci. Touchez un jour pour le résumé, « En savoir plus » ouvre le détail complet.</p>'));
  return w;
}

/* --- réglages --- */
function viewReglages(){
  var p=P();
  var w=document.createElement("div"); w.style.marginTop="14px";
  w.append(programSettings(p));

  /* séances */
  w.appendChild(el('<h2 class="section">Séances et rotation</h2>'));
  var list=document.createElement("div"); list.className="stack";
  programFor(p).sessions.forEach(function(s,i){
    var open=editing===s.id;
    var c=el('<div class="editor">'+
      '<div class="row editor-controls"><span class="pill pill-quiet num">'+(i+1)+'</span>'+
      '<input type="text" value="'+esc(abbrOf(s.name,s.abbr))+'" data-abbr aria-label="Abréviation" maxlength="3" style="width:56px;text-align:center;font-weight:700">'+
      '<input type="text" value="'+esc(s.name)+'" data-name aria-label="Nom de la séance">'+
      '<button class="btn btn-ghost" data-up title="Monter">↑</button>'+
      '<button class="btn btn-ghost" data-down title="Descendre">↓</button>'+
      '<button class="btn btn-ghost" data-dup title="Dupliquer">⧉</button>'+
      '<button class="x" data-del title="Supprimer">×</button></div>'+
      '<button class="btn btn-ghost" data-open style="padding:6px 0;font-size:13px">'+(open?"Masquer":"Exercices ("+s.exercises.length+")")+'</button>'+
      (open?'<div data-ex></div>':'')+'</div>').firstChild;
    c.querySelector("[data-name]").onchange=function(){ s.name=this.value.trim()||s.name; save(); render(); };
    c.querySelector("[data-abbr]").onchange=function(){
      var v=this.value.trim().toUpperCase();
      s.abbr = (!v || v===abbrOf(s.name,null)) ? null : v.slice(0,3);
      save(); render();
    };
    c.querySelector("[data-up]").onclick=function(){ if(i>0){ programFor(p).sessions.splice(i-1,0,programFor(p).sessions.splice(i,1)[0]); save(); render(); } };
    c.querySelector("[data-down]").onclick=function(){ if(i<programFor(p).sessions.length-1){ programFor(p).sessions.splice(i+1,0,programFor(p).sessions.splice(i,1)[0]); save(); render(); } };
    c.querySelector("[data-dup]").onclick=function(){
      var duplicated = duplicateSession(p, s);
      delete duplicated.slot;
      programFor(p).sessions.splice(i+1,0,duplicated); editing=duplicated.id; save(); render();
    };
    c.querySelector("[data-del]").onclick=function(){
      if(!confirm("Supprimer la séance « "+s.name+" » ? L'historique déjà enregistré est conservé.")) return;
      programFor(p).sessions=programFor(p).sessions.filter(function(x){return x.id!==s.id});
      if(programFor(p).rotation>=programFor(p).sessions.length) programFor(p).rotation=0;
      save(); render();
    };
    c.querySelector("[data-open]").onclick=function(){ editing=open?null:s.id; render(); };
    if(open) c.querySelector("[data-ex]").appendChild(exEditor(s));
    list.appendChild(c);
  });
  w.appendChild(list);
  var add=el('<button class="btn btn-block" id="addS" style="margin-top:10px">+ Ajouter une séance</button>').firstChild;
  add.onclick=function(){
    var n=prompt("Nom de la séance :"); if(!n) return;
    programFor(p).sessions.push({id:uid(),name:n.trim(),exercises:[]}); editing=programFor(p).sessions[programFor(p).sessions.length-1].id; save(); render();
  };
  w.appendChild(add);

  if(programFor(p).sessions.length){
    var nx=el('<div class="card" style="margin-top:10px"><div class="small muted" style="margin-bottom:6px">Prochaine séance à faire</div>'+
      '<select id="rot">'+programFor(p).sessions.map(function(s,i){return '<option value="'+i+'"'+(i===programFor(p).rotation%programFor(p).sessions.length?" selected":"")+'>'+esc(s.name)+'</option>'}).join("")+'</select></div>').firstChild;
    nx.querySelector("#rot").onchange=function(){ programFor(p).rotation=+this.value; save(); toast("Rotation recalée"); render(); };
    w.appendChild(nx);
  }

  /* marques de machines */
  w.appendChild(el('<h2 class="section">Salles et machines</h2>'));
  var bl=el('<div class="card"><div class="stack" id="bz" style="gap:8px"></div>'+
    '<button class="btn btn-block" id="baddb" style="margin-top:10px">+ Ajouter une salle ou une marque</button>'+
    '<p class="small muted" style="margin:10px 0 0">Le choix se fait au début de chaque séance. Les charges et les réglages sont mémorisés séparément pour chaque marque.</p></div>').firstChild;
  var bzz=bl.querySelector("#bz");
  p.brands.forEach(function(b,i){
    var r=el('<div class="row"><input type="text" value="'+esc(b)+'" data-n aria-label="Nom de la marque">'+
      '<button class="btn btn-ghost" data-up title="Monter">↑</button>'+
      '<button class="x" data-d title="Supprimer">×</button></div>').firstChild;
    r.querySelector("[data-n]").onchange=function(){
      var nv=this.value.trim(); if(!nv||nv===b){ this.value=b; return; }
      if(p.brands.includes(nv)){ this.value=b; toast("Cette marque existe déjà"); return; }
      renameBrand(p,b,nv);
      if(p.lastBrand===b) p.lastBrand=nv;
      p.brands[i]=nv; save(); render();
    };
    r.querySelector("[data-up]").onclick=function(){ if(i>0){ p.brands.splice(i-1,0,p.brands.splice(i,1)[0]); save(); render(); } };
    r.querySelector("[data-d]").onclick=function(){
      if(p.brands.length<2){ alert("Gardez au moins une salle."); return; }
      if(!confirm("Supprimer « "+b+" » ? Les séances déjà enregistrées gardent cette mention.")) return;
      p.brands=p.brands.filter(function(x){return x!==b});
      if(p.lastBrand===b) p.lastBrand=p.brands[0];
      save(); render();
    };
    bzz.appendChild(r);
  });
  bl.querySelector("#baddb").onclick=function(){
    var n=prompt("Nom de la salle ou de la marque :"); if(!n) return; n=n.trim();
    if(!n||p.brands.indexOf(n)>=0) return;
    p.brands.push(n); save(); render();
  };
  w.appendChild(bl);

  /* préférences */
  w.appendChild(el('<h2 class="section">Préférences</h2>'));
  var pref=el('<div class="card">'+
    '<div class="toggle"><div><div>Chrono automatique</div><div class="small muted">Le repos démarre à la validation d’une série.</div></div>'+
      '<button class="sw'+(p.settings.autoChrono?" on":"")+'" id="tgA" role="switch" aria-checked="'+(p.settings.autoChrono?"true":"false")+'" aria-label="Chrono automatique"></button></div>'+
    '<div class="toggle"><div><div>Repos par défaut</div><div class="small muted">Durée proposée au chrono.</div></div>'+
      '<input type="number" id="rest" value="'+p.settings.rest+'" style="width:88px;text-align:center" aria-label="Repos par défaut en secondes"></div>'+
    '<div class="toggle"><div><div>Pas de progression</div><div class="small muted">Incrément proposé quand l\'objectif a été atteint.</div></div>'+
      '<input type="number" step="0.5" id="step" value="'+p.settings.step+'" style="width:88px;text-align:center" aria-label="Pas de progression en kg"></div>'+
    '</div>').firstChild;
  pref.querySelector("#tgA").onclick=function(){ p.settings.autoChrono=!p.settings.autoChrono; save(); render(); };
  pref.querySelector("#rest").onchange=function(){ var v=+this.value; if(v>=10&&v<=600){ p.settings.rest=Math.round(v); save(); paintRest(); } };
  pref.querySelector("#step").onchange=function(){ var v=+this.value; if(v>0&&v<=25){ p.settings.step=v; save(); } };
  w.appendChild(pref);
  w.appendChild(preferenceSettings(p));
  w.appendChild(aliasSettings(p));

  /* profils */
  w.appendChild(el('<h2 class="section">Profils</h2>'));
  var pl=document.createElement("div"); pl.className="stack";
  state.profiles.forEach(function(pr){
    var c=el('<div class="editor"><div class="row">'+
      '<input type="text" value="'+esc(pr.name)+'" data-n aria-label="Nom du profil">'+
      (pr.id===state.active?'<span class="pill">Actif</span>':'<button class="btn" data-use>Utiliser</button>')+
      '<button class="x" data-del title="Supprimer">×</button></div></div>').firstChild;
    c.querySelector("[data-n]").onchange=function(){ pr.name=this.value.trim()||pr.name; save(); render(); };
    var u=c.querySelector("[data-use]"); if(u) u.onclick=function(){ state.active=pr.id; editing=null; save(); render(); };
    c.querySelector("[data-del]").onclick=function(){
      if(!confirm("Supprimer le profil « "+pr.name+" » et tout son historique ?")) return;
      state.profiles=state.profiles.filter(function(x){return x.id!==pr.id});
      if(state.active===pr.id) state.active=state.profiles.length?state.profiles[0].id:null;
      save(); render();
    };
    pl.appendChild(c);
  });
  w.appendChild(pl);
  var ap=el('<button class="btn btn-block" style="margin-top:10px">+ Ajouter un profil</button>').firstChild;
  ap.onclick=function(){
    var n=prompt("Prénom :"); if(!n) return;
    var np=blankProfile(n.trim()); state.profiles.push(np); state.active=np.id; editing=null; save(); render();
  };
  w.appendChild(ap);
  /* sauvegarde */
  w.appendChild(el('<h2 class="section">Sauvegarde</h2>'));
  var bk=el('<div class="card"><div class="row" style="gap:8px">'+
    '<button class="btn" id="exp">Exporter</button><button class="btn" id="imp">Importer</button></div>'+
    '<p class="small muted" style="margin:10px 0 0">Vos données restent dans ce navigateur. Exportez une copie ou configurez la synchronisation pour les retrouver sur un autre appareil. L\'export sert de copie de secours.</p></div>').firstChild;
  bk.querySelector("#exp").onclick=function(){ downloadJSON(state); };
  if (localStorage.getItem(ORIGINAL) !== null) {
    const original = button("Exporter la copie originale V1", () => downloadRaw(localStorage.getItem(ORIGINAL), "suivi-muscu-v1-original.json"));
    bk.append(original);
  }
  const lastBackup = localStorage.getItem(KEY + ":avant-remplacement");
  if (lastBackup !== null) bk.append(button("Exporter la copie avant remplacement", () => downloadRaw(lastBackup, "suivi-sportif-avant-remplacement.json")));
  bk.querySelector("#imp").onclick=function(){ importSheet(); };
  w.appendChild(bk);
  w.append(syncSettings(), conflictsSettings());
  return w;
}

/* Édition manuelle d'une séance enregistrée (ou création rétroactive) */
function toInputDate(ts){ var d=new Date(ts); return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2); }
function editHisto(p,h,isNew){
  var w=document.createElement("div"); w.className="sheet";
  var c=copy(h);
  w.innerHTML='<div class="panel tall"><h2 class="section" style="margin-top:0">'+(isNew?"Nouvelle séance":"Modifier la séance")+'</h2>'+
    '<div class="row" style="gap:8px">'+
    '<div class="field" style="flex:1;margin-top:0"><label>Date</label><input type="date" id="hd" value="'+toInputDate(c.date)+'"></div>'+
    '<div class="field" style="flex:1;margin-top:0"><label>Durée (min)</label><input type="number" id="hm" value="'+(c.minutes==null?"":c.minutes)+'"></div></div>'+
    '<div class="field"><label>Séance</label><input type="text" id="hn" value="'+esc(c.sessionName)+'"></div>'+
    '<div class="field"><label>Machines</label><select id="hb"><option value="">Non précisé</option>'+
      [...new Set([...p.brands,...(c.brand ? [c.brand] : [])])].map(function(b){return '<option'+(b===c.brand?" selected":"")+'>'+esc(b)+'</option>'}).join("")+'</select></div>'+
    '<div class="field"><label>Exercices</label><div id="hitems" class="stack" style="gap:8px"></div></div>'+
    '<button class="btn btn-block" id="hadd" style="margin-top:8px">+ Ajouter un exercice</button>'+
    '<div class="field"><label>Impressions</label><textarea id="hnote">'+esc(c.note||"")+'</textarea></div>'+
    '<div class="row" style="gap:8px;margin-top:14px;position:sticky;bottom:0;background:var(--surface);padding-top:8px">'+
    '<button class="btn btn-primary btn-block" id="hok">Enregistrer</button>'+
    '<button class="btn btn-block" id="hno">Annuler</button></div></div>';
  w.addEventListener("click",function(e){ if(e.target===w) w.remove(); });
  document.body.appendChild(w);
  var box=w.querySelector("#hitems");
  function paint(){
    box.innerHTML="";
    c.items.forEach(function(it,ii){
      var r=el('<div class="exrow">'+
        '<div class="row"><input type="text" value="'+esc(it.name)+'" data-n aria-label="Nom de l\'exercice">'+
        '<button class="x" data-d title="Supprimer l\'exercice">×</button></div>'+
        '<div class="setshead" style="margin-top:8px"><div></div><div>Charge</div><div>Reps</div><div></div></div>'+
        '<div class="sets"></div>'+
        '<div class="row" style="gap:8px"><button class="btn btn-ghost" data-as style="padding:4px 0;font-size:13px">+ Série</button>'+
        '<button class="btn btn-ghost" data-ad style="padding:4px 0;font-size:13px">+ Drop set</button></div>'+
        '<input type="text" data-setup value="'+esc(it.setup||"")+'" placeholder="Réglages machine" style="margin-top:6px">'+
        '<input type="text" data-note value="'+esc(it.note||"")+'" placeholder="Ressenti" style="margin-top:6px">'+
        '</div>').firstChild;
      var sb=r.querySelector(".sets");
      function ps(){
        sb.innerHTML="";
        var nn=0;
        it.sets.forEach(function(x,si){
          if(!x.drop) nn++;
          var l=el('<div class="set'+(x.drop?" dropset":"")+'"><div class="idx" title="'+(x.drop?"Drop set":"Série")+'" style="cursor:pointer">'+(x.drop?"↳":nn)+'</div>'+
            '<div class="unit" data-u="kg"><input type="number" step="0.5" value="'+(x.w===""||x.w==null?"":x.w)+'"></div>'+
            '<div class="unit" data-u="rep"><input type="number" value="'+(x.r===""||x.r==null?"":x.r)+'"></div>'+
            '<button class="x">×</button></div>').firstChild;
          var ins=l.querySelectorAll("input");
          ins[0].oninput=function(){ x.w=this.value===""?"":+this.value; };
          ins[1].oninput=function(){ x.r=this.value===""?"":+this.value; };
          l.querySelector(".x").onclick=function(){ it.sets.splice(si,1); ps(); };
          l.querySelector(".idx").onclick=function(){ x.drop=!x.drop; ps(); };
          sb.appendChild(l);
        });
      }
      ps();
      r.querySelector("[data-as]").onclick=function(){ it.sets.push({w:"",r:"",drop:false}); ps(); };
      r.querySelector("[data-ad]").onclick=function(){ it.sets.push({w:"",r:"",drop:true}); ps(); };
      r.querySelector("[data-n]").oninput=function(){ it.name=this.value; };
      r.querySelector("[data-note]").oninput=function(){ it.note=this.value; };
      r.querySelector("[data-setup]").oninput=function(){ it.setup=this.value; };
      r.querySelector("[data-d]").onclick=function(){ c.items.splice(ii,1); paint(); };
      box.appendChild(r);
    });
  }
  paint();
  w.querySelector("#hadd").onclick=function(){
    var n=prompt("Nom de l'exercice :"); if(!n) return;
    c.items.push({name:n.trim(),note:"",sets:[{w:"",r:""}]}); paint();
  };
  w.querySelector("#hno").onclick=function(){ w.remove(); };
  w.querySelector("#hok").onclick=function(){
    var dv=w.querySelector("#hd").value;
    if(dv){ var o=new Date(c.date), nd=new Date(dv+"T00:00:00"); nd.setHours(o.getHours(),o.getMinutes(),0,0); c.date=nd.getTime(); }
    var mv=w.querySelector("#hm").value; c.minutes=mv===""?null:+mv;
    c.sessionName=w.querySelector("#hn").value.trim()||c.sessionName;
    c.brand=w.querySelector("#hb").value||null;
    c.note=w.querySelector("#hnote").value;
    c.items=c.items.filter(function(it){ return (it.name||"").trim(); })
      .map(function(it){ it.name=it.name.trim(); it.movementId ??= movementId(it.name); it.sets=it.sets.filter(function(x){return x.w!==""||x.r!==""}); return it; });
    c.programId ??= programFor(p).id;
    if(isNew) p.history.push(c);
    else p.history=p.history.map(function(x){ return x.id===c.id?c:x; });
    p.history.sort(function(a,b){ return a.date-b.date; });
    w.remove(); openHisto=c.id; save(); render(); toast(isNew?"Séance ajoutée":"Séance modifiée");
  };
}

/* Ajout d'exercices : suggestions + saisie libre */
function addExSheet(s){
  var chosen=[];
  var cats=libFor(s.name);
  var w=document.createElement("div"); w.className="sheet";
  w.innerHTML='<div class="panel tall"><h2 class="section" style="margin-top:0">Ajouter des exercices — '+esc(s.name)+'</h2>'+
    '<div class="row" style="gap:8px"><input type="text" id="free" placeholder="Nom d\'un exercice" autocomplete="off">'+
    '<button class="btn" id="addFree">Ajouter</button></div>'+
    '<p class="small muted" style="margin:8px 0 0">Ou choisissez dans les suggestions ci-dessous — séries et répétitions sont pré-remplies, modifiables ensuite.</p>'+
    '<div id="lib"></div>'+
    '<div class="row" style="gap:8px;margin-top:14px;position:sticky;bottom:0;background:var(--surface);padding-top:8px">'+
    '<button class="btn btn-primary btn-block" id="ok">Ajouter la sélection</button>'+
    '<button class="btn btn-block" id="no">Fermer</button></div></div>';
  w.addEventListener("click",function(e){ if(e.target===w) w.remove(); });
  document.body.appendChild(w);
  var lib=w.querySelector("#lib");
  cats.forEach(function(c){
    var g=document.createElement("div");
    g.innerHTML='<div class="grp">'+esc(c.g)+'</div><div class="chips"></div>';
    var box=g.querySelector(".chips");
    c.e.forEach(function(e){
      var already=s.exercises.some(function(x){ return x.name.toLowerCase()===e[0].toLowerCase(); });
      var b=document.createElement("button");
      b.className="chip"; b.textContent=e[0]; b.type="button";
      if(already){ b.disabled=true; b.style.opacity=".45"; b.title="Déjà dans la séance"; }
      b.onclick=function(){
        var i=chosen.findIndex(function(x){return x[0]===e[0]});
        if(i>=0){ chosen.splice(i,1); b.classList.remove("on"); } else { chosen.push(e); b.classList.add("on"); }
        w.querySelector("#ok").textContent = chosen.length?("Ajouter "+chosen.length+" exercice"+(chosen.length>1?"s":"")):"Ajouter la sélection";
      };
      box.appendChild(b);
    });
    lib.appendChild(g);
  });
  function addFree(){
    var v=w.querySelector("#free").value.trim(); if(!v) return;
    s.exercises.push({id:uid(),name:v,sets:3,reps:10,weight:null});
    w.querySelector("#free").value=""; save(); toast("« "+v+" » ajouté");
  }
  w.querySelector("#addFree").onclick=addFree;
  w.querySelector("#free").addEventListener("keydown",function(e){ if(e.key==="Enter"){ e.preventDefault(); addFree(); } });
  w.querySelector("#no").onclick=function(){ w.remove(); render(); };
  w.querySelector("#ok").onclick=function(){
    chosen.forEach(function(e){ s.exercises.push({id:uid(),name:e[0],sets:e[1],reps:e[2],weight:null}); });
    w.remove(); save(); render();
    if(chosen.length) toast(chosen.length+" exercice"+(chosen.length>1?"s ajoutés":" ajouté"));
  };
}


function el(html) {
  const box = document.createElement("div");
  box.innerHTML = html;
  return box;
}

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(label, action, className = "btn") {
  const node = element("button", label, className);
  node.type = "button";
  node.onclick = action;
  return node;
}

function section(title) {
  return element("h2", title, "section");
}

function field(title, control) {
  const label = element("label", "", "form-field");
  control.setAttribute("aria-label", title);
  label.append(element("span", title), control);
  return label;
}

function input(type, value = "", attributes = {}) {
  const node = document.createElement("input");
  node.type = type;
  node.value = value ?? "";
  for (const [key, val] of Object.entries(attributes)) node.setAttribute(key, val);
  return node;
}

function select(options, value) {
  const node = document.createElement("select");
  for (const [key,label] of options) {
    const option = element("option", label);
    option.value = key;
    node.append(option);
  }
  node.value = String(value ?? "");
  return node;
}

function textArea(value, label) {
  const node = document.createElement("textarea");
  node.value = value ?? "";
  node.placeholder = label;
  node.setAttribute("aria-label", label);
  return node;
}

function sheet(title) {
  editModal?.remove();
  const wrapper = element("div", "", "sheet");
  const panel = element("div", "", "panel tall stack");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", title);
  const close = () => { wrapper.remove(); if (editModal === wrapper) editModal = null; };
  const top = element("div", "", "row sheet-top");
  top.append(element("h2", title), button("Fermer", close, "btn btn-ghost"));
  panel.append(top);
  wrapper.append(panel);
  wrapper.addEventListener("click", (event) => { if (event.target === wrapper) close(); });
  document.body.append(wrapper);
  editModal = wrapper;
  top.lastChild.focus();
  return {panel, close};
}

function setStatus(label, detail = "") {
  saveStatus = label;
  saveDetail = detail;
  const node = $("#saveStatus");
  node.textContent = label;
  node.title = detail;
  if (label === "Synchronisé" && sync?.meta?.last && $("#syncLatest")) {
    $("#syncLatest").textContent = "Dernière synchronisation · " + new Date(sync.meta.last).toLocaleString("fr");
  }
  if (detail) node.setAttribute("aria-label", label + " · " + detail);
  else node.removeAttribute("aria-label");
}

function publish(next, {queue = true} = {}) {
  try {
    let candidate = next;
    const disk = localStorage.getItem(KEY);
    if (disk !== rawState) {
      if (disk === null && rawState !== null) throw new Error("La copie locale a disparu pendant l’utilisation.");
      if (disk !== null && !loadError) candidate = migrate(mergeStates(savedState, next, migrate(parseJSON(disk))).state);
    }
    const raw = JSON.stringify(candidate);
    if (raw !== disk) localStorage.setItem(KEY, raw);
    rawState = raw;
    savedState = parseJSON(raw);
    state = candidate;
    loadError = null;
    setStatus(sync?.session ? "Synchronisation en attente" : "Enregistré localement");
    if (queue) sync?.queue();
    if (candidate !== next) window.requestAnimationFrame(render);
    return true;
  } catch (error) {
    setStatus("Échec de l’enregistrement local", error.message);
    return false;
  }
}

function save() {
  return publish(state);
}

function transaction(update, success) {
  const next = copy(state);
  update(next, next.profiles.find((p) => p.id === next.active));
  if (!publish(next)) {
    toast("Copie locale indisponible. Réessayez ou exportez vos données.");
    return false;
  }
  if (success) toast(success);
  render();
  return true;
}

function boot() {
  try {
    const local = readState(localStorage);
    state = local.state;
    rawState = local.raw;
    savedState = copy(state);
    setStatus(rawState ? "Enregistré localement" : "");
  } catch (error) {
    loadError = error;
    setStatus("Sauvegarde locale illisible", error.message);
  }
  try {
    sync = new SyncClient(localStorage, () => state, (next) => {
      if (!publish(next, {queue:false})) throw new Error("Échec de l’écriture de la copie synchronisée.");
      render();
    }, (label, detail) => { if (saveStatus !== "Échec de l’enregistrement local") setStatus(label, detail); });
  } catch (error) {
    setStatus("Réglages de synchronisation indisponibles", error.message);
  }
  render();
  if (!loadError && sync?.session) syncRemote();
  if ("serviceWorker" in navigator) setupPwa();
}

function syncRemote() {
  if (!loadError && sync?.session) sync.sync().catch(() => {});
}

function render() {
  closeBubble();
  workoutView = null;
  const view = $("#view"), nav = $("#nav"), pick = $("#profilePick");
  const p = loadError ? null : P();
  const scroll = window.scrollY;
  $("#restBar").hidden = !p || (tab !== "seance" && !p.restClock);
  nav.hidden = !p;
  pick.hidden = !p;
  document.documentElement.dataset.theme = p?.settings.theme ?? "auto";
  if (loadError) {
    const card = element("div", "", "hero stack");
    card.append(element("h1", "Sauvegarde locale à récupérer"),
      element("p", "Les données sont toujours présentes. Exportez la copie brute ou choisissez une sauvegarde à restaurer.", "muted"),
      element("p", loadError.message, "small"));
    for (const [key,label] of [[KEY,"V2"], [LEGACY,"V1"], [ORIGINAL,"originale"]]) {
      card.append(button("Exporter la copie " + label, () => {
        try {
          const raw = localStorage.getItem(key);
          if (raw !== null) downloadRaw(raw, "suivi-sportif-" + key.replace(/[^a-z0-9-]/gi,"-") + ".json");
          else toast("Aucune copie " + label + " disponible.");
        } catch { toast("Le navigateur refuse l’accès au stockage."); }
      }));
    }
    card.append(button("Importer une sauvegarde", importSheet, "btn btn-primary"));
    view.replaceChildren(card);
    return;
  }
  if (!p) {
    view.replaceChildren(onboarding());
    return;
  }
  pick.replaceChildren(...state.profiles.map((profile) => {
    const option = element("option", profile.name);
    option.value = profile.id;
    option.selected = profile.id === state.active;
    return option;
  }));
  document.querySelectorAll(".nav button").forEach((b) => {
    b.classList.toggle("on", b.dataset.tab === tab);
    if (b.dataset.tab === tab) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  const views = {seance:viewToday, histo:viewHistory, agenda:viewAgenda, progression:viewProgress, reglages:viewReglages};
  view.replaceChildren(views[tab]());
  window.scrollTo(0, scroll);
  paintRest();
  paintRun();
}

function navigate(destination) {
  tab = destination;
  window.scrollTo(0,0);
  render();
}

function resetSelection() {
  pickedEvent = pickedSession = currentRunKey = editing = openHisto = agendaWeek = progEx = hiddenRunKey = null;
  editModal?.remove();
}

let audioContext;
function unlockAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    audioContext ??= new Audio();
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
  } catch {}
}

function tone(kind) {
  try {
    if (!audioContext || audioContext.state !== "running") return;
    const notes = {rest:[880,880,880], effort:[740,1040], recovery:[660,480], warning:[880], finish:[520,680,850]};
    notes[kind].forEach((frequency, index) => {
      const oscillator = audioContext.createOscillator(), gain = audioContext.createGain();
      const at = audioContext.currentTime + 0.19 * index;
      oscillator.frequency.value = frequency;
      oscillator.connect(gain); gain.connect(audioContext.destination);
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.15);
      oscillator.start(at); oscillator.stop(at + 0.16);
    });
  } catch {}
}

function mmss(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}

function chronoStart(seconds) {
  const p = P();
  if (!p || !Number.isFinite(seconds) || seconds <= 0) return;
  unlockAudio();
  p.restClock = startRest(seconds, Date.now());
  save();
  paintRest();
}

function paintRest(now = Date.now()) {
  const clock = P()?.restClock;
  const left = clock ? restRemaining(clock, now) : 0;
  const active = clock && ["running","paused"].includes(clock.state);
  const label = active ? mmss(Math.ceil(left / 1000)) + (clock.state === "paused" ? " · Pause" : "")
    : clock?.state === "elapsed" ? "0:00 · Terminé" : "Repos";
  $("#fabLabel").textContent = label;
  $("#fab").classList.toggle("btn-primary", Boolean(active));
  if ($("#restDisplay")) $("#restDisplay").textContent = active ? mmss(Math.ceil(left / 1000)) : label;
  if ($("#restPause")) {
    $("#restPause").textContent = clock?.state === "paused" ? "Reprendre" : "Pause";
    $("#restPause").disabled = !active;
  }
}

function chronoSheet() {
  const p = P();
  const {panel} = sheet("Chronomètre de repos");
  const display = element("div", "", "clock num");
  display.id = "restDisplay";
  const presets = element("div", "", "button-row");
  for (const seconds of [60,90,115,120,175,180]) {
    presets.append(button(mmss(seconds), () => chronoStart(seconds)));
  }
  const opts = element("div", "", "button-row");
  const apply = (action, delta) => {
    if (action === "resume") unlockAudio();
    const clock = p.restClock ?? {state:"idle",seconds:p.settings.rest};
    p.restClock = changeRest(clock,action,Date.now(),delta);
    save(); paintRest();
  };
  const pause = button("Pause", () => apply(p.restClock?.state === "paused" ? "resume" : "pause"));
  pause.id = "restPause";
  opts.append(pause, button("Relancer", () => chronoStart(p.restClock?.seconds ?? p.settings.rest)), button("Arrêter", () => apply("stop")),
    button("+15 s", () => apply("adjust",15)), button("−15 s", () => apply("adjust",-15)));
  const custom = input("number", p.restClock?.seconds ?? p.settings.rest, {min:1,max:3600,inputmode:"numeric"});
  panel.append(display,presets,opts,field("Durée personnalisée (s)",custom),
    button("Lancer la durée personnalisée", () => {
      if (custom.reportValidity() && +custom.value > 0) chronoStart(+custom.value);
    }));
  paintRest();
}

const PAIN_ZONES = ["Poignet gauche","Poignet droit","Coude gauche","Coude droit","Épaule gauche","Épaule droite",
  "Dos","Hanche","Cuisse","Genou","Mollet","Cheville","Tendon d’Achille","Autre"];
const PAIN_PHASES = ["Avant","Pendant","Après"];

function painEditor(target, p, movement = null) {
  target.pains ??= [];
  const details = element("details", "", "activity-details");
  const summary = element("summary");
  const fields = element("div", "", "stack");
  const prior = painEntries(p).filter((entry) => !movement || resolveMovement(p, entry.movement ?? "") === resolveMovement(p, movement));
  function paint() {
    summary.textContent = "Douleurs" + (target.pains.length ? " (" + target.pains.length + ")" : "");
    fields.replaceChildren();
    for (const pain of target.pains) {
      const row = element("div", "", "pain-row");
      const zone = select(PAIN_ZONES.map((z) => [z,z]), PAIN_ZONES.includes(pain.zone) ? pain.zone : "Autre");
      const custom = input("text", PAIN_ZONES.includes(pain.zone) ? "" : pain.zone, {placeholder:"Zone personnalisée"});
      custom.hidden = zone.value !== "Autre";
      const timing = select(PAIN_PHASES.map((phase) => [phase,phase]), pain.phase);
      const level = input("number", pain.level, {min:0,max:10,inputmode:"numeric"});
      const feedback = element("p", "", "small muted");
      const advise = () => {
        const previous = prior.filter((entry) => entry.zone === pain.zone).at(-1)?.level ?? 0;
        feedback.textContent = +pain.level >= 7 ? "Interrompez l’exercice. Une douleur importante ou persistante mérite une évaluation par un professionnel de santé."
          : +pain.level > +previous ? "En cas d’augmentation, réduisez la charge, essayez une variante ou arrêtez l’exercice selon le ressenti."
          : +pain.level > 0 ? "Si la douleur persiste, demandez une évaluation à un professionnel de santé." : "";
      };
      zone.onchange = () => { custom.hidden = zone.value !== "Autre"; pain.zone = custom.hidden ? zone.value : custom.value || "Autre"; save(); advise(); };
      custom.oninput = () => { pain.zone = custom.value || "Autre"; save(); advise(); };
      timing.onchange = () => { pain.phase = timing.value; save(); };
      level.oninput = () => { pain.level = level.value === "" ? "" : Math.min(10, Math.max(0,+level.value)); save(); advise(); };
      row.append(field("Zone",zone), custom, field("Moment",timing), field("Intensité (0–10)",level),
        button("Retirer", () => { target.pains = target.pains.filter((entry) => entry.id !== pain.id); save(); paint(); }, "btn btn-ghost"), feedback);
      advise();
      fields.append(row);
    }
    fields.append(button("+ Signaler une douleur", () => {
      target.pains.push({id:uid(),zone:"Poignet gauche",phase:"Pendant",level:""});
      save(); paint();
    }));
  }
  details.append(summary, fields);
  paint();
  return details;
}

function painEntries(p) {
  return [
    ...p.history.flatMap((h) => [
      ...(h.pains ?? []).map((pain) => ({...pain,date:h.date,exercise:h.sessionName})),
      ...h.items.flatMap((it) => (it.pains ?? []).map((pain) => ({...pain,date:h.date,exercise:it.name,movement:it.movementId ?? movementId(it.name)}))),
    ]),
    ...p.runs.flatMap((run) => (run.pains ?? []).map((pain) => ({...pain,date:run.date,exercise:run.type}))),
  ].filter((pain) => pain.level !== "" && pain.level != null).sort((a,b) => a.date-b.date);
}

function todaySelection(p, program) {
  const calendar = program.mode === "calendar" ? planEntries(program) : [];
  const existing = pickedEvent && calendar.find((entry) => entry.id === pickedEvent && entry.status !== "moved");
  const today = calendar.filter((entry) => entry.date === isoDate() && entry.status !== "moved");
  const visible = existing ? [existing] : pickedSession ? [] : today;
  const event = visible.find((entry) => entry.kind === "strength" && entry.status !== "skipped");
  const run = visible.find((entry) => entry.kind === "run" && entry.status !== "skipped");
  const sessionId = pickedSession || event?.sessionId;
  const session = sessionId ? program.sessions.find((s) => s.id === sessionId)
    : program.mode === "rotation" && !existing ? nextSession(p) : null;
  return {calendar, visible, event, run, session};
}

function viewToday() {
  const p = P(), program = programFor(p);
  const {visible, event, run, session} = todaySelection(p,program);
  const wrap = element("div", "", "stack page-space");
  const hero = element("div", "", "hero stack");
  const programs = select(p.programs.filter((prog) => !prog.archived).map((prog) => [prog.id,prog.name]),program.id);
  programs.setAttribute("aria-label", "Programme actif");
  programs.onchange = () => { p.activeProgram = programs.value; resetSelection(); save(); render(); };
  const names = [session?.name, run?.label].filter(Boolean);
  hero.append(element("p", program.mode === "rotation" ? "Rotation" : displayDate(isoDate()), "eyebrow"),
    element("h1", names.join(" + ") || visible.map((entry) => entry.label).join(" · ") || (program.mode === "calendar" ? "Aucune séance prévue" : "Votre rotation")),
    programs);

  const choices = [["","Séance du jour"], ...program.sessions.map((s) => [s.id,s.name])];
  if (choices.length > 1) {
    const sessionPick = select(choices,pickedSession ?? "");
    sessionPick.setAttribute("aria-label", "Choisir une autre séance");
    sessionPick.onchange = () => { pickedSession = sessionPick.value || null; pickedEvent = null; render(); };
    hero.append(sessionPick);
  }
  if (pickedEvent && !event && !run || pickedEvent && visible[0]?.date !== isoDate()) {
    hero.append(button("Revenir à aujourd’hui", () => { pickedEvent = pickedSession = null; render(); }));
  }
  if (program.mode === "rotation" && program.sessions.length) {
    const rotation = element("div", "", "rot");
    program.sessions.forEach((s) => rotation.append(element("span", s.name, s.id === session?.id ? "on" : "")));
    hero.append(rotation);
  }
  const quick = element("div", "", "button-row");
  const preparation = runningProgram(p);
  quick.append(button("Course libre", () => {
    currentRunKey = "libre";
    openRunDraft(p, currentRunKey, null, null);
    render();
  }));
  if (preparation) quick.append(button("Course programmée", () => scheduledRunSheet(preparation.id)));
  const inProgress = Object.entries(p.runDrafts).filter(([,draft]) => draft.status !== "ready");
  for (const [key,draft] of inProgress) if (key !== currentRunKey) {
    quick.append(button("Reprendre · " + draft.config.type, () => { currentRunKey = key; render(); }));
  }
  hero.append(quick);
  wrap.append(hero);
  if (preparation) wrap.append(nextScheduledRun(p,preparation));
  if (!program.sessions.length && program.mode === "rotation") {
    const empty = element("div", "", "card stack");
    empty.append(button("Ajouter mes séances", () => navigate("reglages"), "btn btn-primary"),
      button("Créer la rotation Ischio → Pec-Épaule → Dos → Quadriceps → Bras", () => {
        program.sessions = ["Ischio","Pec-Épaule","Dos","Quadriceps","Bras"].map((name) => ({id:uid(),name,exercises:[]}));
        save(); navigate("reglages");
      }));
    wrap.append(empty);
  }
  if (run && !["done","partial"].includes(planStatus(p, program, run))) {
    const key = draftKey(program.id,"run","",run.id);
    if (hiddenRunKey !== key) currentRunKey ??= key;
    if (currentRunKey === key) openRunDraft(p,key,program,run);
    else wrap.append(button("Ouvrir · " + run.label, () => {
      currentRunKey = key; openRunDraft(p,key,program,run); render();
    }));
  }
  const activeRun = p.runDrafts[currentRunKey];
  if (activeRun) wrap.append(viewRun(p, currentRunKey, activeRun));
  if (session) {
    const status = event && planStatus(p,program,event);
    if (["done","partial"].includes(status)) wrap.append(element("div", "Musculation " + STATUS[status].toLowerCase(), "card"));
    else wrap.append(viewStrength(p,program,session,event));
  }
  const strip = recentStrip(p);
  if (strip) wrap.append(strip);
  return wrap;
}

function viewStrength(p, program, session, entry) {
  const body = element("div", "", "stack");
  const brand = p.lastBrand;
  const key = draftKey(program.id,session.id,brand,entry?.id);
  const draft = p.drafts[key];
  const brands = element("div", "", "brandpick");
  brands.append(element("div", "Machines · " + session.name, "lbl"));
  for (const name of p.brands) {
    brands.append(button(name, () => { p.lastBrand = name; save(); render(); }, "chip" + (name === brand ? " on" : "")));
  }
  body.append(brands);
  if (!session.exercises.length && !draft?.items.length) {
    body.append(button("Ajouter des exercices au programme", () => { editing = session.id; navigate("reglages"); addExSheet(session); }));
    return body;
  }
  const early = isHybrid(program) && (!entry?.week || entry.week <= 4);
  if (early || entry?.light) body.append(element("p",
    entry?.light ? "Séance allégée. Gardez 3 à 4 répétitions en réserve." :
      "Visez 3 à 4 répétitions en réserve. Évitez les drop sets et l’échec musculaire pendant l’adaptation. Si le développé couché serré, les écartés à la poulie haute ou le hip thrust provoquent une douleur, suspendez le mouvement ou choisissez une variante adaptée.",
    "card small muted"));
  if (!draft) {
    const controls = element("div", "", "card stack");
    const start = (short) => {
      p.drafts[key] = makeDraft(p,program,session,brand,entry,short);
      save(); render();
    };
    controls.append(button("Démarrer la musculation", () => start(false), "btn btn-primary btn-block"));
    if (entry?.shortOption) controls.append(button("Version courte · 3 exercices, repos habituels", () => start(true)));
    body.append(controls);
    return body;
  }
  const started = input("datetime-local", localDateTime(draft.startedAt), {"aria-label":"Début de séance"});
  started.oninput = () => { if (started.value) { draft.startedAt = new Date(started.value).getTime(); save(); } };
  body.append(field("Début de séance", started));
  const rows = draft.items.map((it,index) => strengthCard(p,program,session,draft,it,index,entry,early));
  for (let i=0;i<rows.length;) {
    let end = i;
    while (end + 1 < rows.length && draft.items[end].link) end++;
    if (end === i) body.append(rows[i]);
    else {
      const group = element("section", "", "group");
      group.append(element("div", "Superset · repos après le dernier exercice", "glab"), ...rows.slice(i,end+1));
      body.append(group);
    }
    i = end + 1;
  }
  body.append(button("+ Ajouter un exercice à cette séance", () => {
    const name = prompt("Nom de l’exercice")?.trim();
    if (!name) return;
    const ex = {id:uid(),name,movementId:movementId(name),sets:3,reps:10};
    draft.items.push(makeItem(p,ex,brand,program,entry?.light));
    if (confirm("Ajouter aussi cet exercice au programme ?")) session.exercises.push(ex);
    save(); render();
  }));
  const note = textArea(draft.note,"Impressions générales sur la séance");
  note.id = "sNote";
  note.oninput = () => { draft.note = note.value; save(); };
  body.append(note, painEditor(draft,p));
  body.append(button("Terminer la séance", () => {
    if (!draft.items.some((it) => it.sets.some((set) => set.done)) &&
        !confirm("Aucune série validée. Enregistrer cette séance partielle ?")) return;
    transaction((next, profile) => {
      const current = profile.drafts[key];
      if (!current) return;
      const prog = programFor(profile);
      if (finishStrength(profile,prog,session,current,Date.now())) {
        if (entry) freezeEvent(prog,entry);
        if (prog.mode === "rotation" && nextSession(profile)?.id === session.id) {
          prog.rotation = (prog.rotation + 1) % prog.sessions.length;
        }
        profile.restClock = null;
      }
      delete profile.drafts[key];
    }, "Séance enregistrée");
  }, "btn btn-primary btn-block"));
  body.append(button("Passer cette séance", () => {
    const message = program.mode === "rotation" ? "Passer cette séance et avancer dans la rotation ?" : "Marquer cette séance comme ignorée ?";
    if (!confirm(message)) return;
    if (entry) (program.adjustments ??= {})[entry.id] = {...program.adjustments[entry.id],status:"skipped"};
    else if (program.mode === "rotation") program.rotation = (program.rotation + 1) % program.sessions.length;
    pickedSession = pickedEvent = null; save(); render();
  }, "btn btn-ghost"));
  return body;
}

function localDateTime(timestamp) {
  const date = new Date(timestamp);
  return isoDate(timestamp) + "T" + [date.getHours(),date.getMinutes()].map((n) => String(n).padStart(2,"0")).join(":");
}

function templateFor(session,it) {
  return {...session.exercises.find((ex) => ex.id === it.templateId), id:it.templateId,name:it.name,movementId:it.movementId};
}

function strengthCard(p, program, session, draft, it, index, entry, early) {
  const brand = draft.brand;
  const source = session.exercises.find((ex) => ex.id === it.templateId);
  const exercise = templateFor(session,it);
  const goal = goalFor(p,exercise,brand);
  const previous = lastPerf(p,exercise,brand,draft.id);
  const card = element("article", "", "ex stack");
  card.dataset.exercise = it.id;
  const heading = element("div", "", "row exercise-title");
  const remove = button("Retirer", () => {
    if (!confirm("Retirer « " + it.name + " » de la séance en cours ?")) return;
    draft.items.splice(index,1);
    draft.removed = true;
    save(); render();
  }, "btn btn-ghost");
  heading.append(element("h3", it.name), remove);
  const label = element("div", "Objectif · " + targetLabel(goal) + (goal.weight == null ? "" : " à " + goal.weight + " kg"), "target");
  const history = element("div", previous ? "Dernière performance sur " + brand + " · " + fmtDate(previous.date) + " · " + plainSets(previous.it.sets)
    : "Première séance sur cette machine · renseignez la charge", "small muted");
  card.append(heading,label,history);
  if (source?.variants?.length) {
    const variants = [source, ...source.variants];
    const variant = select(variants.map((item) => [item.movementId,item.name]),it.movementId);
    variant.setAttribute("aria-label","Variante de " + source.name);
    variant.onchange = () => {
      const selected = variants.find((item) => item.movementId === variant.value);
      if (!selected) return;
      draft.alternatives ??= {};
      const variantKey = (id) => JSON.stringify([source.id,id]);
      draft.alternatives[variantKey(it.movementId)] = it;
      const existing = draft.alternatives[variantKey(selected.movementId)];
      const replacement = existing ?? makeItem(p,{...source,name:selected.name,movementId:selected.movementId},brand,program,entry?.light);
      draft.items[index] = replacement;
      delete draft.alternatives[variantKey(selected.movementId)];
      save(); render();
    };
    card.append(variant);
  }
  const setup = input("text",it.setup,{placeholder:"Siège, dossier, cran…","aria-label":"Réglages machine"});
  setup.oninput = () => { it.setup = setup.value; p.setups[setupKey(brand,it.name)] = it.setup;
    const personal = p.goals[goalKey(exercise,brand)]; if (personal) personal.setup = it.setup;
    save();
  };
  card.append(setup);
  const sets = element("div", "", "sets");
  const paint = () => {
    sets.replaceChildren();
    const header = element("div", "", "training-set training-set-head muted");
    for (const text of ["","Charge","Reps","RIR","",""]) header.append(element("span",text));
    sets.append(header);
    let normal = 0;
    for (const [si,set] of it.sets.entries()) {
      if (!set.drop) normal++;
      const line = element("div", "", "training-set" + (set.drop ? " dropset" : "") + (set.done ? " set-done" : ""));
      const number = set.drop ? "↳" : String(normal);
      line.dataset.set = set.id;
      if (si === it.sets.findIndex((candidate) => !candidate.done)) line.classList.add("set-next");
      line.append(element("span",number,"set-number num"));
      for (const [key,name,mode] of [["w","Charge","decimal"],["r","Répétitions","numeric"],["rir","RIR","numeric"]]) {
        const placeholder = key === "w" ? set.suggestedW : key === "r" ? set.suggestedR : "";
        const ctrl = input("number",set[key],{placeholder:placeholder ?? "",inputmode:mode,min:0,step:key === "w" ? "any" : 1,
          "aria-label":name + " série " + number});
        ctrl.dataset.metric = key;
        ctrl.oninput = () => {
          if (ctrl.validity.badInput) return;
          set[key] = ctrl.value === "" ? "" : +ctrl.value;
          if (set.done) {
            set.done = false;
            validate.textContent = "✓";
            validate.setAttribute("aria-label", "Valider la série " + number);
            validate.setAttribute("aria-pressed", "false");
            line.classList.remove("set-done");
            line.classList.add("set-next");
          }
          save();
        };
        line.append(ctrl);
      }
      const validate = button(set.done ? "↶" : "✓", () => {
        if (set.done) { set.done = false; save(); paint(); return; }
        const reps = set.r === "" ? set.suggestedR : set.r;
        const weight = set.w === "" ? set.suggestedW : set.w;
        if (!Number.isInteger(+reps) || +reps <= 0 || (weight !== "" && weight != null && +weight < 0) || (+set.rir < 0 || !Number.isInteger(+set.rir))) {
          toast("Renseignez des répétitions et des valeurs valides.");
          return;
        }
        set.r = +reps;
        set.w = weight === "" || weight == null ? "" : +weight;
        set.done = true;
        set.doneAt = Date.now();
        const followingDrop = it.sets[si+1]?.drop && !it.sets[si+1].done;
        const nextItem = it.link ? draft.items[index + 1] : null;
        const round = it.sets.slice(0,si+1).filter((line) => !line.drop).length - 1;
        const nextNormal = nextItem?.sets.filter((line) => !line.drop)[round];
        const chained = nextItem && !nextNormal?.done && nextNormal;
        if (p.settings.autoChrono && !followingDrop && !chained) chronoStart(+(goal.rest ?? p.settings.rest));
        else save();
        paint();
        const nextRow = chained ? document.querySelector('[data-set="' + CSS.escape(nextNormal.id) + '"]')
          : sets.querySelector(".set-next");
        if (nextRow && !document.hidden) {
          nextRow.classList.add("set-next");
          nextRow.scrollIntoView({block:"nearest"});
        }
      }, "btn set-check" + (set.done ? " checked" : ""));
      validate.setAttribute("aria-label",(set.done ? "Annuler la validation de la série " : "Valider la série ") + number);
      validate.setAttribute("aria-pressed", String(Boolean(set.done)));
      const del = button("×", () => {
        it.sets.splice(si,1);
        if (!set.drop) { draft.removed = true; it.customSets = true; }
        save(); paint();
      }, "btn btn-ghost set-delete");
      del.setAttribute("aria-label", "Supprimer la série " + number);
      line.append(validate,del);
      sets.append(line);
    }
  };
  paint();
  card.append(sets,element("p","Valeurs grisées · propositions. Les séries cochées figurent dans l’historique.","small muted"));
  const actions = element("div", "", "button-row");
  actions.append(button("+ Série", () => {
    it.customSets = true;
    it.sets.push(newSet(goal,it.sets.filter((set) => !set.drop).length));
    save(); paint();
  }));
  if (!early && !entry?.light) actions.append(button("+ Drop set", () => {
    const last = it.sets.at(-1);
    const previousLoad = last?.w === "" ? last?.suggestedW : last?.w;
    it.sets.push({...newSet({},0),drop:true,suggestedW:previousLoad === "" || previousLoad == null ? "" : Math.round(previousLoad * 1.6) / 2});
    save(); paint();
  }));
  actions.append(button("Objectifs · " + brand, () => goalEditor(p,exercise,brand,(updated) => {
    updateDraftGoals(it,updated,entry?.light);
  })));
  card.append(actions);
  const previousAdvice = progression(previous?.it,goal);
  if (previousAdvice && !(previous.it.pains ?? []).some((pain) => +pain.level > 0) &&
    !(p.history.find((h) => h.id === previous.id)?.pains ?? []).some((pain) => +pain.level > 0)) {
    const advice = element("div", "", "activity-details stack");
    const step = +(goal.step ?? p.settings.step);
    advice.append(element("p",previousAdvice === "reps" ? "Progression proposée · ajouter une répétition dans la plage." : "Progression proposée · " + step + " kg de plus, si le ressenti le permet.","small"));
    const controls = element("div", "", "button-row");
    for (const [label,decision] of [["Augmenter",1],["Maintenir",0],["Réduire",-1]]) {
      controls.append(button(label, () => {
        const pattern = repsPat(goal);
        it.sets.filter((set) => !set.done && !set.drop).forEach((set,i) => {
          const last = previous.it.sets.filter((line) => !line.drop)[i];
          if (!last) return;
          const range = pattern[i] ?? pattern[0];
          if (set.w === "") set.suggestedW = Math.max(0,Math.round((+last.w + (previousAdvice === "weight" || decision < 0 ? decision * step : 0)) * 100) / 100);
          if (set.r === "") set.suggestedR = Math.min(range.max,Math.max(range.min,+last.r + (previousAdvice === "reps" ? decision : 0)));
        });
        save(); paint(); advice.remove();
      }));
    }
    advice.append(controls);
    card.append(advice);
  }
  const note = textArea(it.note,"Ressenti sur cet exercice");
  note.oninput = () => { it.note = note.value; save(); };
  const technique = select([["","Technique · facultatif"],["good","Satisfaisante"],["review","À revoir"]],it.technique);
  technique.setAttribute("aria-label","Qualité de la technique");
  technique.onchange = () => { it.technique = technique.value; save(); };
  card.append(note,technique,painEditor(it,p,it.movementId));
  return card;
}

function plainSets(sets) {
  return sets.map((set) => (set.drop ? "↳ " : "") + (set.w === "" || set.w == null ? "—" : set.w + " kg") +
    " × " + (set.r === "" || set.r == null ? "—" : set.r)).join(" · ");
}

function openRunDraft(p,key,program,entry) {
  if (p.runDrafts[key]) return;
  const config = entry ? plannedRunConfig(p,entry) : {type:"Footing facile",minutes:20};
  p.runDrafts[key] = {
    id:uid(), programId:program?.id ?? null, eventId:entry?.id ?? null, config,
    ...(entry ? {recommendedConfig:copy(config)} : {}), status:"ready",
    index:0, since:null, end:null, elapsed:0, remaining:0, phases:phasesFor(config), pains:[],
    fields:{date:isoDate(),surface:"Extérieur",distance:entry?.race ? "10" : "",duration:"",moving:"",hr:"",hrMax:"",rpe:"",note:""},
  };
  save();
}

function openScheduledRun(program,entry) {
  currentRunKey = draftKey(program.id,"run","",entry.id);
  hiddenRunKey = null;
  openRunDraft(P(),currentRunKey,program,entry);
  navigate("seance");
  $(".run-card")?.scrollIntoView({block:"start"});
}

const RUN_TYPES = ["Footing facile","Fractionné","Sortie longue","Compétition 10 km","Test 5 km","Autre"];
const RUN_NUMBER_FIELDS = [
  ["distance","Distance (km)",0.01,1000,"decimal"],["duration","Durée réelle (min)",0.01,1440,"decimal"],
  ["moving","Temps de déplacement (min)",0.01,1440,"decimal"],
  ["hr","FC moyenne (bpm)",1,250,"numeric"],["hrMax","FC maximale (bpm)",1,250,"numeric"],
  ["rpe","Effort perçu (0–10)",1,10,"numeric"],
];

function runStats(distance, seconds, moving) {
  const basis = moving || seconds;
  if (!(distance > 0 && basis > 0)) return "Allure et vitesse disponibles après saisie de la distance et de la durée.";
  return mmss(basis / distance) + " min/km · " + (distance / (basis / 3600)).toLocaleString("fr",{maximumFractionDigits:2})
    + " km/h" + (moving ? " · temps de déplacement" : "");
}

function runIntensities(config,showDurations) {
  const phases = new Map(phasesFor(config).map((phase) => [phase.name,phase]));
  const list = element("ul","","run-intensities");
  for (const {name,seconds,intensity,count} of phases.values()) {
    const duration = showDurations && seconds > 0
      ? " · " + (name === "Effort rapide" ? count + " × " : "") + mmss(seconds) : "";
    list.append(element("li",name + duration + " · " + intensity));
  }
  return list;
}

function viewRun(p, key, initial) {
  const box = element("section", "", "card run-card stack");
  const heading = element("div", "", "row exercise-title");
  heading.append(element("h2", initial.config.type), button("Fermer", () => {
    currentRunKey = null;
    // Keep scheduled drafts available from the explicit opener.
    hiddenRunKey = key;
    render();
  }, "btn btn-ghost"));
  box.append(heading);
  const program = p.programs.find((prog) => prog.id === initial.programId);
  const event = program && planEntries(program).find((entry) => entry.id === initial.eventId);
  const source = initial.eventId ? "Course programmée" : "Course libre";
  box.append(element("p",[source,event?.preparatory ? "Séance préparatoire" : "",
    event ? displayDate(event.date) : ""].filter(Boolean).join(" · "),"muted"));
  const recommended = event && plannedRunConfig(p,event);
  const differsFromPlan = (config) => recommended &&
    Object.entries(recommended).some(([name,value]) => config[name] !== value);
  const chooseConfig = (usePlan) => transaction((next,profile) => {
    const draft = profile.runDrafts[key];
    draft.recommendedConfig = copy(recommended);
    if (usePlan) {
      draft.config = copy(recommended);
      draft.phases = phasesFor(draft.config);
    }
  });
  if (initial.status === "ready" && differsFromPlan(initial.recommendedConfig ?? initial.config)) {
    box.append(element("p","Les paramètres de ce brouillon diffèrent du programme actuel."),
      element("h3","Recommandation · " + recommended.type),
      element("p",entrySummary(p,event),"muted"),
      runIntensities(recommended,true),
      button("Charger les paramètres programmés",() => chooseConfig(true),"btn btn-primary"),
      button("Utiliser les paramètres du brouillon",() => chooseConfig(false)));
    return box;
  }
  const read = () => p.runDrafts[key];
  const write = (value) => { p.runDrafts[key] = value; return save(); };
  const change = (action) => {
    const run = read();
    if (action === "start") {
      const another = Object.values(p.runDrafts).some((item) => item.id !== run.id && ["running","paused"].includes(item.status));
      if (another) { toast("Terminez ou reprenez d’abord la course déjà ouverte."); return; }
      unlockAudio();
      if (!run.fields.dateEdited) run.fields.date = isoDate();
    }
    if (action === "resume") unlockAudio();
    const updated = changeRun(run,action,Date.now());
    if (!write(updated)) return;
    if (["start","next","prev"].includes(action)) announcePhase(p,updated);
    updateWakeLock();
    render();
  };

  if (initial.status === "ready") {
    const config = initial.config;
    const type = select(RUN_TYPES.map((name) => [name,name]),config.type);
    type.onchange = () => {
      if (recommended) initial.recommendedConfig ??= copy(recommended);
      const settings = { ...RUN_DEFAULTS, ...p.settings.runIntervals };
      initial.config = type.value === "Fractionné"
        ? {type:type.value,warm:settings.warm,cool:settings.cool,count:5,work:1,recovery:settings.recovery1}
        : {type:type.value, minutes:type.value === "Compétition 10 km" || type.value === "Test 5 km" ? 0 : 20,
          open:["Compétition 10 km","Test 5 km"].includes(type.value)};
      initial.phases = phasesFor(initial.config);
      save(); render();
    };
    box.append(field("Type de sortie",type));
    const total = element("p", "", "muted small");
    const intensity = element("div");
    const restore = button("Recharger les paramètres programmés",() => chooseConfig(true),"btn btn-ghost");
    const showTotal = () => {
      const min = totalSeconds(config);
      total.textContent = config.open ? "Durée libre · arrêtez le chrono à l’arrivée."
        : "Durée totale · " + mmss(min) + (config.max > config.minutes ? " · plage prévue " + config.minutes + "–" + config.max + " min" : "");
      if (initial.eventId) intensity.replaceChildren(runIntensities(config,false));
      restore.hidden = !differsFromPlan(config);
    };
    if (!config.open) {
      const grid = element("div", "", "form-grid");
      const specs = config.count ? [
        ["warm","Échauffement (min)",0,60],["count","Intervalles",1,60],["work","Effort (min)",0.1,60],
        ["recovery","Récupération (min)",0,60],["cool","Retour au calme (min)",0,60],
      ] : [["minutes","Durée (min)",0.1,240]];
      for (const [k,label,min,max] of specs) {
        const node = input("number",config[k],{min,max,step:k === "count" ? 1 : 0.1,inputmode:"decimal"});
        node.oninput = () => {
          if (node.value !== "" && node.validity.valid) {
            if (recommended) initial.recommendedConfig ??= copy(recommended);
            config[k] = +node.value;
            initial.phases = phasesFor(config);
            save(); showTotal();
          }
        };
        grid.append(field(label,node));
      }
      box.append(grid);
    }
    showTotal();
    const start = () => {
      if ([...box.querySelectorAll("input[type=number]")].some((node) => !node.reportValidity())) return;
      change("start");
    };
    box.append(total);
    if (initial.eventId) box.append(intensity,restore);
    box.append(button("Démarrer la course",start,"btn btn-primary btn-block"));
  } else {
    const phase = element("div","","runner-phase");
    const remaining = element("div","","clock num runner-time");
    const meta = element("div","","runner-meta");
    const next = element("div","","runner-next muted");
    remaining.setAttribute("aria-label","Temps restant");
    box.append(phase,remaining,meta,next);
    workoutView = {phase,remaining,meta,next, run:read};
    const controls = element("div","","button-row");
    if (["running","paused"].includes(initial.status)) {
      controls.append(
        button(initial.status === "paused" ? "Reprendre" : "Pause", () => change(initial.status === "paused" ? "resume" : "pause"),"btn btn-primary"),
        button("Phase précédente", () => change("prev")),button("Phase suivante", () => change("next")),
        button("+30 s", () => change("extend")));
      box.append(controls, button("Arrêter et préparer l’enregistrement",() => change("stop")));
    }
  }

  box.append(element("p","En arrière-plan ou écran verrouillé, le navigateur peut suspendre le son, la vibration et les scripts. Le chrono retrouve la phase correspondant aux échéances au retour.","small muted"));
  const form = element("details", "", "activity-details");
  form.open = ["stopped","complete"].includes(initial.status);
  const grid = element("div", "", "form-grid");
  const fields = initial.fields;
  const date = input("date",fields.date,{required:""});
  const surface = select([["Extérieur","Extérieur"],["Tapis","Tapis"]],fields.surface);
  date.oninput = () => { if (date.value) { fields.date = date.value; fields.dateEdited = true; save(); } };
  surface.onchange = () => { fields.surface = surface.value; save(); };
  grid.append(field("Date",date),field("Terrain",surface));
  const stats = element("p","","small muted");
  const paintStats = () => {
    stats.textContent = runStats(+fields.distance, fields.duration ? +fields.duration * 60 : runElapsed(read(),Date.now()) / 1000, +fields.moving * 60);
  };
  for (const [name,label,step,max,mode] of RUN_NUMBER_FIELDS) {
    const node = input("number",fields[name],{min:0,max,step,inputmode:mode});
    if (name === "duration" && initial.startedAt) node.placeholder = (runElapsed(initial,Date.now()) / 60000).toFixed(2);
    node.oninput = () => { if (!node.validity.badInput) { fields[name] = node.value; save(); paintStats(); } };
    grid.append(field(label,node));
  }
  const note = textArea(fields.note,"Observations de course");
  note.oninput = () => { fields.note = note.value; save(); };
  form.append(element("summary","Données de la sortie"),grid,stats,note,painEditor(initial,p));
  paintStats();
  form.append(button("Enregistrer la sortie", () => {
    if (initial.status === "running" || initial.status === "paused") { toast("Arrêtez le chrono avant d’enregistrer."); return; }
    if ([...grid.querySelectorAll("input")].some((node) => !node.reportValidity())) return;
    const seconds = fields.duration ? Math.round(+fields.duration * 60) : Math.round(runElapsed(initial,Date.now()) / 1000);
    if (seconds <= 0) { toast("Indiquez la durée de la sortie."); return; }
    if (+fields.moving * 60 > seconds + 0.5 || (fields.hrMax && +fields.hr > +fields.hrMax)) {
      toast("Vérifiez le temps de déplacement et les fréquences cardiaques."); return;
    }
    let partial = initial.status === "stopped" && !initial.config.open;
    if (partial && confirm("La sortie a atteint son objectif malgré l’arrêt du chronomètre ?")) partial = false;
    currentRunKey = null;
    const success = transaction((next, profile) => {
      const run = profile.runDrafts[key];
      if (!run) return;
      if (!profile.runs.some((entry) => entry.id === run.id)) profile.runs.push({
        id:run.id, date:new Date(fields.date + "T12:00:00").getTime(), programId:run.programId,eventId:run.eventId,
        type:run.config.type,surface:fields.surface,distance:fields.distance === "" ? null : +fields.distance,
        seconds,moving:fields.moving ? Math.round(+fields.moving * 60) : null,
        hr:fields.hr ? +fields.hr : null,hrMax:fields.hrMax ? +fields.hrMax : null,
        rpe:fields.rpe === "" ? null : +fields.rpe,note:fields.note,pains:run.pains,partial,
      });
      if (run.eventId) {
        const prog = profile.programs.find((program) => program.id === run.programId);
        const event = prog && planEntries(prog).find((entry) => entry.id === run.eventId);
        if (event) freezeEvent(prog,event);
      }
      delete profile.runDrafts[key];
    }, "Sortie enregistrée");
    if (!success) currentRunKey = key;
    updateWakeLock();
  },"btn btn-primary btn-block"));
  box.append(form);
  if (initial.status !== "running") box.append(button("Supprimer ce brouillon de course",() => {
    if (!confirm("Supprimer ce brouillon de course ?")) return;
    hiddenRunKey = key;
    currentRunKey = null;
    transaction((next, profile) => { delete profile.runDrafts[key]; });
    updateWakeLock();
  },"btn btn-ghost"));
  return box;
}

function announcePhase(p, run) {
  if (document.hidden) return;
  const phase = run.phases[run.index];
  if (!phase && run.status !== "complete") return;
  const kind = !phase ? "finish" : phase.name === "Effort rapide" ? "effort" : phase.name === "Récupération" ? "recovery" : "warning";
  const spoken = !phase ? "Séance terminée." : [
    phase.interval && phase.interval === phase.count && kind === "effort" ? "Dernier intervalle." : "",
    kind === "effort" ? "Accélère." : phase.name + ".",
    phase.seconds ? Math.round(phase.seconds / 6) / 10 + " minutes." : "",
    phase.interval && kind === "effort" ? "Intervalle " + phase.interval + " sur " + phase.count + "." : "",
  ].join(" ").trim();
  if (p.settings.runSound) tone(kind);
  if (p.settings.runVibration) navigator.vibrate?.(kind === "effort" ? [170,90,170] : kind === "recovery" ? [250] : [100]);
  if (p.settings.runVoice) speak(spoken);
}

function speak(phrase) {
  if (!window.speechSynthesis || document.hidden) return;
  const announcement = new SpeechSynthesisUtterance(phrase);
  announcement.lang = "fr-FR";
  speechSynthesis.cancel();
  speechSynthesis.speak(announcement);
}

function paintRun(now = Date.now()) {
  if (!workoutView) return;
  const run = workoutView.run();
  if (!run) return;
  const phase = run.phases[run.index];
  const remaining = run.status === "running" ? Math.max(0,run.end - now) : run.remaining;
  workoutView.phase.textContent = run.status === "complete" ? "Séance terminée" : run.status === "stopped" ? "Course arrêtée" : phase?.name ?? "";
  workoutView.remaining.textContent = phase?.open || ["stopped","complete"].includes(run.status)
    ? mmss(runElapsed(run,now) / 1000) : mmss(Math.ceil(remaining / 1000));
  workoutView.meta.textContent = [run.status === "paused" ? "Pause" : "",phase?.interval ? "Intervalle " + phase.interval + " / " + phase.count : "",
    phase?.intensity, "Écoulé " + mmss(runElapsed(run,now) / 1000)].filter(Boolean).join(" · ");
  const upcoming = run.phases[run.index+1];
  workoutView.next.textContent = upcoming && ["running","paused"].includes(run.status) ? "Ensuite · " + upcoming.name + " " + mmss(upcoming.seconds) : "";
}

let wakeLock, requestingWakeLock = false;
async function updateWakeLock() {
  const running = Object.values(P()?.runDrafts ?? {}).some((run) => run.status === "running");
  if (!running || document.hidden) {
    if (wakeLock && !wakeLock.released) await wakeLock.release().catch(() => {});
    wakeLock = null;
    return;
  }
  if (!navigator.wakeLock || requestingWakeLock || (wakeLock && !wakeLock.released)) return;
  try {
    requestingWakeLock = true;
    wakeLock = await navigator.wakeLock.request("screen");
  } catch {} finally { requestingWakeLock = false; }
}

let hiddenRunKey = null;
const warned = new Set();
function tickTimers(quiet = false) {
  if (!state || loadError) return;
  const now = Date.now();
  let changed = false, completed = false;
  for (const p of state.profiles) {
    const clock = p.restClock;
    if (clock?.state === "running" && clock.end <= now) {
      p.restClock = changeRest(clock,"tick",now);
      changed = true;
      if (!quiet && !document.hidden && p.id === state.active && now - clock.end < 2000) {
        if (p.settings.restSound) tone("rest");
        if (p.settings.restVibration) navigator.vibrate?.([180,90,180]);
      }
    }
    for (const [key,run] of Object.entries(p.runDrafts)) {
      if (run.status !== "running") continue;
      const updated = advanceRun(run,now);
      const foreground = !quiet && !document.hidden && p.id === state.active;
      if (updated !== run) {
        const previousEnd = run.end;
        Object.assign(run,updated);
        changed = true;
        completed ||= updated.status === "complete";
        if (foreground && now - previousEnd < 2000) announcePhase(p,updated);
      } else if (foreground && run.end !== null && run.end - now <= 5000 && run.phases[run.index+1]?.name === "Effort rapide") {
        const warning = run.id + ":" + run.index + ":" + run.end;
        if (!warned.has(warning)) {
          warned.add(warning);
          if (p.settings.runSound) tone("warning");
          if (p.settings.runVoice) speak("Attention, prochain intervalle dans cinq secondes.");
        }
      }
    }
  }
  if (changed) save();
  if (completed) updateWakeLock();
  if (completed && workoutView) render();
  else { paintRest(now); paintRun(now); }
}

function displayDate(date) {
  return new Intl.DateTimeFormat("fr",{weekday:"short",day:"numeric",month:"short",year:"numeric"})
    .format(new Date(date + "T12:00:00"));
}

function freezeEvent(program, entry) {
  (program.adjustments ??= {})[entry.id] = {...program.adjustments[entry.id],date:entry.date,
    ...(entry.originalDate !== entry.date && !entry.fixed ? {origin:entry.originalDate} : {}),fixed:true};
}

function planStatus(p, program, entry) {
  if (entry.status === "moved") return "moved";
  const list = entry.kind === "run" ? p.runs : p.history;
  const completed = list.find((item) => item.programId === program.id && item.eventId === entry.id);
  if (completed) return completed.partial ? "partial" : "done";
  if (entry.status) return entry.status;
  if (entry.kind === "rest") return "rest";
  return entry.date < isoDate() && !entry.optional ? "missed" : "planned";
}

function runningProgram(p) {
  const active = programFor(p);
  if (isHybrid(active)) return active;
  return p.programs.find((program) => program.id === HYBRID && !program.archived)
    ?? p.programs.find((program) => !program.archived && isHybrid(program));
}

function preparationWeeks() {
  return WEEK_PLAN.map((_,index) => {
    const date = addDays(START,index * 7);
    return [date,"Semaine " + (index + 1) + " · " + displayDate(date)];
  });
}

function plannedRunConfig(p,entry) {
  return runConfig(entry,{...RUN_DEFAULTS,...p.settings.runIntervals});
}

function nextScheduledRun(p,program) {
  const today = isoDate();
  const entry = planEntries(program).find((event) => event.kind === "run" &&
    event.date >= today && planStatus(p,program,event) === "planned");
  const card = element("section","","card stack");
  const heading = element("h2","Prochaine course programmée");
  heading.id = "nextScheduledRun";
  card.setAttribute("aria-labelledby",heading.id);
  card.append(heading);
  if (entry) {
    card.append(element("p",entry.label + " · " + (entry.date === today ? "Aujourd’hui" : displayDate(entry.date))),
      element("p",[entry.preparatory ? "Séance préparatoire" : "Semaine " + entry.week,entrySummary(p,entry)]
        .join(" · "),"muted"));
    card.append(button("Voir dans le programme",() => scheduledRunSheet(program.id,
      entry.preparatory ? "preparation" : addDays(START,(entry.week - 1) * 7))));
  } else card.append(element("p","Aucune course à venir dans le planning.","muted"));
  return card;
}

function scheduledRunSheet(programId,selectedWeek) {
  const p = P(), program = p.programs.find((item) => item.id === programId);
  const today = isoDate(), weeks = preparationWeeks();
  const currentWeek = Math.floor(daysBetween(START,today)/7) + 1;
  const raceDays = daysBetween(today,RACE);
  const weekLabel = currentWeek < 1 ? "Début du programme le " + displayDate(START)
    : currentWeek > weeks.length ? "Calendrier des " + weeks.length + " semaines terminé"
    : "Semaine actuelle " + currentWeek + " sur " + weeks.length;
  const raceLabel = raceDays > 0 ? raceDays + (raceDays === 1 ? " jour" : " jours") + " avant le 10 km"
    : raceDays === 0 ? "Compétition 10 km aujourd’hui" : "Date du 10 km passée";
  const {panel,close} = sheet("Course programmée");
  const week = select([...weeks,["preparation","Séances préparatoires"]],selectedWeek ??
    weeks[Math.max(0,Math.min(currentWeek - 1,weeks.length - 1))][0]);
  const list = element("div","","stack");
  const runs = planEntries(program).filter((entry) => entry.kind === "run" && entry.status !== "moved");
  const paint = () => {
    const number = weeks.findIndex(([date]) => date === week.value) + 1;
    const entries = runs.filter((entry) => number ? entry.week === number : entry.preparatory);
    list.replaceChildren();
    if (!entries.length) list.append(element("p",number ? "Aucune course cette semaine." : "Aucune séance préparatoire.","muted"));
    for (const entry of entries) {
      const status = planStatus(p,program,entry);
      const card = element("article","","card stack");
      card.append(element("h3",entry.label),
        element("p",[displayDate(entry.date),entrySummary(p,entry),STATUS[status]].join(" · "),"muted"));
      if (entry.date !== entry.originalDate && (!entry.fixed || entry.origin)) {
        card.append(element("p","Reportée du " + displayDate(entry.originalDate),"small muted"));
      }
      const actions = element("div","","button-row");
      if (!["done","partial","skipped"].includes(status)) {
        actions.append(button("Ouvrir",() => {
          close();
          openScheduledRun(program,entry);
        },"btn btn-primary"));
      }
      if (!entry.race && !["done","partial"].includes(status) &&
          (entry.date !== today || status === "skipped") && (!entry.preparatory || today < START)) {
        actions.append(button("Reporter à aujourd’hui",() => {
          const conflict = planConflict(program,entry,today);
          if (conflict && !confirm("Séance exigeante proche · " + conflict.label + " le " +
              displayDate(conflict.date) + ". Confirmer le report à aujourd’hui ?")) return;
          if (!savePlanMove(program,entry,today)) return;
          close();
          openScheduledRun(program,{...entry,date:today});
        }));
      }
      if (actions.children.length) card.append(actions);
      list.append(card);
    }
  };
  week.onchange = paint;
  panel.append(element("p",weekLabel,"schedule-context"),element("p",raceLabel + " · " + displayDate(RACE),"muted schedule-context"),
    field("Semaine de préparation",week),list,
    button("+ Ajouter une séance préparatoire",() => preparatoryRunSheet(programId)));
  paint();
}

function preparatoryRunSheet(programId) {
  const {panel,close} = sheet("Ajouter une séance préparatoire");
  const lastDate = addDays(START,-1);
  const date = input("date",[isoDate(),lastDate].sort()[0],{required:"",max:lastDate});
  const type = select(["Footing facile","Sortie longue","Fractionné"].map((label) => [label,label]),"Footing facile");
  const minutes = input("number",20,{required:"",min:1,max:240,inputmode:"numeric"});
  const count = input("number",5,{required:"",min:1,max:60,inputmode:"numeric"});
  const work = input("number",1,{required:"",min:0.1,max:60,step:0.1,inputmode:"decimal"});
  const duration = field("Durée (min)",minutes);
  const intervals = element("div","","form-grid");
  intervals.append(field("Intervalles",count),field("Effort (min)",work));
  const paint = () => {
    const interval = type.value === "Fractionné";
    duration.hidden = interval;
    intervals.hidden = !interval;
  };
  type.onchange = paint;
  panel.append(element("p","Choisissez une date avant le " + displayDate(START) + ".","muted"),
    field("Date",date),field("Type de sortie",type),duration,intervals,
    button("Ajouter au planning",() => {
      const interval = type.value === "Fractionné";
      const fields = interval ? [date,count,work] : [date,minutes];
      if (fields.some((control) => !control.reportValidity())) return;
      const success = transaction((next,profile) => {
        const program = profile.programs.find((item) => item.id === programId);
        (program.events ??= []).push({id:uid(),kind:"run",preparatory:true,date:date.value,label:type.value,
          spec:interval ? [+count.value,+work.value] : +minutes.value,
          interval,long:type.value === "Sortie longue"});
      },"Séance préparatoire ajoutée");
      if (success) { close(); scheduledRunSheet(programId,"preparation"); }
    },"btn btn-primary"));
  paint();
}

function entrySummary(p,entry) {
  if (entry.race) return "10 km";
  if (entry.kind !== "run") return entry.light ? "Version allégée" : entry.optional ? "Facultatif" : "";
  const config = plannedRunConfig(p,entry);
  return (config.count ? config.count + " × " + config.work + " min · total " : "") + mmss(totalSeconds(config)) +
    (config.max > config.minutes ? "–" + mmss(config.max * 60) : "") + (entry.optional ? " · facultatif" : "");
}

function viewAgenda() {
  const p = P(), program = programFor(p);
  const wrap = element("div", "", "page-space stack");
  if (program.mode === "calendar") {
    const plan = planEntries(program);
    const date = isoDate();
    agendaWeek ??= isHybrid(program) && date < START ? START : monday(date);
    wrap.append(section("Planning prévisionnel"));
    const controls = element("div", "", "calhead button-row");
    const previous = button("‹", () => { agendaWeek = addDays(agendaWeek,-7); render(); });
    previous.setAttribute("aria-label","Semaine précédente");
    const next = button("›", () => { agendaWeek = addDays(agendaWeek,7); render(); });
    next.setAttribute("aria-label","Semaine suivante");
    const caption = element("div", displayDate(agendaWeek), "m");
    controls.append(previous,caption,next);
    wrap.append(controls);
    if (isHybrid(program)) {
      const week = select([["","Choisir une semaine"],...preparationWeeks()],agendaWeek);
      week.setAttribute("aria-label","Semaine de préparation");
      week.onchange = () => { if (week.value) { agendaWeek = week.value; render(); } };
      wrap.append(week);
      const n = Math.floor(daysBetween(START,agendaWeek)/7) + 1;
      if (n > 0 && n < 16) wrap.append(button("Ajuster le volume de cette semaine", () => adjustWeek(program,n)));
    } else wrap.append(button("+ Planifier une séance", () => scheduleSession(program)));
    for (let n=0;n<7;n++) {
      const day = addDays(agendaWeek,n);
      const entries = plan.filter((entry) => entry.date === day);
      const card = element("article", "", "card agenda-forecast" + (day === date ? " today" : ""));
      card.append(element("h3",displayDate(day)));
      const actual = p.history.filter((item) => isoDate(item.date) === day && !item.eventId);
      const actualRuns = p.runs.filter((item) => isoDate(item.date) === day && !item.eventId);
      if (!entries.length && !actual.length && !actualRuns.length) card.append(element("p","Repos","muted small"));
      for (const entry of entries) {
        const status = planStatus(p,program,entry);
        const row = element("div","","agenda-entry");
        const label = element("strong", entry.label + (entry.race ? " · compétition" : ""));
        const meta = element("p",[
          STATUS[status],entrySummary(p,entry),entry.movedTo ? "au " + displayDate(entry.movedTo) : "",
          entry.originalDate && entry.originalDate !== entry.date && (!entry.fixed || entry.origin) ? "reportée du " + displayDate(entry.originalDate) : "",
        ].filter(Boolean).join(" · "),"small muted");
        row.append(label,meta);
        const buttons = element("div","","button-row");
        if (entry.kind !== "rest" && !["done","partial","moved","skipped"].includes(status)) {
          buttons.append(button("Ouvrir", () => {
            pickedEvent = entry.id; pickedSession = null; currentRunKey = null; hiddenRunKey = null; navigate("seance");
          }));
        }
        if (entry.kind !== "rest" && !entry.race && !["done","partial","moved"].includes(status)) {
          buttons.append(button("Replanifier",() => replan(program,entry)));
          if (status !== "skipped") buttons.append(button("Ignorer", () => {
            (program.adjustments ??= {})[entry.id] = {...program.adjustments[entry.id],status:"skipped"};
            save(); render();
          }, "btn btn-ghost"));
        }
        row.append(buttons);
        card.append(row);
      }
      for (const item of [...actual,...actualRuns]) card.append(element("p",
        (item.sessionName ?? item.type) + " · " + STATUS[item.partial ? "partial" : "done"],"small"));
      wrap.append(card);
    }
  } else wrap.append(element("p","Ce programme avance dans l’ordre de la rotation. Le mode calendaire est disponible dans les réglages.","small muted"));
  wrap.append(viewPastAgenda());
  return wrap;
}

function adjustWeek(program,n) {
  const {panel,close} = sheet("Ajuster la semaine " + n);
  program.weeks ??= {};
  const initial = program.weeks[n] ?? {};
  const repeat = select([["","Suivre la semaine prévue"],...Array.from({length:n-1},(_,i) => [i+1,"Répéter la semaine " + (i+1)])],initial.repeat);
  const volume = select([[100,"100 %"],[85,"85 %"],[75,"75 %"],[60,"60 %"]],Math.round((initial.factor ?? 1) * 100));
  panel.append(field("Programme de la semaine",repeat),field("Volume de course",volume),
    element("p","Le changement s’applique aux sorties à venir. Les dates suivantes restent en place.","small muted"),
    button("Appliquer",() => {
      program.weeks[n] = {repeat:repeat.value ? +repeat.value : null,factor:+volume.value/100};
      save(); close(); render();
    },"btn btn-primary"));
}

function savePlanMove(program,entry,date) {
  return transaction((next,profile) => {
    const target = profile.programs.find((item) => item.id === program.id);
    (target.adjustments ??= {})[entry.id] = {date,origin:entry.originalDate};
    if (entry.kind === "run" && date === isoDate()) {
      const draft = profile.runDrafts[draftKey(program.id,"run","",entry.id)];
      if (draft?.status === "ready" && !draft.fields.dateEdited) draft.fields.date = date;
    }
  },"Séance reportée");
}

function replan(program,entry) {
  const {panel,close} = sheet("Replanifier · " + entry.label);
  const date = input("date",entry.date,{required:"",...(entry.preparatory ? {max:addDays(START,-1)} : {})});
  const warning = element("p", "", "small muted");
  const check = () => {
    const conflict = date.value && planConflict(program,entry,date.value);
    warning.textContent = conflict ? "Séance exigeante proche · " + conflict.label + " le " + displayDate(conflict.date) +
      ". Essayez de laisser au moins un jour complet entre ces efforts." : "Aucune autre séance exigeante à moins de deux jours sur ce planning.";
    return conflict;
  };
  date.oninput = check;
  const candidates = element("div", "", "button-row");
  const start = [isoDate(),entry.date].sort().at(-1);
  for (let i=0;i<8;i++) {
    const option = addDays(start,i);
    if (option !== entry.date && (!date.max || option <= date.max) && !planConflict(program,entry,option)) {
      candidates.append(button(displayDate(option), () => { date.value = option; check(); }));
      if (candidates.children.length >= 3) break;
    }
  }
  panel.append(field("Nouvelle date",date),candidates,warning,button("Confirmer le report", () => {
    if (!date.reportValidity()) return;
    if (check() && !confirm("Conserver cette date malgré la proximité avec une autre séance exigeante ?")) return;
    const previousWeek = agendaWeek;
    agendaWeek = monday(date.value);
    if (savePlanMove(program,entry,date.value)) close();
    else agendaWeek = previousWeek;
  },"btn btn-primary"));
  check();
}

function scheduleSession(program) {
  const {panel,close} = sheet("Planifier une séance");
  if (!program.sessions.length) {
    panel.append(element("p","Ajoutez d’abord une séance au programme."));
    return;
  }
  const session = select(program.sessions.map((s) => [s.id,s.name]),program.sessions[0].id);
  const date = input("date",isoDate(),{required:""});
  panel.append(field("Séance",session),field("Date",date),button("Planifier",() => {
    if (!date.reportValidity()) return;
    (program.events ??= []).push({id:uid(),sessionId:session.value,date:date.value});
    agendaWeek = monday(date.value);
    save(); close(); render();
  },"btn btn-primary"));
}

function viewHistory() {
  const p = P();
  const view = element("div","","stack page-space");
  view.append(section("Course à pied"));
  view.append(button("+ Enregistrer une sortie passée",() => {
    currentRunKey = "saisie-" + uid();
    openRunDraft(p,currentRunKey,null,null);
    hiddenRunKey = null;
    navigate("seance");
    $(".run-card details").open = true;
    $(".run-card").scrollIntoView();
  }));
  if (!p.runs.length) view.append(element("p","Aucune sortie enregistrée.","muted small"));
  for (const run of [...p.runs].sort((a,b) => b.date-a.date)) {
    const card = element("details","","card");
    const heading = element("summary",fmtDate(run.date) + " · " + run.type + (run.partial ? " · partielle" : ""));
    card.append(heading,element("p",[run.eventId ? "Course programmée" : "Course libre",run.surface,
      run.distance != null ? run.distance + " km" : "",mmss(run.seconds)].filter(Boolean).join(" · ")),
      element("p",runStats(run.distance,run.seconds,run.moving),"small muted"));
    if (run.hr != null || run.hrMax != null || run.rpe != null) card.append(element("p",[
      run.hr != null ? run.hr + " bpm moy." : "",run.hrMax != null ? run.hrMax + " bpm max." : "",run.rpe != null ? "Effort " + run.rpe + "/10" : "",
    ].filter(Boolean).join(" · "),"small"));
    if (run.note) card.append(element("p",run.note));
    for (const pain of run.pains ?? []) card.append(element("p",pain.zone + " · " + pain.phase + " · " + pain.level + "/10","small"));
    card.append(button("Supprimer",() => {
      if (confirm("Supprimer cette sortie ?")) transaction((next, profile) => { profile.runs = profile.runs.filter((item) => item.id !== run.id); });
    },"btn btn-ghost"));
    view.append(card);
  }
  view.append(viewStrengthHistory());
  return view;
}

function chart(data, label, value, format, fixedRange) {
  const figure = element("div","","chart");
  if (!data.length) return element("p","Aucune mesure disponible.","small muted");
  const values = data.map(value);
  const min = fixedRange?.[0] ?? Math.min(...values);
  const max = fixedRange?.[1] ?? Math.max(...values);
  const canvas = element("canvas");
  canvas.width = 620; canvas.height = 140;
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label",label);
  const ctx = canvas.getContext("2d");
  const style = getComputedStyle(document.documentElement);
  ctx.strokeStyle = style.getPropertyValue("--line");
  ctx.lineWidth = 2;
  for (const y of [15,70,125]) { ctx.beginPath(); ctx.moveTo(12,y); ctx.lineTo(608,y); ctx.stroke(); }
  const points = values.map((n,i) => [15 + i*590/Math.max(1,values.length-1),125 - (min === max ? 0.5 : (n-min)/(max-min))*110]);
  ctx.strokeStyle = ctx.fillStyle = style.getPropertyValue("--accent");
  ctx.lineWidth = 3;
  ctx.beginPath();
  points.forEach(([x,y],i) => { if (i) ctx.lineTo(x,y); else ctx.moveTo(x,y); });
  ctx.stroke();
  for (const [x,y] of points) { ctx.beginPath(); ctx.arc(x,y,4,0,Math.PI*2); ctx.fill(); }
  const facts = element("details","","activity-details");
  facts.append(element("summary","Valeurs du graphique"));
  const list = element("ul");
  for (const [i,item] of data.entries()) list.append(element("li",fmtDate(item.date) + " · " + format(values[i],item)));
  facts.append(list);
  figure.append(canvas,facts);
  return figure;
}

function viewProgress() {
  const p = P(), program = p.programs.find((prog) => isHybrid(prog) && !prog.archived);
  const out = element("div","","page-space stack");
  const now = isoDate(), week = monday(now);
  const current = p.runs.filter((run) => isoDate(run.date) >= week && isoDate(run.date) <= now);
  const km = current.reduce((sum,run) => sum + (+run.distance || 0),0);
  const duration = current.reduce((sum,run) => sum + run.seconds,0);
  const fmt = (n) => n.toLocaleString("fr",{maximumFractionDigits:2});
  const summary = element("div","","card stack");
  summary.append(element("h2","Course à pied"),
    element("p","Cette semaine · " + fmt(km) + " km · " + mmss(duration) + " · " + current.length + " sortie(s)"));
  const days = daysBetween(now,RACE);
  const elapsedWeek = Math.floor(daysBetween(START,now)/7) + 1;
  summary.append(element("p", days < 0 ? "Compétition · 3 avril 2027" : days === 0 ? "Compétition aujourd’hui · 10 km" :
    days + " j avant le 10 km du 3 avril 2027","small muted"));
  if (program) {
    const entries = planEntries(program).filter((entry) => !entry.optional && entry.kind !== "rest" && entry.status !== "moved" && entry.date <= now);
    const completed = entries.filter((entry) => planStatus(p,program,entry) === "done").length;
    const partial = entries.filter((entry) => planStatus(p,program,entry) === "partial").length;
    const expected = entries.filter((entry) => entry.date < now || ["done","partial","skipped"].includes(planStatus(p,program,entry))).length;
    summary.append(element("p", elapsedWeek < 1 ? "Préparation 16 semaines · débute le 14 décembre" :
      "Préparation · semaine " + Math.min(elapsedWeek,16) + " / 16", "small muted"));
    summary.append(element("p","Assiduité · " + completed + " complète(s), " + partial + " partielle(s) sur " + expected + " séance(s) échue(s)","small muted"));
  }
  const runs = [...p.runs].sort((a,b) => a.date-b.date);
  const recentWeeks = Array.from({length:8},(_,i) => {
    const from = addDays(week,(i-7)*7);
    const selected = runs.filter((run) => monday(isoDate(run.date)) === from);
    return {date:new Date(from + "T12:00:00").getTime(),km:selected.reduce((sum,run) => sum+(run.distance ?? 0),0),
      seconds:selected.reduce((sum,run) => sum+run.seconds,0)};
  });
  out.append(summary);
  const trends = element("div","","card stack");
  trends.append(element("h2","Distance et durée hebdomadaires"),chart(recentWeeks,"Distance parcourue par semaine",(x) => x.km,
    (n,item) => fmt(n) + " km · " + mmss(item.seconds)));
  const measured = runs.filter((run) => run.distance > 0 && run.seconds > 0);
  const latest = measured.slice(-12);
  trends.append(element("h2","Évolution de l’allure"),chart(latest,"Allure moyenne des sorties",(run) => (run.moving || run.seconds)/run.distance,
    (pace,run) => mmss(pace) + " min/km · " + run.surface));
  const recentComparable = runs.findLast((run) => run.hr && run.rpe != null);
  const comparable = recentComparable ? runs.filter((run) => run.hr && run.rpe === recentComparable.rpe &&
    run.surface === recentComparable.surface && run.type === recentComparable.type).slice(-12) : [];
  trends.append(element("h2","Fréquence cardiaque à effort comparable"));
  if (recentComparable) trends.append(element("p",recentComparable.type + " · " + recentComparable.surface + " · effort " + recentComparable.rpe + "/10","small muted"));
  trends.append(chart(comparable,"Fréquence cardiaque moyenne à effort perçu comparable",(run) => run.hr,
    (n) => n + " bpm"));
  const records = element("div","","card stack");
  records.append(element("h2","Records sur 5 km et 10 km"));
  for (const distance of [5,10]) {
    const best = measured.filter((run) => run.distance === distance && !run.partial).sort((a,b) => a.seconds-b.seconds)[0];
    records.append(element("p", distance + " km · " + (best ? mmss(best.seconds) + " · " + fmtDate(best.date) : "aucune sortie à cette distance"),"small"));
  }
  const recent5 = measured.findLast((run) => run.distance === 5 && !run.partial && daysBetween(isoDate(run.date),now) >= 0 &&
    daysBetween(isoDate(run.date),now) <= 56);
  if (recent5) {
    const low = recent5.seconds * 2 ** 1.06, high = recent5.seconds * 2 ** 1.10;
    records.append(element("p", "Projection 10 km d’après le 5 km du " + fmtDate(recent5.date) + " · " + mmss(low) + " à " + mmss(high) +
      ". Estimation indicative selon l’endurance, le parcours et la récupération.", "small muted"));
  }
  if (elapsedWeek >= 5 && !recent5) {
    records.append(element("p","Si l’adaptation est terminée et que les douleurs et la récupération le permettent, vous pouvez enregistrer un test facultatif de 5 km.", "small muted"));
    records.append(button("Préparer un test de 5 km",() => {
      currentRunKey = "test-5km-" + uid();
      openRunDraft(p,currentRunKey,null,null);
      const draft = p.runDrafts[currentRunKey];
      draft.config = {type:"Test 5 km",minutes:0,open:true};
      draft.phases = phasesFor(draft.config);
      draft.fields.distance = "5";
      save(); navigate("seance");
    }));
  }
  out.append(trends,records,strengthProgress(p));
  const pains = painEntries(p);
  const painCard = element("div","","card stack");
  painCard.append(element("h2","Évolution des douleurs"));
  if (pains.length) {
    const opts = [...new Set(pains.map((pain) => pain.zone))];
    const zones = select(opts.map((name) => [name,name]),opts[0]);
    zones.setAttribute("aria-label","Articulation ou zone");
    const trace = element("div");
    const draw = () => {
      trace.replaceChildren(chart(pains.filter((pain) => pain.zone === zones.value).slice(-30),"Intensité de la douleur sur 10",
        (pain) => +pain.level, (n,pain) => n + "/10 · " + pain.exercise + " · " + pain.phase,[0,10]));
      const history = element("ul","","small");
      for (const pain of pains.filter((item) => item.zone === zones.value).slice(-10).reverse()) {
        history.append(element("li",fmtDate(pain.date) + " · " + pain.exercise + " · " + pain.phase + " · " + pain.level + "/10"));
      }
      trace.append(history);
    };
    zones.onchange = draw;
    painCard.append(zones,trace);
    draw();
  } else painCard.append(element("p","Aucune douleur renseignée.","muted small"));
  out.append(painCard);
  return out;
}

function copyGoals(p, oldId, newId) {
  for (const [key,goal] of Object.entries(p.goals)) {
    const [exId,move,brand] = JSON.parse(key);
    if (exId === oldId) p.goals[JSON.stringify([newId,move,brand])] = copy(goal);
  }
}

function duplicateSession(p, session) {
  return {...copy(session),id:uid(),name:session.name + " (copie)",
    exercises:session.exercises.map((ex) => {
      const id = uid();
      copyGoals(p,ex.id,id);
      return {...copy(ex),id};
    })};
}

function programSettings(p) {
  const active = programFor(p);
  const wrap = element("div", "", "stack");
  const box = element("div", "", "card stack");
  wrap.append(section("Programmes"),box);
  const choice = select(p.programs.map((program) => [program.id,program.name + (program.archived ? " · archivé" : "")]),active.id);
  choice.onchange = () => {
    const program = p.programs.find((prog) => prog.id === choice.value);
    if (program.archived && !confirm("Réactiver ce programme archivé ?")) { choice.value = active.id; return; }
    program.archived = false;
    p.activeProgram = program.id;
    resetSelection(); save(); render();
  };
  const name = input("text",active.name);
  name.onchange = () => { if (name.value.trim()) { active.name = name.value.trim(); save(); render(); } };
  const mode = select([["rotation","Rotation permanente"],["calendar","Planning calendaire"]],active.mode);
  mode.onchange = () => { active.mode = mode.value; resetSelection(); save(); render(); };
  box.append(field("Programme actif",choice),field("Nom du programme",name),field("Mode",mode));
  const controls = element("div","","button-row");
  controls.append(button("+ Nouveau programme",() => {
    const label = prompt("Nom du programme")?.trim();
    if (!label) return;
    const id = uid();
    p.programs.push({id,name:label,mode:"rotation",rotation:0,sessions:[],events:[],adjustments:{},weeks:{}});
    p.activeProgram = id;
    resetSelection(); save(); render();
  }),button("Dupliquer",() => {
    const duplicated = {...copy(active), id:uid(),name:active.name + " (copie)",archived:false};
    const ids = new Map();
    duplicated.sessions = active.sessions.map((session) => {
      const newSession = {...duplicateSession(p,session),name:session.name};
      ids.set(session.id,newSession.id);
      return newSession;
    });
    duplicated.events = (duplicated.events ?? []).map((e) => ({...e,sessionId:ids.get(e.sessionId)}));
    p.programs.push(duplicated);
    p.activeProgram = duplicated.id;
    resetSelection(); save(); render();
  }),button("Archiver",() => {
    const next = p.programs.find((program) => program !== active && !program.archived);
    if (!next) { toast("Gardez au moins un programme actif."); return; }
    if (!confirm("Archiver « " + active.name + " » ?")) return;
    active.archived = true; p.activeProgram = next.id;
    resetSelection(); save(); render();
  }));
  box.append(controls);
  if (active.mode === "calendar" && !isHybrid(active)) box.append(button("+ Planifier une séance",() => scheduleSession(active)));
  if (active.mode === "calendar" && isHybrid(active)) {
    const schedule = element("details","","activity-details");
    schedule.append(element("summary","Jours habituels de préparation"));
    const days = ["Lundi","Mardi","Mercredi","Jeudi","Vendredi","Samedi","Dimanche"];
    const grid = element("div","","form-grid");
    for (const [key,label] of [["upperA","Haut A"],["quality","Course du mardi"],["legs","Jambes"],["upperB","Haut B"],["easy","Footing facile"],["long","Sortie longue"]]) {
      const control = select(days.map((day,index) => [index,day]),active.days[key]);
      control.onchange = () => {
        for (const event of planEntries(active)) {
          if (event.slot === key && ["done","partial"].includes(planStatus(p,active,event))) {
            freezeEvent(active,event);
          }
        }
        active.days[key] = +control.value;
        save(); render();
      };
      grid.append(field(label,control));
    }
    schedule.append(grid,element("p","La semaine de compétition conserve les séances allégées et la course du samedi.","small muted"));
    box.append(schedule);
  }
  return wrap;
}

function renameBrand(p,from,to) {
  p.history.forEach((h) => { if (h.brand === from) h.brand = to; });
  for (const key of Object.keys(p.setups)) {
    if (!key.startsWith(from + "§")) continue;
    p.setups[to + key.slice(from.length)] = p.setups[key];
    delete p.setups[key];
  }
  for (const key of Object.keys(p.goals)) {
    const [exercise,move,brand] = JSON.parse(key);
    if (brand !== from) continue;
    p.goals[JSON.stringify([exercise,move,to])] = p.goals[key];
    delete p.goals[key];
  }
  for (const [key,draft] of Object.entries(p.drafts)) {
    if (draft.brand !== from) continue;
    draft.brand = to;
    const newKey = draftKey(draft.programId,draft.sessionId,to,draft.eventId ?? "");
    if (p.drafts[newKey]) {
      state.conflicts.push({id:uid(),path:["profiles",{id:p.id},"drafts",newKey],local:p.drafts[newKey],remote:draft});
    } else p.drafts[newKey] = draft;
    delete p.drafts[key];
  }
}

function updateDraftGoals(item,goal,light) {
  const existing = item.sets.filter((set) => !set.drop);
  const untouched = !item.customSets && !existing.some((set) => set.done || set.w !== "" || set.r !== "" || set.rir !== "") && !item.sets.some((set) => set.drop);
  if (untouched) {
    const count = light ? Math.max(1,targetSets(goal)-1) : targetSets(goal);
    item.sets = Array.from({length:count}, (_,i) => newSet(goal,i));
  } else {
    for (const [i,set] of existing.entries()) {
      if (set.done) continue;
      const proposal = newSet(goal,i);
      set.suggestedW = proposal.suggestedW;
      set.suggestedR = proposal.suggestedR;
    }
  }
  item.setup = goal.setup ?? item.setup;
}

function goalEditor(p,ex,brand,apply) {
  const {panel,close} = sheet("Objectifs · " + ex.name + " · " + brand);
  const key = goalKey(ex,brand);
  const goal = goalFor(p,ex,brand);
  const grid = element("div","","form-grid");
  const sets = input("number",goal.sets,{min:1,max:100,step:1,required:"",inputmode:"numeric"});
  if (sets.value === "") sets.value = targetSets(goal);
  const reps = input("text",goal.reps,{placeholder:"8–12 ou 7,7,6,6"});
  const weight = input("number",goal.weight,{min:0,step:"any",inputmode:"decimal"});
  const step = input("number",goal.step,{min:0.01,step:"any",inputmode:"decimal",placeholder:p.settings.step});
  const rest = input("number",goal.rest,{min:1,max:3600,step:1,inputmode:"numeric",placeholder:p.settings.rest});
  const setup = input("text",goal.setup ?? p.setups[setupKey(brand,ex.name)],{placeholder:"Siège, dossier, cran…"});
  grid.append(field("Séries",sets),field("Répétitions",reps),field("Charge cible (kg)",weight),
    field("Pas de progression (kg)",step),field("Repos (s)",rest),field("Réglages machine",setup));
  panel.append(grid);
  if (ex.weight != null) panel.append(element("p","Ancienne charge générique conservée · " + ex.weight + " kg. Choisissez la charge adaptée à cette machine.","small muted"));
  const error = element("p","","small");
  panel.append(error,button("Enregistrer les objectifs",() => {
    if ([sets,weight,step,rest].some((node) => !node.reportValidity())) return;
    try {
      const updated = {sets:+sets.value,reps:parseReps(reps.value),
        weight:weight.value === "" ? null : +weight.value, step:step.value === "" ? null : +step.value,
        rest:rest.value === "" ? null : +rest.value, setup:setup.value};
      updated.sets = targetSets(updated);
      p.goals[key] = updated;
      p.setups[setupKey(brand,ex.name)] = updated.setup;
      if (apply) apply(updated);
      else {
        for (const draft of Object.values(p.drafts)) {
          if (draft.brand !== brand) continue;
          for (const item of [...draft.items,...Object.values(draft.alternatives ?? {})]) {
            if (item.templateId === ex.id && item.movementId === ex.movementId) updateDraftGoals(item,updated,draft.light);
          }
        }
      }
      if (save()) { close(); render(); }
    } catch (issue) { error.textContent = issue.message; }
  },"btn btn-primary"));
}

function exEditor(session) {
  const p = P();
  const box = element("div","","stack ex-editor");
  const brand = select(p.brands.map((b) => [b,b]),p.lastBrand);
  box.append(field("Marque des objectifs",brand));
  const editors = element("div","","stack");
  box.append(editors);
  const paint = () => {
    editors.replaceChildren();
    for (const [i,ex] of session.exercises.entries()) {
      const card = element("div","","exrow stack");
      const name = input("text",ex.name,{"aria-label":"Nom de l’exercice"});
      name.onchange = () => {
        const renamed = name.value.trim();
        if (!renamed) { name.value = ex.name; return; }
        ex.movementId ??= movementId(ex.name);
        ex.name = renamed;
        save(); paint();
      };
      const controls = element("div","","button-row");
      for (const [offset,label] of [[-1,"Monter"],[1,"Descendre"]]) {
        if (!session.exercises[i+offset]) continue;
        controls.append(button(label,() => {
          session.exercises.splice(i+offset,0,session.exercises.splice(i,1)[0]); save(); paint();
        },"btn btn-ghost"));
      }
      controls.append(button("Retirer",() => {
        if (confirm("Retirer « " + ex.name + " » du programme ?")) { session.exercises.splice(i,1); save(); paint(); }
      },"btn btn-ghost"));
      if (session.exercises[i+1]) controls.append(button(ex.link ? "Défaire le superset" : "Enchaîner avec le suivant",() => {
        ex.link = !ex.link; save(); paint();
      }, ex.link ? "btn btn-primary" : "btn"));
      card.append(name,controls);
      for (const variant of [ex,...(ex.variants ?? [])]) {
        const selected = {...ex,name:variant.name,movementId:variant.movementId ?? movementId(variant.name)};
        const goal = goalFor(p,selected,brand.value);
        card.append(button((variant === ex ? "Objectifs" : variant.name) + " · " + targetLabel(goal),
          () => goalEditor(p,selected,brand.value)));
      }
      editors.append(card);
    }
  };
  brand.onchange = paint;
  paint();
  box.append(button("+ Ajouter des exercices",() => addExSheet(session)));
  return box;
}

function preferenceSettings(p) {
  const box = element("div","","card stack");
  const theme = select([["auto","Automatique"],["light","Clair"],["dark","Sombre"]],p.settings.theme);
  theme.onchange = () => { p.settings.theme = theme.value; save(); render(); };
  box.append(field("Thème",theme));
  const alerts = element("details","","activity-details");
  alerts.append(element("summary","Sons, annonces et vibrations"));
  for (const [key,label] of [
    ["restSound","Repos · son"],["restVibration","Repos · vibration"],["runVoice","Course · annonces en français"],
    ["runSound","Course · bips"],["runVibration","Course · vibration"],
  ]) {
    const toggle = input("checkbox");
    toggle.checked = p.settings[key];
    toggle.onchange = () => { p.settings[key] = toggle.checked; save(); };
    const row = element("label","","toggle");
    row.append(element("span",label),toggle);
    alerts.append(row);
  }
  const intervals = element("details","","activity-details");
  intervals.append(element("summary","Réglages du fractionné par défaut"));
  const grid = element("div","","form-grid");
  for (const [key,label] of [
    ["warm","Échauffement"],["cool","Retour au calme"],["recovery1","Récup. · effort de 1 min"],
    ["recovery2","Récup. · effort de 2–3 min"],["recovery5","Récup. · effort de 5–8 min"],["recovery10","Récup. · effort de 10 min"],
  ]) {
    const node = input("number",p.settings.runIntervals?.[key] ?? RUN_DEFAULTS[key],{min:0,max:60,step:0.1,inputmode:"decimal"});
    node.oninput = () => {
      if (node.value !== "" && node.validity.valid) {
        (p.settings.runIntervals ??= {})[key] = +node.value;
        save();
      }
    };
    grid.append(field(label + " (min)",node));
  }
  intervals.append(grid);
  box.append(alerts,intervals);
  if (installPrompt) box.append(button("Installer l’application", promptInstall));
  else box.append(element("p","Installation · utilisez « Ajouter à l’écran d’accueil » dans le menu du navigateur.","small muted"));
  return box;
}

function aliasSettings(p) {
  const box = element("details","","card activity-details");
  box.append(element("summary","Correspondances d’exercices"));
  const moves = new Map();
  for (const ex of allSessions(p).flatMap((s) => s.exercises)) {
    moves.set(ex.movementId ?? movementId(ex.name),ex.name);
    for (const variant of ex.variants ?? []) moves.set(variant.movementId,variant.name);
  }
  for (const h of p.history) for (const it of h.items) moves.set(it.movementId ?? movementId(it.name),it.name);
  if (moves.size < 2) return box;
  const options = [["","Choisir un exercice"],...moves];
  const from = select(options,""), to = select(options,"");
  box.append(element("p","Associez deux libellés seulement s’ils correspondent au même mouvement. Leur historique sera consultable ensemble, marque par marque.","small muted"),
    field("Libellé à associer",from),field("Exercice de référence",to),button("Associer",() => {
      if (!from.value || !to.value || from.value === to.value) return;
      if (resolveMovement(p,to.value) === from.value) { toast("Cette association créerait une boucle."); return; }
      p.aliases[from.value] = to.value; save(); render();
    }));
  for (const [source,dest] of Object.entries(p.aliases)) {
    const row = element("div","","row");
    row.append(element("span",(moves.get(source) ?? source) + " → " + (moves.get(dest) ?? dest)),
      button("Retirer",() => { delete p.aliases[source]; save(); render(); },"btn btn-ghost"));
    box.append(row);
  }
  return box;
}

function downloadRaw(raw, filename) {
  const a = element("a");
  a.href = URL.createObjectURL(new Blob([raw],{type:"application/json"}));
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); },5000);
}

function downloadJSON(payload, filename = "suivi-sportif-" + isoDate() + ".json") {
  downloadRaw(JSON.stringify(payload,null,2),filename);
}

function importSheet() {
  const {panel,close} = sheet("Importer une sauvegarde");
  const file = input("file","",{accept:"application/json,.json,.txt"});
  const paste = textArea("","Collez le texte JSON");
  paste.id = "ijson";
  const result = element("div","","stack");
  const showError = (error) => { result.replaceChildren(element("p",error.message,"small")); };
  const preview = () => {
    try {
      const source = paste.value;
      const incoming = migrate(parseJSON(source));
      const rows = previewImport(incoming);
      result.replaceChildren(element("h3","Aperçu de la sauvegarde"));
      for (const row of rows) {
        result.append(element("p",row.name + " · " + row.strength + " séance(s) de musculation · " + row.running + " sortie(s)"
          + (row.first == null ? "" : " · " + fmtLong(row.first) + " " + new Date(row.first).getFullYear() +
            " → " + fmtLong(row.last) + " " + new Date(row.last).getFullYear())));
        result.append(element("p",row.programs.join(" · "),"small muted"));
      }
      if (!rows.length) result.append(element("p","Cette sauvegarde ne contient aucun profil.","small muted"));
      const apply = (replace) => {
        if (paste.value !== source) { preview(); return; }
        let next;
        try {
          if (replace) {
            const impact = sync?.session ? " Les changements seront aussi envoyés au compte synchronisé." : "";
            if (!confirm("Remplacer tous les profils et historiques locaux par cet aperçu ?" + impact)) return;
            const current = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY);
            if (current !== null) localStorage.setItem(KEY + ":avant-remplacement",current);
            next = incoming;
          } else {
            next = migrate(mergeStates(undefined,state,{...incoming,active:state.active ?? incoming.active}).state);
          }
          if (!publish(next)) throw new Error(saveDetail || "Impossible d’enregistrer l’import.");
          resetSelection(); close(); render(); toast("Sauvegarde importée");
        } catch (error) { showError(error); }
      };
      if (!loadError) result.append(button("Fusionner avec mes données",() => apply(false),"btn btn-primary"));
      result.append(button("Remplacer les données locales",() => apply(true)));
    } catch (error) { showError(error); }
  };
  file.onchange = async () => {
    if (!file.files[0]) return;
    try {
      paste.value = await file.files[0].text();
      preview();
    } catch (error) { showError(error); }
  };
  paste.oninput = () => result.replaceChildren();
  panel.append(field("Fichier JSON",file),paste,button("Afficher l’aperçu",preview),result);
}

function syncSettings() {
  const wrap = element("div","","stack");
  wrap.append(section("Synchronisation PC / smartphone"));
  const card = element("details","","card activity-details");
  card.append(element("summary",sync?.session ? "Compte connecté" : "Configurer Supabase"));
  wrap.append(card);
  if (!sync) {
    card.append(element("p","La synchronisation est indisponible sur cet appareil.","small muted"));
    return wrap;
  }
  const message = element("p",saveDetail,"small muted");
  const action = (fn, success) => async (event) => {
    const control = event.currentTarget;
    control.disabled = true;
    try { await fn(); if (success) toast(success); }
    catch (error) { message.textContent = error.message; }
    finally { control.disabled = false; }
  };
  if (sync.session) {
    const latest = element("p",sync.meta?.last ? "Dernière synchronisation · " + new Date(sync.meta.last).toLocaleString("fr") :
      "Première synchronisation en attente","small muted");
    latest.id = "syncLatest";
    card.append(element("p",sync.session.user.email || "Compte connecté"),latest,
      button("Synchroniser maintenant",action(async () => {
        await sync.sync();
        latest.textContent = "Dernière synchronisation · " + new Date(sync.meta.last).toLocaleString("fr");
      })),
      button("Exporter la copie distante",action(async () => {
        const snapshot = await sync.exportRemote();
        if (snapshot) downloadJSON(snapshot,"suivi-sportif-distant.json");
        else toast("Aucune copie distante.");
      })),
      button("Se déconnecter",action(async () => { await sync.signOut(); render(); })),
      button("Supprimer les données distantes",action(async () => {
        if (confirm("Supprimer la copie distante de ce compte et déconnecter cet appareil ?")) { await sync.removeRemote(); render(); }
      })));
  } else {
    const config = element("div","","stack");
    const url = input("url",sync.config?.url,{placeholder:"https://projet.supabase.co"});
    const key = input("text",sync.config?.key,{autocomplete:"off",spellcheck:"false"});
    const email = input("email","",{required:"",autocomplete:"email"});
    const code = input("text","",{required:"",inputmode:"numeric",autocomplete:"one-time-code"});
    config.append(field("Adresse du projet",url),field("Clé cliente publique",key),button("Enregistrer la configuration",action(() => {
      sync.configure(url.value,key.value);
    },"Configuration enregistrée")));
    card.append(element("p","Projet Supabase facultatif. En vous connectant, vous associez les données locales à ce compte.","small muted"),config,
      field("Adresse e-mail",email),button("Recevoir un code",action(async () => {
        if (!email.reportValidity()) return;
        await sync.sendCode(email.value.trim());
        message.textContent = "Code demandé. Consultez votre messagerie.";
      })),field("Code reçu",code),button("Se connecter",action(async () => {
        if (!email.reportValidity() || !code.reportValidity()) return;
        await sync.verify(email.value.trim(),code.value.trim());
        render();
      })));
  }
  card.append(message);
  return wrap;
}

function conflictsSettings() {
  const wrap = element("div","","stack");
  if (!state.conflicts.length) return wrap;
  wrap.append(section("Modifications en conflit"));
  const formatPath = (path) => path.map((key) => typeof key === "string" ? key : key.id).join(" / ");
  for (const conflict of state.conflicts) {
    const card = element("details","","card");
    card.append(element("summary",formatPath(conflict.path)));
    for (const side of ["local","remote"]) {
      const name = side === "local" ? "Version locale" : "Version importée ou distante";
      card.append(element("p",name,"small muted"),
        element("pre",conflict[side + "Missing"] ? "Suppression" : JSON.stringify(conflict[side],null,2),"conflict-value"),
        button("Garder cette version",() => {
          try {
            const next = copy(state);
            resolveConflict(next,conflict,side);
            if (publish(migrate(next))) render();
          } catch (error) { toast(error.message); }
        }));
    }
    wrap.append(card);
  }
  return wrap;
}

let installPrompt, registration, updateWaiting, refreshing = false;
function updateOffer() {
  const box = $("#updates");
  if (!updateWaiting) { box.hidden = true; return; }
  const profile = P();
  const today = profile && todaySelection(profile,programFor(profile));
  const strengthInProgress = today?.session && profile.drafts[draftKey(profile.activeProgram,today.session.id,profile.lastBrand,today.event?.id)];
  const busy = strengthInProgress || state?.profiles.some((p) => ["running","paused"].includes(p.restClock?.state) ||
    Object.values(p.runDrafts).some((run) => ["running","paused"].includes(run.status)));
  const label = busy ? "Mise à jour disponible. Elle pourra être appliquée après la séance." : "Nouvelle version disponible.";
  if (box.dataset.current === label && !box.hidden) return;
  box.dataset.current = label;
  box.hidden = false;
  box.replaceChildren(element("span",label,"small"),
    ...(busy ? [] : [button("Mettre à jour",() => {
      refreshing = true;
      updateWaiting?.postMessage("activate-update");
    })]));
}

async function setupPwa() {
  try {
    registration = await navigator.serviceWorker.register("./sw.js");
    if (registration.waiting && navigator.serviceWorker.controller) {
      updateWaiting = registration.waiting;
      updateOffer();
    }
    registration.addEventListener("updatefound",() => {
      const worker = registration.installing;
      worker?.addEventListener("statechange",() => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          updateWaiting = worker;
          updateOffer();
        }
      });
    });
  } catch (error) {
    console.warn("Mode hors ligne indisponible.",error.message);
  }
  navigator.serviceWorker.addEventListener("controllerchange",() => { if (refreshing) location.reload(); });
}

async function promptInstall() {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null;
  await prompt.prompt();
  render();
}

$("#profilePick").onchange = function() {
  state.active = this.value;
  resetSelection(); save(); render(); updateWakeLock();
};
document.querySelectorAll(".nav button").forEach((b) => {
  b.onclick = () => navigate(b.dataset.tab);
});
$("#fab").onclick = chronoSheet;
document.querySelectorAll("[data-rest-short]").forEach((b) => {
  b.onclick = () => chronoStart(+b.dataset.restShort);
});
document.addEventListener("visibilitychange",() => {
  if (!document.hidden) {
    tickTimers(true); syncRemote();
    if (registration && navigator.onLine) registration.update().catch(() => {});
  } else window.speechSynthesis?.cancel();
  updateWakeLock();
});
document.addEventListener("keydown",(event) => {
  if (event.key === "Escape") { editModal?.remove(); editModal = null; closeBubble(); }
});
window.addEventListener("online",syncRemote);
window.addEventListener("focus",syncRemote);
window.addEventListener("storage",(event) => {
  if (event.key !== KEY || event.newValue === rawState || loadError) return;
  if (event.newValue === null) {
    setStatus("Copie locale indisponible", "Un autre onglet a supprimé la copie V2.");
    return;
  }
  try {
    const next = migrate(parseJSON(event.newValue));
    if (saveStatus === "Échec de l’enregistrement local") {
      publish(migrate(mergeStates(savedState,state,next).state));
    } else {
      rawState = event.newValue; savedState = copy(next); state = next;
    }
    editModal?.remove(); editModal = null;
    render();
  } catch (error) {
    setStatus("Sauvegarde modifiée ailleurs",error.message);
  }
});
window.addEventListener("beforeinstallprompt",(event) => {
  event.preventDefault();
  installPrompt = event;
  if (tab === "reglages") render();
});
window.addEventListener("appinstalled",() => { installPrompt = null; if (tab === "reglages") render(); });

boot();
tickTimers(true);
updateWakeLock();
setInterval(() => { tickTimers(); updateOffer(); },250);
setInterval(() => { if (!document.hidden && navigator.onLine) syncRemote(); },30000);

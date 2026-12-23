(() => {
 const $=id=>document.getElementById(id), db=()=>window.avgSupabase;
 const operatorId="c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
 const state={events:[],lines:[],stops:[],vehicles:[],trips:[],channel:null};
 const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const labels={construction:"Baustelle",traffic:"Verkehrsstörung",police:"Polizeieinsatz",weather:"Wetter",school:"Schulausfall",technical:"Technischer Defekt",delay:"Verspätung",other:"Sonstiges"};
 const actions={information:"Nur Information",delay:"Verspätung eintragen",cancel:"Ausfall",detour:"Umleitung",short_turn:"Teilstrecke / vorzeitige Wende",skip_stop:"Haltestelle entfällt",accessibility:"Eingeschränkte Barrierefreiheit",mass_cancel:"Sammelausfall"};
 const feedback=(t,bad=false)=>{const e=$("ops-feedback");if(e){e.textContent=t;e.className=bad?"feedback-error":"";}};
 function operatingDate(){const p=($("operating-date")?.textContent||"22.12.2026").split(".");return p.length===3?p[2]+"-"+p[1]+"-"+p[0]:new Date().toISOString().slice(0,10);}
 function simDate(){return new Date(operatingDate()+"T"+($("simulation-clock")?.textContent||"05:00:00"));}
 function active(e){const n=simDate(),a=new Date(e.starts_at),b=e.ends_at?new Date(e.ends_at):null;return e.status!=="cancelled"&&a<=n&&(!b||b>=n);}
 function lineOptions(){return state.lines.map(l=>'<label class="ops-check"><input type="checkbox" name="line_ids" value="'+l.id+'"> Linie '+safe(l.line_number)+' · '+safe(l.name||"")+'</label>').join("");}
 function render(){
  const list=$("ops-event-list");if(!list)return;
  const rows=[...state.events].sort((a,b)=>new Date(b.starts_at)-new Date(a.starts_at));
  list.innerHTML=rows.length?rows.map(e=>'<article class="ops-event"><header><div><strong>'+safe(e.title)+'</strong><span>'+safe(labels[e.event_type]||e.event_type)+' · '+safe(actions[e.action_type]||e.action_type)+'</span></div><b class="ops-state '+safe(e.status)+'">'+(active(e)?"AKTIV":e.status==="cancelled"?"AUFGEHOBEN":"GEPLANT")+'</b></header><p>'+safe(e.description||"")+'</p><small>'+safe(e.affected_area||"Gesamtnetz")+" · "+new Date(e.starts_at).toLocaleString("de-DE")+(e.ends_at?" bis "+new Date(e.ends_at).toLocaleString("de-DE"):"")+" · Linien: "+(e.line_ids?.length?e.line_ids.map(id=>state.lines.find(l=>l.id===id)?.line_number||"?").join(", "):"keine")+'</small><div class="ops-event-actions"><button data-ops-edit="'+e.id+'">Bearbeiten</button><button data-ops-cancel="'+e.id+'">Aufheben</button></div></article>').join(""):'<div class="table-empty">Keine betrieblichen Vorgänge vorhanden.</div>';
  list.querySelectorAll("[data-ops-edit]").forEach(b=>b.onclick=()=>edit(b.dataset.opsEdit));
  list.querySelectorAll("[data-ops-cancel]").forEach(b=>b.onclick=()=>cancel(b.dataset.opsCancel));
  const activeRows=rows.filter(active);$("ops-active-count").textContent=activeRows.length;$("ops-planned-count").textContent=rows.filter(e=>e.status==="planned"&&!active(e)).length;
  window.avgOperationalEvents=activeRows;
  window.dispatchEvent(new CustomEvent("avg:operations-updated"));
 }
 function edit(id){const e=state.events.find(x=>x.id===id);if(!e)return;const f=$("ops-form");f.elements.id.value=e.id;f.elements.event_type.value=e.event_type;f.elements.source_type.value=e.source_type;f.elements.status.value=e.status;f.elements.severity.value=e.severity;f.elements.title.value=e.title;f.elements.description.value=e.description||"";f.elements.affected_area.value=e.affected_area||"";f.elements.action_type.value=e.action_type;f.elements.delay_minutes.value=e.delay_minutes||"";f.elements.detour_text.value=e.detour_text||"";f.elements.passenger_text.value=e.passenger_text||"";f.elements.accessibility_text.value=e.accessibility_text||"";f.elements.starts_at.value=new Date(e.starts_at).toISOString().slice(0,16);f.elements.ends_at.value=e.ends_at?new Date(e.ends_at).toISOString().slice(0,16):"";f.querySelectorAll('[name="line_ids"]').forEach(x=>x.checked=(e.line_ids||[]).includes(x.value));f.elements.notify_drivers.checked=e.notify_drivers;f.elements.notify_passengers.checked=e.notify_passengers;f.querySelector('[type=submit]').textContent="Änderungen speichern";f.scrollIntoView({behavior:"smooth",block:"start"});}
 function reset(){const f=$("ops-form");f.reset();f.elements.id.value="";f.elements.starts_at.value=operatingDate()+"T"+(($("simulation-clock")?.textContent||"05:00").slice(0,5));f.elements.ends_at.value="";f.querySelector('[type=submit]').textContent="Vorgang speichern";feedback("");}
 async function notify(e){
  const lineIds=e.line_ids||[];
  const stopRows=lineIds.length?state.stops.filter(s=>lineIds.includes(s.line_id)):state.stops;
  const stopIds=[...new Set(stopRows.map(s=>s.stop_id))];
  const text=[e.title,e.description,e.detour_text,e.passenger_text,e.accessibility_text].filter(Boolean).join(" – ");
  if(e.notify_passengers){
   await db().from("avg_passenger_notices").update({status:"expired",updated_at:new Date().toISOString()}).eq("source_event_id",e.id);
  }
  if(e.notify_passengers&&stopIds.length){
   const payload=stopIds.map(stop_id=>({operator_id:operatorId,stop_id,source_event_id:e.id,title:e.title,content:text,severity:e.severity==="critical"?"critical":"warning",status:"published",valid_from:e.starts_at,valid_until:e.ends_at,updated_at:new Date().toISOString()}));
   const r=await db().from("avg_passenger_notices").upsert(payload,{onConflict:"source_event_id,stop_id"});if(r.error)throw r.error;
  }
  if(e.notify_drivers){
   const tripRows=state.trips.filter(t=>lineIds.includes(t.line_id)&&t.vehicle_id);
   let vehicleIds=[...new Set([...e.vehicle_ids||[],...tripRows.map(t=>t.vehicle_id)])];
   if(e.action_type==="mass_cancel"&&!lineIds.length)vehicleIds=state.vehicles.filter(v=>v.mode==="bus"&&v.status!=="retired").map(v=>v.id);
   if(vehicleIds.length){
    const msgs=vehicleIds.map(target_vehicle_id=>({operator_id:operatorId,direction:"control_to_driver",sender_type:"control",sender_label:"AVG-Leitstelle",target_vehicle_id,message_type:e.action_type==="delay"?"delay":e.event_type==="technical"?"technical":"traffic",content:"BETRIEBSMELDUNG: "+text+" Maßnahme: "+(actions[e.action_type]||e.action_type)+". "+(e.delay_minutes?"Verspätung: "+e.delay_minutes+" Minuten. ":"")+"Bitte Empfang bestätigen."}));
    const r=await db().from("avg_radio_messages").insert(msgs);if(r.error)throw r.error;
   }
  }
 }
 async function save(ev){
  ev.preventDefault();const f=ev.currentTarget,fd=new FormData(f),id=String(fd.get("id")||"");
  const lineIds=fd.getAll("line_ids");
  let selectedLines=lineIds;
  if(f.elements.all_lines.checked)selectedLines=state.lines.map(l=>l.id);
  if(!selectedLines.length && !["information","accessibility"].includes(fd.get("action_type"))){feedback("Bitte betroffene Linien auswählen oder „Alle Linien“ aktivieren.",true);return;}
  const payload={operator_id:operatorId,event_type:fd.get("event_type"),source_type:fd.get("source_type"),status:fd.get("status"),severity:fd.get("severity"),title:String(fd.get("title")||"").trim(),description:String(fd.get("description")||"").trim()||null,affected_area:String(fd.get("affected_area")||"").trim()||null,line_ids:selectedLines,stop_ids:[],vehicle_ids:[],action_type:fd.get("action_type"),delay_minutes:fd.get("delay_minutes")?Number(fd.get("delay_minutes")):null,detour_text:String(fd.get("detour_text")||"").trim()||null,passenger_text:String(fd.get("passenger_text")||"").trim()||null,accessibility_text:String(fd.get("accessibility_text")||"").trim()||null,starts_at:new Date(fd.get("starts_at")).toISOString(),ends_at:fd.get("ends_at")?new Date(fd.get("ends_at")).toISOString():null,notify_drivers:f.elements.notify_drivers.checked,notify_passengers:f.elements.notify_passengers.checked,updated_at:new Date().toISOString()};
  if(!payload.title||!fd.get("starts_at")){feedback("Titel und Beginn sind erforderlich.",true);return;}
  if(payload.ends_at&&new Date(payload.ends_at)<=new Date(payload.starts_at)){feedback("Das Ende muss nach dem Beginn liegen.",true);return;}
  const result=id?await db().from("avg_operational_events").update(payload).eq("id",id).select().single():await db().from("avg_operational_events").insert(payload).select().single();
  if(result.error){feedback("Speichern fehlgeschlagen: "+result.error.message,true);return;}
  const e=result.data;state.events=state.events.filter(x=>x.id!==e.id);state.events.unshift(e);
  try{await notify(e);feedback("Vorgang gespeichert. "+(e.notify_passengers?"Fahrgastinformation aktualisiert. ":"")+(e.notify_drivers?"Fahrer wurden über den Busfunk informiert.":""));}catch(err){feedback("Vorgang gespeichert, aber automatische Weitergabe teilweise fehlgeschlagen: "+err.message,true);}
  reset();render();
 }
 async function cancel(id){const r=await db().from("avg_operational_events").update({status:"cancelled",updated_at:new Date().toISOString()}).eq("id",id).select().single();if(r.error){feedback("Aufheben fehlgeschlagen: "+r.error.message,true);return;}const e=state.events.find(x=>x.id===id);if(e)Object.assign(e,r.data);await db().from("avg_passenger_notices").update({status:"expired",updated_at:new Date().toISOString()}).eq("source_event_id",id);render();feedback("Vorgang aufgehoben. Zugehörige Fahrgastinformationen wurden zurückgezogen.");}
 async function load(){
  const [lines,stops,vehicles,trips,events]=await Promise.all([
   db().from("avg_lines").select("id,line_number,name,mode").eq("operator_id",operatorId).neq("status","archived"),
   db().from("avg_line_stops").select("line_id,stop_id,avg_stops(name)").order("stop_sequence"),
   db().from("avg_vehicles").select("id,mode,status").eq("operator_id",operatorId),
   db().from("avg_trips").select("id,line_id,vehicle_id,trip_number,status").eq("operator_id",operatorId),
   db().from("avg_operational_events").select("*").eq("operator_id",operatorId).order("starts_at",{ascending:false}).limit(300)
  ]);
  for(const x of [lines,stops,vehicles,trips,events])if(x.error)throw x.error;
  state.lines=lines.data||[];state.stops=stops.data||[];state.vehicles=vehicles.data||[];state.trips=trips.data||[];state.events=events.data||[];
  $("ops-line-list").innerHTML=lineOptions();render();reset();
  if(!state.channel)state.channel=db().channel("avg-operational-events").on("postgres_changes",{event:"*",schema:"public",table:"avg_operational_events",filter:"operator_id=eq."+operatorId},()=>load().catch(err=>feedback(err.message,true))).subscribe();
 }
 function init(){if(!db())return;$("ops-form").addEventListener("submit",save);$("ops-reset").addEventListener("click",reset);$("ops-form").elements.action_type.addEventListener("change",()=>{const v=$("ops-form").elements.action_type.value;$("ops-action-hint").textContent=v==="mass_cancel"?"Sammelausfall: Wähle die betroffenen Linien oder aktiviere „Alle Linien“. Alle ausgewählten Linien werden im Zeitraum als ausgefallen markiert.":v==="detour"?"Umleitung: Streckenführung und Ersatzhalte im Bemerkungsfeld beschreiben.":v==="short_turn"?"Teilstrecke: Endpunkt der Fahrt und vorzeitige Wende im Bemerkungsfeld angeben.":"Die Maßnahme wird im angegebenen Zeitraum auf ausgewählte Linien angewendet.";});load().catch(e=>feedback("Betriebsmanagement konnte nicht geladen werden: "+e.message,true));window.setInterval(render,5000);}
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
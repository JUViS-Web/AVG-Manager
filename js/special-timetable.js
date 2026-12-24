(()=>{
const $=id=>document.getElementById(id),db=()=>window.avgSupabase,op="c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
const cal={weekday:"32e4a4e3-ce15-40ca-b7ae-c77032aad519",saturday:"e484be88-c8c4-4cb9-8d8c-fbc6328240b7",sunday_holiday:"76a92237-6c93-4c29-8e2b-550186bd25e9"};
const names={weekday:"Werktagsfahrplan",saturday:"Samstagsfahrplan",sunday_holiday:"Sonn- und Feiertagsfahrplan"};
const s={lines:[],trips:[],entries:[],stops:[],busy:false,selected:new Set(),collapsedLines:new Set(),operatingSettings:null,extraRouteStops:[]};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const tm=v=>String(v||"").slice(0,5),day=()=>$("special-date").value,base=()=>cal[$("special-base-calendar").value]||cal.weekday;
const line=id=>s.lines.find(x=>x.id===id),trip=id=>s.trips.find(x=>x.id===id),ln=l=>"Linie "+l.line_number+" · "+(l.mode==="tram"?"Straßenbahn":"Bus");
const msg=(v,err=false)=>{$("special-feedback").textContent=v;$("special-feedback").classList.toggle("error",err)};
function overrides(){const m=new Map();s.entries.filter(e=>e.trip_id).forEach(e=>{const p=m.get(e.trip_id);if(!p||new Date(e.created_at)>=new Date(p.created_at))m.set(e.trip_id,e)});return m}
function baseTrips(){return s.trips.filter(t=>t.calendar_id===base())}
function effectiveDeparture(t,m){const e=m.get(t.id);return ["change_time","shorten"].includes(e?.action_type)&&e.departure_time?tm(e.departure_time):tm(t.scheduled_departure_time)}
function outsideWindow(t,m){const d=effectiveDeparture(t,m),start=$("special-operating-start").value||"00:00",end=$("special-operating-end").value||"23:59";return d<start||d>end}
function status(t,m){const e=m.get(t.id);return e?.action_type==="cancel"||outsideWindow(t,m)?"cancelled":["change_time","shorten"].includes(e?.action_type)?"changed":"running"}
async function fetchAllTrips(){
 const all=[],pageSize=1000;let from=0;
 while(true){
  const {data,error}=await db().from("avg_trips").select("id,line_id,calendar_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,status,service_note_code,service_note_text").eq("operator_id",op).neq("status","cancelled").order("scheduled_departure_time").order("id").range(from,from+pageSize-1);
  if(error)throw error;
  const page=data||[];all.push(...page);if(page.length<pageSize)break;from+=pageSize;
 }
 return {data:all,error:null};
}
async function load(){
 if(s.busy)return;
 if(!db()){$("special-db-status").textContent="Datenbank-Client nicht verfügbar";msg("Supabase wurde nicht initialisiert. Prüfe die Internetverbindung und lade die Anwendung erneut.",true);return}
 s.busy=true;$("special-db-status").textContent="Verbindung wird geprüft …";
 try{
 const rs=await Promise.all([
 db().from("avg_lines").select("id,line_number,mode,name,direction_1_name,direction_2_name").eq("operator_id",op).neq("status","archived").order("line_number"),
 fetchAllTrips(),
 db().from("avg_special_timetable").select("*").eq("operator_id",op).eq("service_date",day()).neq("status","cancelled").order("created_at"),
 db().from("avg_stops").select("id,name").eq("operator_id",op).order("name"),
 db().from("avg_special_timetable_settings").select("*").eq("operator_id",op).eq("service_date",day()).limit(1)
 ]);
 rs.forEach(r=>{if(r.error)throw r.error});
 [s.lines,s.trips,s.entries,s.stops]=rs.slice(0,4).map(r=>r.data||[]);s.operatingSettings=rs[4].data?.[0]||null;if(["weekday","saturday","sunday_holiday"].includes(s.operatingSettings?.base_calendar))$("special-base-calendar").value=s.operatingSettings.base_calendar;$("special-operating-start").value=s.operatingSettings?.operating_start_time?.slice(0,5)||"00:00";$("special-operating-end").value=s.operatingSettings?.operating_end_time?.slice(0,5)||"23:59";
 $("special-extra-line").innerHTML='<option value="">Linie auswählen …</option>'+s.lines.map(l=>'<option value="'+l.id+'">'+esc(ln(l))+'</option>').join("");
 draw();$("special-db-status").textContent="Datenbank verbunden";
 }catch(e){$("special-db-status").textContent="Ladefehler";msg("Tagesfahrplan konnte nicht geladen werden: "+e.message,true)}
 finally{s.busy=false}
}
function draw(){
 const all=baseTrips(),m=overrides(),cancel=all.filter(t=>status(t,m)==="cancelled").length,changed=all.filter(t=>status(t,m)==="changed").length;
 const extras=s.entries.filter(e=>e.action_type==="extra"||(e.action_type==="restore"&&trip(e.trip_id)?.calendar_id!==base()));
 $("special-summary-total").textContent=all.length.toLocaleString("de-DE");$("special-summary-regular").textContent=all.length.toLocaleString("de-DE");
 $("special-summary-cancelled").textContent=cancel;$("special-summary-changed").textContent=changed;$("special-summary-extra").textContent=extras.length;
 $("special-count").textContent=all.length+" FAHRTEN";drawBoard(all,m,extras);drawImport();
}
function drawBoard(all,m,extras){
 const q=$("special-search").value.trim().toLowerCase(),f=$("special-filter").value;
 const rows=all.filter(t=>{const l=line(t.line_id),e=m.get(t.id),st=status(t,m),hay=[l?.line_number,t.trip_number,t.direction,e?.title,tm(t.scheduled_departure_time)].join(" ").toLowerCase();return(!q||hay.includes(q))&&(f==="all"||f===st)});
 const groups=new Map();rows.forEach(t=>{if(!groups.has(t.line_id))groups.set(t.line_id,[]);groups.get(t.line_id).push(t)});
 let out="";
 [...groups].sort((a,b)=>String(line(a[0])?.line_number).localeCompare(String(line(b[0])?.line_number),undefined,{numeric:true})).forEach(([lid,list])=>{
 const l=line(lid),collapsed=s.collapsedLines.has(lid);out+='<section class="special-line-group"><div class="special-line-heading"><button type="button" class="special-line-toggle" data-toggle-line="'+lid+'" aria-expanded="'+(!collapsed)+'"><span class="special-line-chevron">'+(collapsed?"+":"−")+'</span><strong>'+esc(ln(l||{line_number:"?",mode:"bus"}))+'</strong></button><span class="special-line-heading-meta">'+list.length+' Fahrten</span></div>'+(collapsed?"":'<div class="table-wrap"><table class="special-trip-table"><thead><tr><th><input type="checkbox" class="special-select-line" data-select-line="'+lid+'" aria-label="Alle Fahrten dieser Linie auswählen"></th><th>Abfahrt</th><th>Fahrt</th><th>Richtung</th><th>Status</th><th>Bearbeitung</th></tr></thead><tbody>');
 list.sort((a,b)=>String(a.scheduled_departure_time).localeCompare(String(b.scheduled_departure_time))).forEach(t=>{
 const e=m.get(t.id),st=status(t,m),outside=outsideWindow(t,m),cancel=st==="cancelled",changed=st==="changed",depart=effectiveDeparture(t,m);
 out+='<tr class="'+(cancel?"trip-cancelled":"")+'"><td><input type="checkbox" class="special-trip-check" data-select-trip="'+t.id+'" '+(s.selected.has(t.id)?'checked':'')+' aria-label="Fahrt auswählen"></td><td class="special-time-cell">'+esc(depart)+'</td><td>'+esc(t.trip_number||"—")+'</td><td>'+esc(t.direction===1?(l.direction_1_name||"Richtung 1"):(l.direction_2_name||"Richtung 2"))+'</td><td><span class="special-trip-status '+st+'">'+(outside?"Außerhalb Betriebszeit":cancel?"Fällt aus":changed?(e.action_type==="shorten"?"Kurzführung":"Zeit geändert"):"Fährt")+'</span></td><td class="special-row-actions">'+(outside?'<span class="special-auto-cancel">Automatisch aus</span>':cancel?'<button data-uncancel="'+t.id+'" class="text-button">Wieder fahren lassen</button>':'<button data-cancel="'+t.id+'" class="text-button danger-text">Ausfallen lassen</button>')+'<button data-edit="'+t.id+'" class="text-button">Bearbeiten</button>'+(e?'<button data-undo="'+e.id+'" class="text-button">Zurücksetzen</button>':"")+'</td></tr>';
 if(e?.action_type==="shorten"){const route=(e.route_snapshot||[]).map(x=>x.name||s.stops.find(z=>z.id===x.stop_id)?.name).filter(Boolean);const routeText=route.length?route.join(" → "):[e.start_stop_id?s.stops.find(x=>x.id===e.start_stop_id)?.name:null,e.end_stop_id?s.stops.find(x=>x.id===e.end_stop_id)?.name:null].filter(Boolean).join(" → ");out+='<tr class="special-detail-row"><td colspan="6"><span>Kurzführung:</span> '+esc(routeText||"Streckenabschnitt gespeichert")+'</td></tr>'}
 });
 if(!collapsed)out+='</tbody></table></div>';out+='</section>';
 });
 const extra=extras.filter(e=>!q||[line(e.line_id)?.line_number,e.title,e.departure_time].join(" ").toLowerCase().includes(q));
 if(extra.length){out+='<section class="special-line-group"><div class="special-line-heading"><strong>Zusatz- und übernommene Fahrten</strong><span>'+extra.length+' Fahrten</span></div><div class="table-wrap"><table class="special-trip-table"><thead><tr><th>Abfahrt</th><th>Linie</th><th>Bezeichnung</th><th>Status</th><th></th></tr></thead><tbody>'+extra.map(e=>{const departure=tm(e.departure_time||trip(e.trip_id)?.scheduled_departure_time),outOfHours=departure<($("special-operating-start").value||"00:00")||departure>($("special-operating-end").value||"23:59");return '<tr><td class="special-time-cell">'+esc(departure)+'</td><td>'+esc(line(e.line_id)?ln(line(e.line_id)):"Linie")+'</td><td>'+esc(e.title||"Übernommene Fahrt")+'</td><td><span class="special-trip-status '+(outOfHours?"cancelled":"running")+'">'+(outOfHours?"Außerhalb Betriebszeit":"Fährt")+'</span></td><td><button data-undo="'+e.id+'" class="text-button danger-text">Entfernen</button></td></tr>'}).join("")+'</tbody></table></div></section>'}
 $("special-board").innerHTML=out||'<div class="table-empty">Keine passenden Fahrten vorhanden.</div>';
 $("special-board").querySelectorAll("[data-toggle-line]").forEach(b=>b.onclick=()=>{const id=b.dataset.toggleLine;s.collapsedLines.has(id)?s.collapsedLines.delete(id):s.collapsedLines.add(id);drawBoard(all,m,extras)});
 $("special-board").querySelectorAll("[data-select-line]").forEach(c=>{const ids=(groups.get(c.dataset.selectLine)||[]).map(t=>t.id);c.checked=ids.length>0&&ids.every(id=>s.selected.has(id));c.indeterminate=ids.some(id=>s.selected.has(id))&&!c.checked;c.onchange=()=>{ids.forEach(id=>c.checked?s.selected.add(id):s.selected.delete(id));drawBoard(all,m,extras)}});
 $("special-board").querySelectorAll("[data-select-trip]").forEach(c=>c.onchange=()=>{c.checked?s.selected.add(c.dataset.selectTrip):s.selected.delete(c.dataset.selectTrip);updateBulkBar()});
 $("special-board").querySelectorAll("[data-cancel]").forEach(b=>b.onclick=()=>cancelTrip(b.dataset.cancel));
 $("special-board").querySelectorAll("[data-uncancel]").forEach(b=>b.onclick=()=>undoCancellation(b.dataset.uncancel));
 $("special-board").querySelectorAll("[data-undo]").forEach(b=>b.onclick=()=>remove(b.dataset.undo));
 $("special-board").querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>edit(b.dataset.edit));updateBulkBar();
}
function updateBulkBar(){const n=s.selected.size,el=$("special-selection-count");if(el)el.textContent=n+" ausgewählt";const run=$("special-bulk-run");if(run)run.disabled=!n;const editButton=$("special-bulk-edit");if(editButton)editButton.disabled=!n}
async function runBulk(){
 const ids=[...s.selected],action=$("special-bulk-action").value;if(!ids.length)return;
 const chosen=ids.map(trip).filter(Boolean);let records=[];
 if(action==="cancel"||action==="restore"){
  records=chosen.map(t=>({operator_id:op,service_date:day(),line_id:t.line_id,trip_id:t.id,action_type:action,direction:t.direction,title:action==="cancel"?"Mehrfachausfall":"Wiederhergestellt",status:"planned"}));
 }else if(action==="shift"){
  const delta=Number($("special-bulk-minutes").value);if(!Number.isFinite(delta)||delta===0){msg("Bitte eine Zeitverschiebung in Minuten angeben.",true);return}
  const map=overrides();records=chosen.map(t=>{const e=map.get(t.id),old=e?.action_type==="change_time"?tm(e.departure_time):tm(t.scheduled_departure_time),p=old.split(":").map(Number),mins=((p[0]*60+p[1]+delta)%1440+1440)%1440;return{operator_id:op,service_date:day(),line_id:t.line_id,trip_id:t.id,action_type:"change_time",direction:t.direction,departure_time:String(Math.floor(mins/60)).padStart(2,"0")+":"+String(mins%60).padStart(2,"0")+":00",title:"Zeitverschiebung ("+(delta>0?"+":"")+delta+" Min.)",status:"planned"}});
 }
 const ok=await saveLocal(records,records.length+" Fahrten wurden bearbeitet.");if(ok){$("special-bulk-minutes").value="";draw()}
}
function drawImport(){
 const other=s.trips.filter(t=>t.calendar_id!==base());
 $("special-import-trip").innerHTML='<option value="">Fahrt aus anderem Grundfahrplan auswählen …</option>'+other.map(t=>{const l=line(t.line_id),calName=names[Object.keys(cal).find(k=>cal[k]===t.calendar_id)]||"anderer Fahrplan";return '<option value="'+t.id+'">'+esc(tm(t.scheduled_departure_time)+" · "+(l?ln(l):"Linie")+" · "+(t.trip_number||"Fahrt")+" · "+calName)+'</option>'}).join("");
 $("special-import-button").disabled=!other.length;
}
async function saveLocal(records,success){const {data,error}=await db().from("avg_special_timetable").insert(records).select();if(error){msg(error.message,true);return false}s.entries.push(...(data||records));msg(success);draw();return true}
async function cancelTrip(id){const t=trip(id);if(!t)return;await saveLocal([{operator_id:op,service_date:day(),line_id:t.line_id,trip_id:id,action_type:"cancel",direction:t.direction,title:"Fahrt fällt an diesem Tag aus",status:"planned"}],"Fahrt wurde für diesen Tag gestrichen.");}
async function undoCancellation(id){const e=overrides().get(id);if(e)await remove(e.id)}
async function remove(id){const {error}=await db().from("avg_special_timetable").delete().eq("id",id);if(error){msg(error.message,true);return} s.entries=s.entries.filter(e=>e.id!==id);msg("Änderung zurückgesetzt.");draw()}
async function edit(id){
 const ids=s.selected.has(id)&&s.selected.size>1?[...s.selected]:[id];
 const chosen=ids.map(trip).filter(Boolean);
 if(!chosen.length)return;
 const routeResults=await Promise.all(chosen.map(async t=>{
  const {data,error}=await db().from("avg_line_stops").select("stop_id,stop_sequence").eq("line_id",t.line_id).eq("direction",t.direction).order("stop_sequence");
  if(error)throw error;
  return {trip:t,stops:(data||[]).map(x=>({stop_id:x.stop_id,stop_sequence:x.stop_sequence,name:s.stops.find(z=>z.id===x.stop_id)?.name||"Unbekannte Haltestelle"})).filter(x=>s.stops.some(z=>z.id===x.stop_id))};
 }));
 const routes=routeResults.filter(x=>x.stops.length>=2);
 if(routes.length!==chosen.length){msg("Für mindestens eine ausgewählte Fahrt fehlt eine vollständige Haltestellenfolge.",true);return}
 const first=routes[0].stops;
 const common=first.filter(stop=>routes.every(r=>r.stops.some(x=>x.stop_id===stop.stop_id)));
 const ordered=common;
 const sameOrder=routes.every(r=>ordered.every((stop,i)=>i===0||r.stops.findIndex(x=>x.stop_id===stop.stop_id)>r.stops.findIndex(x=>x.stop_id===ordered[i-1].stop_id)));
 if(ordered.length<2||!sameOrder){msg("Die ausgewählten Fahrten haben keine gemeinsame Haltestellenfolge in derselben Fahrtrichtung. Bitte nur Fahrten derselben Streckenführung markieren.",true);return}
 const map=overrides(),existing=map.get(chosen[0].id);
 const defaultStart=ordered.some(x=>x.stop_id===existing?.start_stop_id)?existing.start_stop_id:ordered[0].stop_id;
 const startIndex=ordered.findIndex(x=>x.stop_id===defaultStart);
 const defaultEnd=ordered.some((x,i)=>i>startIndex&&x.stop_id===existing?.end_stop_id)?existing.end_stop_id:ordered[ordered.length-1].stop_id;
 const startOptions=ordered.slice(0,-1).map(x=>'<option value="'+x.stop_id+'">'+esc(x.name)+'</option>').join("");
 const row=$( "special-board").querySelector('[data-edit="'+id+'"]')?.closest("tr");if(!row)return;
 let next=row.nextElementSibling;if(next?.classList.contains("special-editor-row")){next.remove();return}
 next=document.createElement("tr");next.className="special-editor-row";
 const timeField=chosen.length===1?'<label>Neue Abfahrtszeit<input type="time" data-time value="'+esc(tm(existing?.departure_time||chosen[0].scheduled_departure_time))+'"></label>':"";
 next.innerHTML='<td colspan="6"><div class="special-inline-editor special-route-editor"><div class="special-editor-heading"><strong>Streckenbearbeitung für '+chosen.length+' '+(chosen.length===1?"Fahrt":"ausgewählte Fahrten")+'</strong><span>Nur gemeinsame Haltestellen werden angeboten.</span></div>'+timeField+'<label>Neue Starthaltestelle<select data-start>'+startOptions+'</select></label><label>Neue Endhaltestelle<select data-end></select></label><div class="special-editor-actions"><button class="primary-button" data-save>Auf '+chosen.length+' '+(chosen.length===1?"Fahrt":"Fahrten")+' anwenden</button><button type="button" class="text-button" data-close>Abbrechen</button></div></div></td>';
 row.after(next);
 const startSelect=next.querySelector("[data-start]"),endSelect=next.querySelector("[data-end]");
 startSelect.value=defaultStart;
 function updateEnds(){
  const si=ordered.findIndex(x=>x.stop_id===startSelect.value),ends=ordered.slice(si+1);
  endSelect.innerHTML=ends.map(x=>'<option value="'+x.stop_id+'">'+esc(x.name)+'</option>').join("");
  endSelect.value=ends.some(x=>x.stop_id===defaultEnd)?defaultEnd:ends[ends.length-1]?.stop_id||"";
 }
 updateEnds();startSelect.onchange=updateEnds;
 next.querySelector("[data-close]").onclick=()=>next.remove();
 next.querySelector("[data-save]").onclick=async()=>{
  const si=ordered.findIndex(x=>x.stop_id===startSelect.value),ei=ordered.findIndex(x=>x.stop_id===endSelect.value);
  if(si<0||ei<=si){msg("Die Endhaltestelle muss hinter der Starthaltestelle liegen.",true);return}
  const records=routes.map(({trip:t,stops})=>{
   const a=stops.findIndex(x=>x.stop_id===startSelect.value),b=stops.findIndex(x=>x.stop_id===endSelect.value);
   if(a<0||b<=a)return null;
   const full=(a===0&&b===stops.length-1),time=chosen.length===1?next.querySelector("[data-time]")?.value||null:null;
   const route=stops.slice(a,b+1).map(x=>({stop_id:x.stop_id,name:x.name,sequence:x.stop_sequence}));
   if(full&&!time)return null;
   return {operator_id:op,service_date:day(),line_id:t.line_id,trip_id:t.id,action_type:full?"change_time":"shorten",direction:t.direction,departure_time:time,end_stop_id:full?null:endSelect.value,start_stop_id:full?null:startSelect.value,title:full?"Abfahrtszeit geändert":"Strecke gekürzt",route_snapshot:full?[]:route,status:"planned"};
  });
  if(records.some(x=>!x)){msg("Die gewählte Streckenführung passt nicht zu allen markierten Fahrten oder es wurde keine Änderung vorgenommen.",true);return}
  const ok=await saveLocal(records,chosen.length+" Fahrten wurden gemeinsam angepasst.");
  if(ok){chosen.forEach(t=>s.selected.delete(t.id));next.remove();draw()}
 };
}
$("special-import-button").onclick=async()=>{const t=trip($("special-import-trip").value);if(!t){msg("Bitte zuerst eine Fahrt auswählen.",true);return}await saveLocal([{operator_id:op,service_date:day(),line_id:t.line_id,trip_id:t.id,action_type:"restore",direction:t.direction,departure_time:t.scheduled_departure_time,title:"Aus anderem Grundfahrplan übernommen",status:"planned"}],"Fahrt wurde in den Tagesfahrplan übernommen.");};
$("special-extra-save").onclick=async()=>{const id=$("special-extra-line").value,t=$("special-extra-time").value,d=Number($("special-extra-direction").value),startId=$("special-extra-start-stop").value,endId=$("special-extra-end-stop").value;if(!id||!t||!startId||!endId){msg("Bitte Linie, Start- und Endhaltestelle sowie Abfahrtszeit auswählen.",true);return}const a=s.extraRouteStops.findIndex(x=>x.stop_id===startId),b=s.extraRouteStops.findIndex(x=>x.stop_id===endId);if(a<0||b<=a){msg("Die Endhaltestelle muss auf der gewählten Fahrtrichtung hinter der Starthaltestelle liegen.",true);return}const snap=s.extraRouteStops.slice(a,b+1).map(x=>({stop_id:x.stop_id,name:x.name,sequence:x.stop_sequence}));const ok=await saveLocal([{operator_id:op,service_date:day(),line_id:id,action_type:"extra",direction:d,departure_time:t,title:$("special-extra-title").value.trim()||"Zusatzfahrt",route_snapshot:snap,status:"planned"}],"Zusatzfahrt wurde mit ausgewählter Start- und Endhaltestelle vorgemerkt.");if(ok){$("special-extra-time").value="";$("special-extra-title").value="";}};
async function loadExtraRouteStops(){
 const lineId=$("special-extra-line").value,direction=Number($("special-extra-direction").value);
 s.extraRouteStops=[];
 $("special-extra-start-stop").innerHTML='<option value="">Starthaltestelle laden …</option>';
 $("special-extra-end-stop").innerHTML='<option value="">Endhaltestelle laden …</option>';
 if(!lineId){$("special-extra-start-stop").innerHTML='<option value="">Zuerst Linie auswählen</option>';$("special-extra-end-stop").innerHTML='<option value="">Zuerst Linie auswählen</option>';return}
 const {data,error}=await db().from("avg_line_stops").select("stop_id,stop_sequence").eq("line_id",lineId).eq("direction",direction).order("stop_sequence");
 if(error){msg("Haltestellenfolge konnte nicht geladen werden: "+error.message,true);return}
 const stopsMap=new Map(s.stops.map(x=>[x.id,x]));
 s.extraRouteStops=(data||[]).map(x=>({stop_id:x.stop_id,stop_sequence:x.stop_sequence,name:stopsMap.get(x.stop_id)?.name||"Unbekannte Haltestelle"})).filter(x=>stopsMap.has(x.stop_id));
 if(s.extraRouteStops.length<2){$("special-extra-start-stop").innerHTML='<option value="">Keine Streckenfolge vorhanden</option>';$("special-extra-end-stop").innerHTML='<option value="">Keine Streckenfolge vorhanden</option>';msg("Für diese Linie und Richtung sind mindestens zwei Haltestellen erforderlich.",true);return}
 $("special-extra-start-stop").innerHTML=s.extraRouteStops.slice(0,-1).map((x,i)=>'<option value="'+x.stop_id+'">'+esc(x.name)+'</option>').join("");
 $("special-extra-start-stop").value=s.extraRouteStops[0].stop_id;
 updateExtraEndStops();
}
function updateExtraEndStops(){
 const startId=$("special-extra-start-stop").value,startIndex=s.extraRouteStops.findIndex(x=>x.stop_id===startId);
 const choices=startIndex<0?[]:s.extraRouteStops.slice(startIndex+1);
 $("special-extra-end-stop").innerHTML=choices.map(x=>'<option value="'+x.stop_id+'">'+esc(x.name)+'</option>').join("");
 if(choices.length)$("special-extra-end-stop").value=choices[choices.length-1].stop_id;
}
async function saveBaseCalendar(){
 const selected=$("special-base-calendar").value;
 const {data,error}=await db().from("avg_special_timetable_settings").upsert({operator_id:op,service_date:day(),operating_start_time:s.operatingSettings?.operating_start_time||$("special-operating-start").value||"00:00",operating_end_time:s.operatingSettings?.operating_end_time||$("special-operating-end").value||"23:59",base_calendar:selected},{onConflict:"operator_id,service_date"}).select().single();
 if(error){msg("Grundfahrplan konnte nicht gespeichert werden: "+error.message,true);return}
 s.operatingSettings=data;msg(names[selected]+" für "+day()+" gespeichert.");draw();
}
async function saveOperatingWindow(){
 const start=$("special-operating-start").value,end=$("special-operating-end").value;
 if(!start||!end||start>=end){msg("Betriebsende muss nach dem Betriebsstart liegen.",true);return}
 const {data,error}=await db().from("avg_special_timetable_settings").upsert({operator_id:op,service_date:day(),operating_start_time:start,operating_end_time:end,base_calendar:$("special-base-calendar").value},{onConflict:"operator_id,service_date"}).select().single();
 if(error){msg("Betriebszeit konnte nicht gespeichert werden: "+error.message,true);return}
 s.operatingSettings=data;msg("Betriebszeit für diesen Tag gespeichert. Fahrten außerhalb des Zeitfensters fallen automatisch aus.");draw()
}
function init(){
 const n=new Date();
 const today=n.getFullYear()+"-"+String(n.getMonth()+1).padStart(2,"0")+"-"+String(n.getDate()).padStart(2,"0");
 let rememberedDate="";try{rememberedDate=localStorage.getItem("avg-special-last-date")||""}catch(e){}
 $("special-date").value=/^\d{4}-\d{2}-\d{2}$/.test(rememberedDate)?rememberedDate:today;
 const initialDay=new Date(day()+"T12:00:00").getDay();$("special-base-calendar").value=initialDay===0?"sunday_holiday":initialDay===6?"saturday":"weekday";
 $("special-date").onchange=()=>{s.selected.clear();try{localStorage.setItem("avg-special-last-date",day())}catch(e){}const d=new Date(day()+"T12:00:00").getDay();$("special-base-calendar").value=d===0?"sunday_holiday":d===6?"saturday":"weekday";s.operatingSettings=null;load()};
 $("special-base-calendar").onchange=()=>{s.selected.clear();draw();saveBaseCalendar()};$("special-search").oninput=draw;$("special-filter").onchange=draw;
 $("special-extra-line").onchange=loadExtraRouteStops;$("special-extra-direction").onchange=loadExtraRouteStops;$("special-extra-start-stop").onchange=updateExtraEndStops;$("special-reload").onclick=()=>load();$("special-bulk-run").onclick=runBulk;$("special-bulk-edit").onclick=()=>{const id=[...s.selected].find(x=>$("special-board").querySelector('[data-edit="'+x+'"]'));if(id)edit(id);else msg("Keine der markierten Fahrten ist in der aktuellen Ansicht sichtbar.",true)};$("special-operating-save").onclick=saveOperatingWindow;$("special-bulk-action").onchange=()=>{$("special-bulk-minutes").hidden=$("special-bulk-action").value!=="shift"};
 document.querySelector('.tab[data-view="special"]').addEventListener("click",load);
 if(!db()){
   $("special-db-status").textContent="Datenbank-Client nicht verfügbar";
   msg("Der Datenbank-Client wurde nicht geladen. Bitte Internetverbindung prüfen und neu laden.",true);
   return;
 }
 if(window.avgDatabaseReady&&typeof window.avgDatabaseReady.then==="function"){
   $("special-db-status").textContent="Datenbankverbindung wird geprüft …";
   window.avgDatabaseReady.then(ok=>{
     if(ok)load();
     else{$("special-db-status").textContent="Verbindungsprüfung fehlgeschlagen";msg("Die zentrale Datenbankprüfung ist fehlgeschlagen. Prüfe den Datenbankstatus auf der Startseite.",true)}
   }).catch(e=>{$("special-db-status").textContent="Verbindungsfehler";msg("Datenbankprüfung fehlgeschlagen: "+e.message,true)});
 }else{
   $("special-db-status").textContent="Datenbank-Client bereit";
   load();
 }
}
init();
})();
(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = {lines:[], trips:[], stops:[], entries:[], selectedLine:""};
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const actionLabels = {cancel:"Fahrt fällt aus",change_time:"Abfahrtszeit geändert",extra:"Zusatzfahrt",shorten:"Kurzführung"};
  const dateInput = $("special-date");
  const selectedDate = () => dateInput.value;
  const lineLabel = line => "Linie "+line.line_number+" · "+(line.name||(line.mode==="tram"?"Straßenbahn":"Bus"));
  function say(message,error=false){const el=$("special-feedback");el.textContent=message;el.className=error?"feedback-error":"";}
  function fillLines(){
    $("special-line").innerHTML='<option value="">Linie auswählen …</option>'+state.lines.map(l=>'<option value="'+l.id+'">'+safe(lineLabel(l))+'</option>').join("");
    if(state.selectedLine)$("special-line").value=state.selectedLine;
  }
  async function loadTrips(){
    const lineId=$("special-line").value;
    const direction=Number($("special-direction").value||1);
    state.selectedLine=lineId;
    if(!lineId){state.trips=[];$("special-trip").innerHTML='<option value="">Zuerst Linie wählen</option>';return;}
    const {data,error}=await db().from("avg_trips").select("id,trip_number,direction,scheduled_departure_time,status").eq("operator_id",operatorId).eq("line_id",lineId).eq("direction",direction).neq("status","cancelled").order("scheduled_departure_time");
    if(error)throw error;
    state.trips=data||[];
    $("special-trip").innerHTML='<option value="">Fahrt auswählen …</option>'+state.trips.map(t=>'<option value="'+t.id+'">'+safe(t.trip_number||"Ohne Nummer")+' · '+String(t.scheduled_departure_time||"").slice(0,5)+'</option>').join("");
    const {data:route,error:routeError}=await db().from("avg_line_stops").select("stop_id,stop_sequence").eq("line_id",lineId).eq("direction",direction).order("stop_sequence");
    if(routeError)throw routeError;
    const ids=(route||[]).map(x=>x.stop_id);
    const {data:stops,error:stopError}=ids.length?await db().from("avg_stops").select("id,name").in("id",ids):{data:[],error:null};
    if(stopError)throw stopError;
    const stopMap=new Map((stops||[]).map(s=>[s.id,s]));
    state.stops=(route||[]).map(x=>({...stopMap.get(x.stop_id),stop_sequence:x.stop_sequence})).filter(s=>s.id);
    $("special-end-stop").innerHTML='<option value="">Endhaltestelle auswählen …</option>'+state.stops.map(s=>'<option value="'+s.id+'">'+safe(s.name)+'</option>').join("");
  }
  function updateFields(){
    const action=$("special-action").value;
    $("special-trip-field").hidden=action==="extra";
    $("special-time-field").hidden=!["change_time","extra"].includes(action);
    $("special-end-field").hidden=action!=="shorten";
    $("special-trip").required=action!=="extra";
    $("special-time").required=["change_time","extra"].includes(action);
    $("special-end-stop").required=action==="shorten";
    $("special-trip-help").textContent=action==="extra"?"Für eine Zusatzfahrt wird keine bestehende Fahrt ausgewählt.":"Wähle die reguläre Fahrt aus, die an diesem Tag geändert wird.";
    $("special-save").textContent=action==="extra"?"Zusatzfahrt vormerken":"Sonderfahrplan speichern";
  }
  function renderEntries(){
    const rows=state.entries;
    $("special-count").textContent=rows.length+" EINTRÄGE";
    $("special-list").innerHTML=rows.length?rows.map(e=>{
      const line=state.lines.find(l=>l.id===e.line_id);
      const trip=state.trips.find(t=>t.id===e.trip_id);
      const detail=e.action_type==="extra"?"Zusatzfahrt "+String(e.departure_time||"").slice(0,5):e.action_type==="change_time"?"Neue Abfahrt "+String(e.departure_time||"").slice(0,5):e.action_type==="shorten"?"Endet in "+(state.stops.find(s=>s.id===e.end_stop_id)?.name||"ausgewählter Haltestelle"):"Reguläre Fahrt entfällt";
      return '<article class="special-entry"><div class="special-entry-main"><strong>'+safe(e.title||actionLabels[e.action_type])+'</strong><span>'+safe(line?lineLabel(line):"Linie")+' · '+(e.direction===1?"Richtung 1":"Richtung 2")+'</span><small>'+safe(detail)+(trip?" · Fahrt "+safe(trip.trip_number||"—"):"")+'</small>'+(e.notes?'<p>'+safe(e.notes)+'</p>':"")+'</div><div class="special-entry-actions"><span class="special-status">'+(e.status==="published"?"Freigegeben":"Vorgemerkt")+'</span><button type="button" data-special-delete="'+e.id+'" class="text-button">Entfernen</button></div></article>';
    }).join(""):'<div class="table-empty">Für diesen Tag sind noch keine Sonderfahrten eingetragen.</div>';
    $("special-list").querySelectorAll("[data-special-delete]").forEach(b=>b.addEventListener("click",()=>removeEntry(b.dataset.specialDelete)));
  }
  async function loadEntries(){
    const date=selectedDate();
    if(!date)return;
    const {data,error}=await db().from("avg_special_timetable").select("*").eq("operator_id",operatorId).eq("service_date",date).neq("status","cancelled").order("created_at");
    if(error)throw error;
    state.entries=data||[];
    renderEntries();
  }
  async function loadAll(){
    try{
      const {data,error}=await db().from("avg_lines").select("id,line_number,mode,name,direction_1_name,direction_2_name").eq("operator_id",operatorId).neq("status","archived").order("line_number");
      if(error)throw error;
      state.lines=data||[];fillLines();await loadTrips();await loadEntries();
      $("special-db-status").textContent="Datenbank verbunden";
    }catch(error){$("special-db-status").textContent="Ladefehler";say("Sonderfahrplan konnte nicht geladen werden: "+error.message,true);}
  }
  async function saveEntry(event){
    event.preventDefault();
    const action=$("special-action").value,lineId=$("special-line").value,date=selectedDate(),direction=Number($("special-direction").value);
    const tripId=$("special-trip").value||null,time=$("special-time").value||null,endStopId=$("special-end-stop").value||null;
    if(!date||!lineId){say("Bitte Datum und Linie auswählen.",true);return;}
    if(action!=="extra"&&!tripId){say("Bitte eine bestehende Fahrt auswählen.",true);return;}
    const line=state.lines.find(l=>l.id===lineId);
    const trip=state.trips.find(t=>t.id===tripId);
    const payload={operator_id:operatorId,service_date:date,line_id:lineId,trip_id:tripId,action_type:action,direction,departure_time:time,end_stop_id:endStopId,title:$("special-title").value.trim()||actionLabels[action],notes:$("special-notes").value.trim()||null,route_snapshot:state.stops.map(s=>({stop_id:s.id,name:s.name,sequence:s.stop_sequence})),status:"planned",updated_at:new Date().toISOString()};
    const {error}=await db().from("avg_special_timetable").insert(payload);
    if(error){say("Eintrag konnte nicht gespeichert werden: "+error.message,true);return;}
    say("Sonderfahrplan für "+new Date(date+"T12:00:00").toLocaleDateString("de-DE")+" wurde vorgemerkt. Der Regelfahrplan bleibt unverändert.");
    $("special-title").value="";$("special-notes").value="";
    await loadEntries();
    window.dispatchEvent(new CustomEvent("avg:special-timetable-updated",{detail:{date}}));
  }
  async function removeEntry(id){
    const {error}=await db().from("avg_special_timetable").delete().eq("id",id);
    if(error){say("Eintrag konnte nicht entfernt werden: "+error.message,true);return;}
    say("Sonderfahrplaneintrag entfernt.");await loadEntries();
  }
  function init(){
    if(!db())return;
    const today=new Date();dateInput.value=today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-"+String(today.getDate()).padStart(2,"0");
    $("special-form").addEventListener("submit",saveEntry);
    $("special-date").addEventListener("change",()=>loadEntries().catch(e=>say(e.message,true)));
    $("special-line").addEventListener("change",()=>loadTrips().catch(e=>say(e.message,true)));
    $("special-direction").addEventListener("change",()=>loadTrips().catch(e=>say(e.message,true)));
    $("special-action").addEventListener("change",updateFields);
    document.querySelector('.tab[data-view="special"]').addEventListener("click",loadAll);
    updateFields();
    if(window.avgDatabaseReady)window.avgDatabaseReady.then(ready=>{if(ready)loadAll();});
  }
  init();
})();
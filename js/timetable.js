(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { lines: [], calendars: [], vehicles: [], notes: [], trips: [], routeStops: [], selectedLineId: "", direction: 1, loading: false, editingTripId: null };
  const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const say = (id, message, error = false) => { const el=$(id); if(el){el.textContent=message;el.className=error?"feedback-error":"";} };
  const serviceLabels = { daily:"Täglich", weekday:"Montag–Freitag", saturday:"Samstag", sunday_holiday:"Sonn- und Feiertage" };
  const noteLabels = { none:"—", school_days:"S · nur an Schultagen", school_holidays:"F · nur in den Ferien", weekends:"W · nur am Wochenende" };
  const directionName = (line,dir) => (dir===1?line?.direction_1_name:line?.direction_2_name) || (dir===1?"Richtung 1":"Richtung 2");
  const timeValue = value => { if(!value)return ""; const raw=String(value); if(/^\d{2}:\d{2}/.test(raw))return raw.slice(0,5); const parsed=new Date(raw); return Number.isNaN(parsed.getTime())?"":parsed.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}); };
  const timeLabel = value => value ? timeValue(value) : "—";
  const timeFromMinutes = minutes => { const m=((minutes%1440)+1440)%1440; return String(Math.floor(m/60)).padStart(2,"0")+":"+String(m%60).padStart(2,"0")+":00"; };

  async function loadAll() {
    if(state.loading)return;
    state.loading=true;
    $("timetable-status").textContent="Daten werden geladen …";
    try {
      const [lines,calendars,vehicles,notes] = await Promise.all([
        db().from("avg_lines").select("id,line_number,mode,name,color,status,direction_1_name,direction_2_name").neq("status","archived").order("line_number"),
        db().from("avg_service_calendars").select("*").eq("operator_id",operatorId).order("name"),
        db().from("avg_vehicles").select("id,fleet_number,mode,status").eq("operator_id",operatorId).order("fleet_number"),
        db().from("avg_service_notes").select("*").eq("operator_id",operatorId).order("code")
      ]);
      if(lines.error)throw lines.error;if(calendars.error)throw calendars.error;if(vehicles.error)throw vehicles.error;if(notes.error)throw notes.error;
      state.lines=lines.data||[];state.calendars=calendars.data||[];state.vehicles=vehicles.data||[];state.notes=notes.data||[];
      renderLinePicker();renderCalendars();renderCalendarPicker();renderVehicles();renderNoteOptions();renderNoteList();
      $("timetable-status").textContent="Datenbank verbunden";
      if(state.selectedLineId)await loadLineData();
      else if(state.lines.length){state.selectedLineId=state.lines[0].id;$("tt-line-select").value=state.selectedLineId;await loadLineData();}
    } catch(error) {
      console.error("Fahrplaneditor:",error);$("timetable-status").textContent="Ladefehler";
      say("tt-trip-feedback","Daten konnten nicht geladen werden: "+error.message,true);
    } finally {state.loading=false;}
  }
  function renderLinePicker() {
    $("tt-line-select").innerHTML='<option value="">Linie auswählen …</option>'+state.lines.map(line=>'<option value="'+line.id+'">Linie '+safe(line.line_number)+' · '+safe(line.name||(line.mode==="bus"?"Bus":"Straßenbahn"))+'</option>').join("");
    if(state.selectedLineId)$("tt-line-select").value=state.selectedLineId;
  }
  function renderCalendars() {
    $("tt-calendar-list").innerHTML=state.calendars.length?state.calendars.map(c=>{
      const validity=[c.valid_from?new Date(c.valid_from+"T00:00:00").toLocaleDateString("de-DE"):"offen",c.valid_until?new Date(c.valid_until+"T00:00:00").toLocaleDateString("de-DE"):"offen"].join(" – ");
      return '<div class="tt-calendar-item"><div><strong>'+safe(c.name)+'</strong><div><span class="tt-calendar-type">'+safe(serviceLabels[c.service_type]||"Montag–Freitag")+'</span> · '+safe(validity)+'</div></div></div>';
    }).join(""):'<div class="table-empty">Noch keine Fahrplanarten angelegt.</div>';
  }
  function renderCalendarPicker() {
    const current=$("tt-trip-form").elements.calendar_id.value;
    $("tt-calendar-select").innerHTML='<option value="">Fahrplan auswählen …</option>'+state.calendars.map(c=>'<option value="'+c.id+'">'+safe(serviceLabels[c.service_type]||"Montag–Freitag")+' · '+safe(c.name)+'</option>').join("");
    if(current)$("tt-calendar-select").value=current;
  }
  function renderVehicles() {
    const options='<option value="">Kein Fahrzeug zugewiesen</option>'+state.vehicles.filter(v=>v.status==="available").map(v=>'<option value="'+v.id+'">'+String(v.fleet_number).padStart(v.fleet_number<201?3:0,"0")+' · '+(v.mode==="bus"?"Bus":"Straßenbahn")+'</option>').join("");
    $("tt-vehicle-select").innerHTML=options.replace("Kein Fahrzeug zugewiesen","Noch kein Fahrzeug zugewiesen");
    if($("tt-edit-vehicle-select"))$("tt-edit-vehicle-select").innerHTML=options;
  }
  async function loadLineData() {
    const line=state.lines.find(x=>x.id===state.selectedLineId);
    if(!line){state.routeStops=[];$("tt-line-summary").textContent="Wähle eine Linie.";renderStopEditor();renderTrips([]);return;}
    state.direction=Number($("tt-direction-select").value||1);
    $("tt-direction-select").options[0].text=directionName(line,1);$("tt-direction-select").options[1].text=directionName(line,2);$("tt-direction-select").disabled=false;
    $("tt-line-summary").textContent="Linie "+line.line_number+" · "+(line.mode==="bus"?"Bus":"Straßenbahn")+" · "+directionName(line,state.direction);
    const {data,error}=await db().from("avg_line_stops").select("id,stop_id,direction,stop_sequence,avg_stops(id,name,public_code,latitude,longitude)").eq("line_id",line.id).eq("direction",state.direction).order("stop_sequence");
    if(error){say("tt-trip-feedback","Haltestellen konnten nicht geladen werden: "+error.message,true);return;}
    state.routeStops=data||[];renderStopEditor();await loadTrips();
  }
  function renderStopEditor() {
    const host=$("tt-stop-time-editor");
    if(state.routeStops.length<2){host.innerHTML='<div class="table-empty">Für diese Richtung werden mindestens zwei zugeordnete Haltestellen benötigt.</div>';$("tt-save-trip").disabled=true;$("tt-expand-trips").disabled=true;return;}
    $("tt-save-trip").disabled=false;$("tt-expand-trips").disabled=false;
    host.innerHTML='<table class="vehicle-table tt-stop-times"><thead><tr><th>Nr.</th><th>Haltestelle</th><th>Fahrzeit ab vorheriger (Min.)</th><th>Aufenthalt (Min.)</th></tr></thead><tbody>'+state.routeStops.map((row,i)=>{
      const stop=row.avg_stops||{};
      return '<tr><td class="tt-sequence">'+(i+1)+'</td><td class="tt-time-label">'+safe(stop.name||"Haltestelle")+'</td><td><input type="number" min="0" max="240" step="1" value="'+(i===0?0:5)+'" data-travel="'+i+'" '+(i===0?"disabled":"")+' aria-label="Fahrzeit zu '+safe(stop.name)+'"></td><td><input type="number" min="0" max="60" step="1" value="'+(i===0?0:1)+'" data-dwell="'+i+'" aria-label="Aufenthalt '+safe(stop.name)+'"></td></tr>';
    }).join("")+'</tbody></table>';
  }
  async function loadTrips() {
    const line=state.lines.find(x=>x.id===state.selectedLineId);if(!line)return;
    const {data,error}=await db().from("avg_trips").select("id,trip_number,direction,scheduled_start,scheduled_end,scheduled_departure_time,scheduled_arrival_time,status,calendar_id,vehicle_id,service_note_code,service_note_rule,service_note_text,avg_service_calendars(name,service_type),avg_vehicles(fleet_number)").eq("line_id",line.id).eq("direction",state.direction).order("scheduled_departure_time");
    if(error){say("tt-trip-feedback","Fahrten konnten nicht geladen werden: "+error.message,true);return;}
    state.trips=data||[];renderTrips(state.trips);
  }
  function renderTrips(rows) {
    $("tt-trip-count").textContent=rows.length+" FAHRTEN";
    if(!rows.length){$("tt-trip-table").innerHTML='<tr><td colspan="8" class="table-empty">Für diese Linie und Fahrtrichtung sind noch keine Fahrten angelegt.</td></tr>';return;}
    $("tt-trip-table").innerHTML=rows.map(trip=>{
      const cal=trip.avg_service_calendars||{};
      const note=trip.service_note_code?trip.service_note_code+" · "+(trip.service_note_text||noteLabels[trip.service_note_rule]||"Hinweis"):(trip.service_note_rule&&trip.service_note_rule!=="none"?noteLabels[trip.service_note_rule]:"—");
      const vehicle=trip.avg_vehicles?.fleet_number;
      return '<tr><td><strong>'+safe(trip.trip_number||"—")+'</strong></td><td>'+safe(serviceLabels[cal.service_type]||cal.name||"—")+'</td><td>'+timeLabel(trip.scheduled_departure_time||trip.scheduled_start)+'</td><td>'+timeLabel(trip.scheduled_arrival_time||trip.scheduled_end)+'</td><td>'+safe(note)+'</td><td>'+(vehicle?String(vehicle).padStart(vehicle<201?3:0,"0"):"—")+'</td><td><span class="tt-status '+(trip.status==="cancelled"?"cancelled":"")+'">'+(trip.status==="cancelled"?"Ausgefallen":trip.status==="planned"?"Geplant":safe(trip.status))+'</span></td><td><button class="tt-action" data-edit-trip="'+trip.id+'">Bearbeiten</button> '+(trip.status==="cancelled"?"":'<button class="tt-action" data-cancel-trip="'+trip.id+'">Ausfallen lassen</button>')+'</td></tr>';
    }).join("");
    document.querySelectorAll("[data-cancel-trip]").forEach(button=>button.addEventListener("click",()=>{if(button.dataset.confirmed==="yes"){cancelTrip(button.dataset.cancelTrip);return;}button.dataset.confirmed="yes";button.textContent="Ausfall bestätigen";button.classList.add("cancel-confirm");}));
    document.querySelectorAll("[data-edit-trip]").forEach(button=>button.addEventListener("click",()=>openTripEditor(button.dataset.editTrip)));
  }

  function renderNoteOptions(selected,targetId="tt-note-rule") {
    const select=$(targetId);if(!select)return;
    const value=selected||select.value||"none";
    select.innerHTML='<option value="none">Kein besonderer Hinweis</option><option value="school_days">S – nur an Schultagen</option><option value="school_holidays">F – nur in den Ferien</option><option value="weekends">W – nur am Wochenende</option>'+state.notes.map(n=>'<option value="custom:'+n.id+'">'+safe(n.code)+' – '+safe(n.label)+'</option>').join("");
    select.value=value;
  }
  function renderNoteList() {
    const host=$("tt-note-list");if(!host)return;
    host.innerHTML=state.notes.length?state.notes.map(n=>'<div class="tt-note-item"><div><strong>'+safe(n.code)+' · '+safe(n.label)+'</strong><small>'+safe(n.description||"Keine Zusatzbeschreibung")+'</small></div><button type="button" class="tt-action" data-delete-note="'+n.id+'">Löschen</button></div>').join(""):'<div class="table-empty">Noch keine eigenen Hinweise angelegt.</div>';
    host.querySelectorAll("[data-delete-note]").forEach(button=>button.addEventListener("click",()=>deleteNote(button.dataset.deleteNote)));
  }
  async function saveNote(event) {
    event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
    const code=String(fd.get("code")||"").trim().toUpperCase();
    const label=String(fd.get("label")||"").trim();
    const description=String(fd.get("description")||"").trim();
    if(!/^[A-Z0-9]{1,5}$/.test(code)){say("tt-note-feedback","Das Kürzel darf 1–5 Zeichen enthalten (Buchstaben/Zahlen).",true);return;}
    if(!label){say("tt-note-feedback","Bitte eine Bezeichnung eingeben.",true);return;}
    const {data,error}=await db().from("avg_service_notes").insert({operator_id:operatorId,code,label,description:description||null}).select().single();
    if(error){say("tt-note-feedback","Hinweis konnte nicht gespeichert werden: "+error.message,true);return;}
    state.notes.push(data);state.notes.sort((a,b)=>a.code.localeCompare(b.code,"de"));renderNoteOptions();renderNoteList();form.reset();say("tt-note-feedback","Hinweis gespeichert und im Fahrteditor verfügbar.");
  }
  async function deleteNote(id) {
    const note=state.notes.find(n=>n.id===id);if(!note)return;
    const {error}=await db().from("avg_service_notes").delete().eq("id",id);
    if(error){say("tt-note-feedback","Hinweis konnte nicht gelöscht werden: "+error.message,true);return;}
    state.notes=state.notes.filter(n=>n.id!==id);renderNoteOptions();renderNoteList();say("tt-note-feedback","Hinweis gelöscht. Bereits gespeicherte Fahrten behalten ihren Hinweistext.");
  }
  function renderEditStopEditor(rows) {
    let previousDeparture=null;
    $("tt-edit-stop-editor").innerHTML='<table class="vehicle-table tt-stop-times"><thead><tr><th>Haltestelle</th><th>Ankunft</th><th>Abfahrt</th></tr></thead><tbody>'+rows.map((r,i)=>{
      const arrival=timeValue(r.scheduled_arrival_time),departure=timeValue(r.scheduled_departure_time);
      return '<tr><td>'+safe(r.avg_stops?.name||("Haltestelle "+(i+1)))+'</td><td><input type="time" data-edit-arrival="'+i+'" value="'+arrival+'"></td><td><input type="time" data-edit-departure="'+i+'" value="'+departure+'"></td></tr>';
    }).join("")+'</tbody></table>';
  }
  async function openTripEditor(id) {
    const trip=state.trips.find(t=>t.id===id);if(!trip)return;
    const {data,error}=await db().from("avg_trip_stops").select("id,stop_id,stop_sequence,scheduled_arrival_time,scheduled_departure_time,avg_stops(name)").eq("trip_id",id).order("stop_sequence");
    if(error){say("tt-trip-feedback","Fahrtdaten konnten nicht geöffnet werden: "+error.message,true);return;}
    state.editingTripId=id;
    const form=$("tt-edit-trip-form");
    form.elements.trip_number.value=trip.trip_number||"";
    form.elements.departure_time.value=timeValue(trip.scheduled_departure_time||trip.scheduled_start);
    form.elements.vehicle_id.value=trip.vehicle_id||"";
    const note=trip.service_note_code;
    let noteValue=trip.service_note_rule||"none";
    if(note && !["S","F","W"].includes(note)){
      const custom=state.notes.find(n=>n.code===note);noteValue=custom?"custom:"+custom.id:"none";
    }
    renderNoteOptions(noteValue,"tt-edit-note-rule");$("tt-edit-note-rule").value=noteValue;
    form.elements.service_note_text.value=trip.service_note_text||"";
    renderEditStopEditor(data||[]);
    $("tt-edit-trip-heading").textContent="Fahrt "+(trip.trip_number||"ohne Nummer")+" bearbeiten";
    $("tt-edit-trip-panel").hidden=false;
    $("tt-edit-trip-panel").scrollIntoView({behavior:"smooth",block:"start"});
  }
  async function saveEditedTrip(event) {
    event.preventDefault();const id=state.editingTripId;if(!id)return;
    const form=event.currentTarget,fd=new FormData(form),departure=String(fd.get("departure_time")||"");
    if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(departure)){say("tt-edit-feedback","Bitte eine gültige Abfahrtszeit angeben.",true);return;}
    const stopInputs=[...$("tt-edit-stop-editor").querySelectorAll("[data-edit-arrival]")];
    const stopRows=stopInputs.map((input,i)=>{
      const arrival=input.value,leave=$("tt-edit-stop-editor").querySelector('[data-edit-departure="'+i+'"]').value;
      if(!arrival||!leave||leave<arrival)throw new Error("Bitte für jede Haltestelle gültige Ankunfts- und Abfahrtszeiten eintragen.");
      return {arrival,leave};
    });
    if(!stopRows.length){say("tt-edit-feedback","Keine Haltestellenzeiten gefunden.",true);return;}
    if(stopRows[0].arrival!==departure){say("tt-edit-feedback","Die Ankunft an der ersten Haltestelle muss der Abfahrtszeit der Fahrt entsprechen.",true);return;}
    const noteValue=String(fd.get("service_note_rule")||"none");
    let noteCode=null,noteRule=noteValue,noteText=String(fd.get("service_note_text")||"").trim()||null;
    if(noteValue.startsWith("custom:")){const n=state.notes.find(x=>x.id===noteValue.slice(7));noteCode=n?.code||null;noteRule="none";if(!noteText)noteText=n?.description||n?.label||null;}
    else {noteCode=({school_days:"S",school_holidays:"F",weekends:"W"})[noteValue]||null;}
    const vehicleId=String(fd.get("vehicle_id")||"")||null;
    const finalArrival=stopRows[stopRows.length-1].arrival;
    const {error:updateError}=await db().from("avg_trips").update({
      trip_number:String(fd.get("trip_number")||"").trim()||null,
      scheduled_departure_time:departure+":00",scheduled_arrival_time:finalArrival+":00",
      scheduled_start:null,scheduled_end:null,vehicle_id:vehicleId,
      service_note_code:noteCode,service_note_rule:noteRule,service_note_text:noteText
    }).eq("id",id);
    if(updateError){say("tt-edit-feedback","Fahrt konnte nicht gespeichert werden: "+updateError.message,true);return;}
    const {error:deleteError}=await db().from("avg_trip_stops").delete().eq("trip_id",id);
    if(deleteError){say("tt-edit-feedback","Fahrt wurde geändert, Haltestellenzeiten konnten aber nicht aktualisiert werden: "+deleteError.message,true);return;}
    const {error:insertError}=await db().from("avg_trip_stops").insert(stopRows.map((r,i)=>({trip_id:id,stop_id:state.routeStops[i]?.stop_id,stop_sequence:i+1,scheduled_arrival_time:r.arrival+":00",scheduled_departure_time:r.leave+":00",scheduled_arrival:null,scheduled_departure:null})));
    if(insertError){say("tt-edit-feedback","Fahrt wurde geändert, Haltestellenzeiten konnten aber nicht gespeichert werden: "+insertError.message,true);return;}
    say("tt-edit-feedback","Fahrt und Haltestellenzeiten gespeichert.");await loadTrips();
  }
  function closeTripEditor(){state.editingTripId=null;$("tt-edit-trip-panel").hidden=true;}

  async function saveCalendar(event) {
    event.preventDefault();
    const form=event.currentTarget,fd=new FormData(form);
    const type=String(fd.get("service_type")||"weekday");
    const weekdays={daily:[1,2,3,4,5,6,7],weekday:[1,2,3,4,5],saturday:[6],sunday_holiday:[7]}[type];
    const payload={operator_id:operatorId,name:String(fd.get("name")).trim(),service_type:type,weekdays,includes_public_holidays:(type==="sunday_holiday"||type==="daily"),valid_from:null,valid_until:null,exceptions:[]};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;
    const {data,error}=await db().from("avg_service_calendars").insert(payload).select().single();button.disabled=false;
    if(error){say("tt-calendar-feedback","Fahrplanart konnte nicht gespeichert werden: "+error.message,true);return;}
    state.calendars.push(data);state.calendars.sort((a,b)=>(a.service_type||"").localeCompare(b.service_type||"")||a.name.localeCompare(b.name,"de"));
    renderCalendars();renderCalendarPicker();form.reset();$("tt-service-type").value="weekday";
    say("tt-calendar-feedback","Fahrplanart gespeichert.");
  }
  function addMinutes(value,minutes){const [h,m]=value.split(":").map(Number);return h*60+m+minutes;}
  function tripNumberForIndex(base,index) {
    if(!base)return null;
    if(/^\d+$/.test(base))return String(Number(base)+index);
    return index===0?base:base+"-"+(index+1);
  }
  function collectStopTimes(departure) {
    let cursor=addMinutes(departure,0);
    return state.routeStops.map((row,index)=>{
      const travel=index===0?0:Number($("tt-stop-time-editor").querySelector('[data-travel="'+index+'"]').value||0);
      const dwell=Number($("tt-stop-time-editor").querySelector('[data-dwell="'+index+'"]').value||0);
      const arrival=index===0?cursor:addMinutes(timeFromMinutes(cursor),travel);
      const leave=arrival+dwell;cursor=leave;
      return {stop_id:row.stop_id,stop_sequence:index+1,scheduled_arrival_time:timeFromMinutes(arrival),scheduled_departure_time:timeFromMinutes(leave)};
    });
  }
  async function createTrips(hourly) {
    const form=$("tt-trip-form"),fd=new FormData(form);
    const line=state.lines.find(x=>x.id===state.selectedLineId);
    if(!line){say("tt-trip-feedback","Bitte zuerst eine Linie auswählen.",true);return;}
    if(state.routeStops.length<2){say("tt-trip-feedback","Die ausgewählte Richtung benötigt mindestens zwei Haltestellen.",true);return;}
    const calendar=state.calendars.find(c=>c.id===fd.get("calendar_id"));
    if(!calendar){say("tt-trip-feedback","Bitte eine Fahrplanart auswählen.",true);return;}
    const departure=String(fd.get("departure_time")||"").trim();
    if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(departure)){say("tt-trip-feedback","Bitte eine gültige Abfahrtszeit im Format HH:MM angeben, zum Beispiel 06:00.",true);return;}
    const vehicleId=String(fd.get("vehicle_id")||"")||null;
    if(vehicleId){
      const vehicle=state.vehicles.find(v=>v.id===vehicleId);
      if(!vehicle||vehicle.status!=="available"||vehicle.mode!==line.mode){say("tt-trip-feedback","Das ausgewählte Fahrzeug ist nicht verfügbar oder passt nicht zum Verkehrsmittel der Linie.",true);return;}
    }
    const departures=[departure];
    if(hourly){
      const end=String($("tt-repeat-until").value||"").trim();
      if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(end)){say("tt-trip-feedback","Bitte eine gültige Endzeit im Format HH:MM angeben.",true);return;}
      const startMinutes=Number(departure.slice(0,2))*60+Number(departure.slice(3,5));
      const endMinutes=Number(end.slice(0,2))*60+Number(end.slice(3,5));
      if(endMinutes<startMinutes){say("tt-trip-feedback","Die Endzeit muss nach der ersten Abfahrt liegen.",true);return;}
      if(endMinutes===startMinutes){say("tt-trip-feedback","Die Endzeit entspricht bereits der ersten Abfahrt. Für die Weiterplanung muss sie später liegen.",true);return;}
      for(let minute=startMinutes+60;minute<=endMinutes;minute+=60)departures.push(String(Math.floor(minute/60)).padStart(2,"0")+":"+String(minute%60).padStart(2,"0"));
    }
    const noteValue=String(fd.get("service_note_rule")||"none");
    const noteCodes={school_days:"S",school_holidays:"F",weekends:"W"};
    const noteTexts={school_days:"Nur an Schultagen",school_holidays:"Nur in den Ferien",weekends:"Nur am Wochenende"};
    const customNote=noteValue.startsWith("custom:")?state.notes.find(n=>n.id===noteValue.slice(7)):null;
    const noteRule=customNote?"none":noteValue;
    const noteCode=customNote?.code||noteCodes[noteRule]||null;
    const noteText=String(fd.get("service_note_text")||"").trim()||(customNote?.description||customNote?.label||noteTexts[noteRule]||null);
    const baseNumber=String(fd.get("trip_number")||"").trim();
    const button=hourly?$("tt-expand-trips"):$("tt-save-trip");
    const originalText=button.textContent;
    button.disabled=true;button.textContent="Speichere …";
    const createdIds=[];
    try {
      for(let index=0;index<departures.length;index++){
        const time=departures[index],times=collectStopTimes(time);
        const tripPayload={
          operator_id:operatorId,line_id:line.id,calendar_id:calendar.id,vehicle_id:vehicleId,
          trip_number:tripNumberForIndex(baseNumber,index),direction:state.direction,
          scheduled_departure_time:time+":00",
          scheduled_arrival_time:timeValue(times[times.length-1].scheduled_arrival_time),
          scheduled_start:null,scheduled_end:null,
          service_note_code:noteCode,service_note_rule:noteRule,
          service_note_text:noteText,status:"planned"
        };
        const {data:trip,error:tripError}=await db().from("avg_trips").insert(tripPayload).select("id,trip_number").single();
        if(tripError)throw new Error("Fahrt "+time+" konnte nicht gespeichert werden: "+tripError.message);
        createdIds.push(trip.id);
        const stopRows=times.map(stop=>({...stop,trip_id:trip.id,scheduled_arrival:null,scheduled_departure:null}));
        const {error:stopsError}=await db().from("avg_trip_stops").insert(stopRows);
        if(stopsError)throw new Error("Haltestellenzeiten für Fahrt "+time+" konnten nicht gespeichert werden: "+stopsError.message);
      }
    } catch(error) {
      if(createdIds.length)await db().from("avg_trips").delete().in("id",createdIds);
      button.disabled=false;button.textContent=originalText;
      say("tt-trip-feedback",error.message,true);
      return;
    }
    button.disabled=false;button.textContent=originalText;
    say("tt-trip-feedback",hourly?(createdIds.length+" Fahrten von "+departure+" bis "+departures[departures.length-1]+" Uhr wurden gespeichert. Du kannst sie jetzt einzeln im Fahrtenverzeichnis prüfen."):"Einzelfahrt "+(tripNumberForIndex(baseNumber,0)||"")+" wurde einschließlich aller Haltestellenzeiten gespeichert.");
    await loadTrips();
  }
  async function saveTrip(event) { event.preventDefault(); await createTrips(false); }
  async function cancelTrip(id) {
    const {error}=await db().from("avg_trips").update({status:"cancelled"}).eq("id",id);
    if(error){say("tt-trip-feedback","Fahrt konnte nicht geändert werden: "+error.message,true);return;}
    await loadTrips();
  }
  function init() {
    $("tt-calendar-form").addEventListener("submit",saveCalendar);
    $("tt-note-form").addEventListener("submit",saveNote);
    $("tt-edit-trip-form").addEventListener("submit",saveEditedTrip);
    $("tt-edit-trip-cancel").addEventListener("click",closeTripEditor);
    $("tt-trip-form").addEventListener("submit",saveTrip);
    $("tt-expand-trips").addEventListener("click",()=>createTrips(true));
    $("tt-line-select").addEventListener("change",async event=>{state.selectedLineId=event.target.value;await loadLineData();});
    $("tt-direction-select").addEventListener("change",async event=>{state.direction=Number(event.target.value);await loadLineData();});
    document.querySelector('.tab[data-view="planning"]').addEventListener("click",loadAll);
    document.querySelectorAll('[data-open="planning"]').forEach(button=>button.addEventListener("click",loadAll));
    if(window.avgDatabaseReady)window.avgDatabaseReady.then(ready=>{if(ready)loadAll();});
  }
  init();
})();

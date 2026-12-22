(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { lines: [], calendars: [], vehicles: [], trips: [], routeStops: [], selectedLineId: "", direction: 1, loading: false };
  const safe = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const say = (id, message, error = false) => { const el=$(id); if(el){el.textContent=message;el.className=error?"feedback-error":"";} };
  const time = value => value ? new Date(value).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}) : "—";
  const dateToday = () => { const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-"); };
  const selectedLine = () => state.lines.find(line=>line.id===state.selectedLineId);
  const directionName = (line,dir) => (dir===1?line?.direction_1_name:line?.direction_2_name) || (dir===1?"Richtung 1":"Richtung 2");

  async function loadAll() {
    if(state.loading)return;
    state.loading=true;
    $("timetable-status").textContent="Daten werden geladen …";
    try {
      const [lines,calendars,vehicles] = await Promise.all([
        db().from("avg_lines").select("id,line_number,mode,name,color,status,direction_1_name,direction_2_name").neq("status","archived").order("line_number"),
        db().from("avg_service_calendars").select("*").eq("operator_id",operatorId).order("name"),
        db().from("avg_vehicles").select("id,fleet_number,mode,status").eq("operator_id",operatorId).order("fleet_number")
      ]);
      if(lines.error)throw lines.error;
      if(calendars.error)throw calendars.error;
      if(vehicles.error)throw vehicles.error;
      state.lines=lines.data||[];state.calendars=calendars.data||[];state.vehicles=vehicles.data||[];
      renderLinePicker();renderCalendars();renderCalendarPicker();renderVehicles();
      $("timetable-status").textContent="Datenbank verbunden";
      if(state.selectedLineId)await loadLineData();
      else if(state.lines.length){state.selectedLineId=state.lines[0].id;$("tt-line-select").value=state.selectedLineId;await loadLineData();}
    } catch(error) {
      console.error("Fahrplaneditor:",error);
      $("timetable-status").textContent="Ladefehler";
      say("tt-trip-feedback","Daten konnten nicht geladen werden: "+error.message,true);
    } finally {state.loading=false;}
  }

  function renderLinePicker() {
    $("tt-line-select").innerHTML='<option value="">Linie auswählen …</option>'+state.lines.map(line=>'<option value="'+line.id+'">Linie '+safe(line.line_number)+' · '+safe(line.name|| (line.mode==="bus"?"Bus":"Straßenbahn"))+'</option>').join("");
    if(state.selectedLineId)$("tt-line-select").value=state.selectedLineId;
  }
  function renderCalendars() {
    $("tt-calendar-list").innerHTML=state.calendars.length?state.calendars.map(c=>{
      const days=(c.weekdays||[]).map(Number).sort((a,b)=>a-b).map(n=>["","Mo","Di","Mi","Do","Fr","Sa","So"][n]).join(" · ");
      const validity=[c.valid_from?new Date(c.valid_from+"T00:00:00").toLocaleDateString("de-DE"):"offen",c.valid_until?new Date(c.valid_until+"T00:00:00").toLocaleDateString("de-DE"):"offen"].join(" – ");
      return '<div class="tt-calendar-item"><div><strong>'+safe(c.name)+'</strong><div>'+safe(days||"Keine Wochentage")+' · '+safe(validity)+'</div></div></div>';
    }).join(""):'<div class="table-empty">Noch keine Betriebstage angelegt.</div>';
  }
  function renderCalendarPicker() {
    const current=$("tt-trip-form").elements.calendar_id.value;
    $("tt-calendar-select").innerHTML='<option value="">Kein Kalender</option>'+state.calendars.map(c=>'<option value="'+c.id+'">'+safe(c.name)+'</option>').join("");
    if(current)$("tt-calendar-select").value=current;
  }
  function renderVehicles() {
    $("tt-vehicle-select").innerHTML='<option value="">Noch kein Fahrzeug zugewiesen</option>'+state.vehicles.filter(v=>v.status==="available").map(v=>'<option value="'+v.id+'">'+String(v.fleet_number).padStart(v.fleet_number<201?3:0,"0")+' · '+(v.mode==="bus"?"Bus":"Straßenbahn")+'</option>').join("");
  }

  async function loadLineData() {
    const line=selectedLine();
    if(!line){state.routeStops=[];$("tt-line-summary").textContent="Wähle eine Linie.";renderStopEditor();renderTrips([]);return;}
    state.direction=Number($("tt-direction-select").value||1);
    $("tt-direction-select").options[0].text=directionName(line,1);
    $("tt-direction-select").options[1].text=directionName(line,2);
    $("tt-direction-select").disabled=false;
    $("tt-line-summary").textContent="Linie "+line.line_number+" · "+(line.mode==="bus"?"Bus":"Straßenbahn")+" · "+directionName(line,state.direction);
    const {data,error}=await db().from("avg_line_stops").select("id,stop_id,direction,stop_sequence,avg_stops(id,name,public_code,latitude,longitude)").eq("line_id",line.id).eq("direction",state.direction).order("stop_sequence");
    if(error){say("tt-trip-feedback","Haltestellen konnten nicht geladen werden: "+error.message,true);return;}
    state.routeStops=data||[];
    renderStopEditor();
    await loadTrips();
  }

  function renderStopEditor() {
    const host=$("tt-stop-time-editor");
    if(state.routeStops.length<2){host.innerHTML='<div class="table-empty">Für diese Richtung werden mindestens zwei zugeordnete Haltestellen benötigt.</div>';$("tt-save-trip").disabled=true;return;}
    $("tt-save-trip").disabled=false;
    host.innerHTML='<table class="vehicle-table tt-stop-times"><thead><tr><th>Nr.</th><th>Haltestelle</th><th>Fahrzeit ab vorheriger (Min.)</th><th>Aufenthalt (Min.)</th></tr></thead><tbody>'+state.routeStops.map((row,i)=>{
      const stop=row.avg_stops||{};
      return '<tr><td class="tt-sequence">'+(i+1)+'</td><td class="tt-time-label">'+safe(stop.name||"Haltestelle")+'</td><td><input type="number" min="0" max="240" step="1" value="'+(i===0?0:5)+'" data-travel="'+i+'" '+(i===0?"disabled":"")+' aria-label="Fahrzeit zu '+safe(stop.name)+'"></td><td><input type="number" min="0" max="60" step="1" value="'+(i===0?0:1)+'" data-dwell="'+i+'" aria-label="Aufenthalt '+safe(stop.name)+'"></td></tr>';
    }).join("")+'</tbody></table>';
  }

  async function loadTrips() {
    const line=selectedLine();if(!line)return;
    const {data,error}=await db().from("avg_trips").select("id,trip_number,direction,scheduled_start,scheduled_end,status,calendar_id,vehicle_id,avg_service_calendars(name),avg_vehicles(fleet_number)").eq("line_id",line.id).order("scheduled_start");
    if(error){say("tt-trip-feedback","Fahrten konnten nicht geladen werden: "+error.message,true);return;}
    state.trips=data||[];renderTrips(state.trips);
  }
  function renderTrips(rows) {
    $("tt-trip-count").textContent=rows.length+" FAHRTEN";
    if(!rows.length){$("tt-trip-table").innerHTML='<tr><td colspan="8" class="table-empty">Für diese Linie sind noch keine Fahrten angelegt.</td></tr>';return;}
    $("tt-trip-table").innerHTML=rows.map(trip=>{
      const cal=trip.avg_service_calendars?.name||"—";
      const vehicle=trip.avg_vehicles?.fleet_number;
      return '<tr><td><strong>'+safe(trip.trip_number||"—")+'</strong></td><td>'+safe(directionName(selectedLine(),trip.direction))+'</td><td>'+time(trip.scheduled_start)+'</td><td>'+time(trip.scheduled_end)+'</td><td>'+safe(cal)+'</td><td>'+(vehicle?String(vehicle).padStart(vehicle<201?3:0,"0"):"—")+'</td><td><span class="tt-status '+(trip.status==="cancelled"?"cancelled":"")+'">'+(trip.status==="cancelled"?"Ausgefallen":trip.status==="planned"?"Geplant":safe(trip.status))+'</span></td><td>'+(trip.status==="cancelled"?"—":'<button class="tt-action" data-cancel-trip="'+trip.id+'">Ausfallen lassen</button>')+'</td></tr>';
    }).join("");
    document.querySelectorAll("[data-cancel-trip]").forEach(button=>button.addEventListener("click",()=>{if(button.dataset.confirmed==="yes"){cancelTrip(button.dataset.cancelTrip);return;}button.dataset.confirmed="yes";button.textContent="Ausfall bestätigen";button.classList.add("cancel-confirm");}));
  }

  async function saveCalendar(event) {
    event.preventDefault();
    const form=event.currentTarget,fd=new FormData(form);
    const weekdays=fd.getAll("weekday").map(Number).sort((a,b)=>a-b);
    if(!weekdays.length){say("tt-calendar-feedback","Bitte mindestens einen Betriebstag auswählen.",true);return;}
    const validFrom=fd.get("valid_from")||null,validUntil=fd.get("valid_until")||null;
    if(validFrom&&validUntil&&validFrom>validUntil){say("tt-calendar-feedback","Das Gültigkeitsende liegt vor dem Beginn.",true);return;}
    const payload={operator_id:operatorId,name:String(fd.get("name")).trim(),weekdays,valid_from:validFrom,valid_until:validUntil,exceptions:[]};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;
    const {data,error}=await db().from("avg_service_calendars").insert(payload).select().single();
    button.disabled=false;
    if(error){say("tt-calendar-feedback","Kalender konnte nicht gespeichert werden: "+error.message,true);return;}
    state.calendars.push(data);state.calendars.sort((a,b)=>a.name.localeCompare(b.name,"de"));
    renderCalendars();renderCalendarPicker();form.reset();
    form.querySelectorAll('input[name="weekday"][value="1"],input[name="weekday"][value="2"],input[name="weekday"][value="3"],input[name="weekday"][value="4"],input[name="weekday"][value="5"]').forEach(el=>el.checked=true);
    say("tt-calendar-feedback","Betriebskalender gespeichert.");
  }

  function addMinutes(date,minutes){return new Date(date.getTime()+minutes*60000);}
  async function saveTrip(event) {
    event.preventDefault();
    const line=selectedLine(),form=event.currentTarget,fd=new FormData(form);
    if(!line){say("tt-trip-feedback","Bitte zuerst eine Linie auswählen.",true);return;}
    if(state.routeStops.length<2){say("tt-trip-feedback","Die ausgewählte Richtung benötigt mindestens zwei Haltestellen.",true);return;}
    const calendar=state.calendars.find(c=>c.id===fd.get("calendar_id"));
    const date=String(fd.get("service_date")||"");
    const departure=String(fd.get("departure_time")||"");
    if(!date||!departure){say("tt-trip-feedback","Bezugsdatum und erste Abfahrt sind erforderlich.",true);return;}
    if(calendar){
      const day=new Date(date+"T12:00:00").getDay();
      const weekday=day===0?7:day;
      if(!(calendar.weekdays||[]).map(Number).includes(weekday)){say("tt-trip-feedback","Das Bezugsdatum liegt nicht auf einem Betriebstag des gewählten Kalenders.",true);return;}
      if(calendar.valid_from&&date<calendar.valid_from||calendar.valid_until&&date>calendar.valid_until){say("tt-trip-feedback","Das Bezugsdatum liegt außerhalb der Kalendergültigkeit.",true);return;}
    }
    const vehicleId=String(fd.get("vehicle_id")||"")||null;
    if(vehicleId){
      const vehicle=state.vehicles.find(v=>v.id===vehicleId);
      if(!vehicle||vehicle.status!=="available"||vehicle.mode!==line.mode){say("tt-trip-feedback","Das ausgewählte Fahrzeug ist nicht verfügbar oder passt nicht zum Verkehrsmittel der Linie.",true);return;}
    }
    const first=new Date(date+"T"+departure+":00");
    if(Number.isNaN(first.getTime())){say("tt-trip-feedback","Ungültige Abfahrtszeit.",true);return;}
    let cursor=first;
    const times=state.routeStops.map((row,index)=>{
      const travel=index===0?0:Number($("tt-stop-time-editor").querySelector('[data-travel="'+index+'"]').value||0);
      const dwell=Number($("tt-stop-time-editor").querySelector('[data-dwell="'+index+'"]').value||0);
      const arrival=index===0?new Date(first):addMinutes(cursor,travel);
      const leave=addMinutes(arrival,dwell);
      cursor=leave;
      return {stop_id:row.stop_id,stop_sequence:index+1,scheduled_arrival:arrival.toISOString(),scheduled_departure:leave.toISOString()};
    });
    const button=$("tt-save-trip");button.disabled=true;button.textContent="Speichere …";
    const tripPayload={operator_id:operatorId,line_id:line.id,calendar_id:calendar?.id||null,vehicle_id:vehicleId,trip_number:String(fd.get("trip_number")||"").trim()||null,direction:state.direction,scheduled_start:times[0].scheduled_departure,scheduled_end:times[times.length-1].scheduled_arrival,status:"planned"};
    const {data:trip,error}=await db().from("avg_trips").insert(tripPayload).select().single();
    if(error){button.disabled=false;button.textContent="Fahrt speichern";say("tt-trip-feedback","Fahrt konnte nicht gespeichert werden: "+error.message,true);return;}
    const {error:stopsError}=await db().from("avg_trip_stops").insert(times.map(t=>({...t,trip_id:trip.id})));
    if(stopsError){
      await db().from("avg_trips").delete().eq("id",trip.id);
      button.disabled=false;button.textContent="Fahrt speichern";
      say("tt-trip-feedback","Haltestellenzeiten konnten nicht gespeichert werden; der Fahrtdatensatz wurde zurückgerollt: "+stopsError.message,true);return;
    }
    button.disabled=false;button.textContent="Fahrt speichern";
    say("tt-trip-feedback","Fahrt "+(trip.trip_number||"")+" wurde mit "+times.length+" Haltestellen gespeichert.");
    await loadTrips();
  }

  async function cancelTrip(id) {
    const {error}=await db().from("avg_trips").update({status:"cancelled"}).eq("id",id);
    if(error){say("tt-trip-feedback","Fahrt konnte nicht geändert werden: "+error.message,true);return;}
    await loadTrips();
  }

  function init() {
    $("tt-calendar-form").addEventListener("submit",saveCalendar);
    $("tt-trip-form").addEventListener("submit",saveTrip);
    $("tt-line-select").addEventListener("change",async event=>{state.selectedLineId=event.target.value;await loadLineData();});
    $("tt-direction-select").addEventListener("change",async event=>{state.direction=Number(event.target.value);await loadLineData();});
    document.querySelector('.tab[data-view="planning"]').addEventListener("click",loadAll);
    document.querySelectorAll('[data-open="planning"]').forEach(button=>button.addEventListener("click",loadAll));
    if(window.avgDatabaseReady)window.avgDatabaseReady.then(ready=>{if(ready)loadAll();});
    $("tt-trip-form").elements.service_date.value=dateToday();
  }
  init();
})();
(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { initialized:false, loading:false, map:null, locationMap:null, locationMarker:null, layers:null, vehicleLayer:null, incidentLayer:null, constructionLayer:null, constructionSites:[], vehicleMarkers:new Map(), tripStopsByTrip:new Map(), lines:[], stops:[], trips:[], tripStops:[], calendars:[], vehicles:[], incidents:[], dispatches:[], specialOverrides:[], specialSettings:null, incidentChannel:null, policeNextMinute:null, policeSending:false, specialChannel:null, dispositions:[] };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const vehicleStatus = {available:"Einsatzbereit",in_service:"Im Einsatz",maintenance:"In Wartung",out_of_service:"Außer Betrieb",retired:"Ausgemustert"};
  const severityLabels = {info:"INFORMATION",warning:"STÖRUNG",critical:"BETRIEBSBEHINDERND"};
  const incidentStatus = {open:"Offen",in_progress:"In Bearbeitung",resolved:"Erledigt"};
  const incidentSources = {leitstelle:"Leitstelle",polizei:"Polizei",feuerwehr:"Feuerwehr",verkehr:"Verkehrsbehörde",fahrer:"AVG-Fahrer",system:"Betriebssystem"};
  const confirmationLabels = {received:"Eingegangen · ungeprüft",checking:"Wird geprüft",confirmed:"Bestätigt"};
  const timeOnly = value => value ? String(value).slice(0,5) : "—";
  const say = (id,message,error=false) => {const el=$(id);if(el){el.textContent=message;el.className=error?"feedback-error":"";}};
  const fleetNo = n => Number(n)>=201?String(n):String(n??"").padStart(3,"0");
  function currentClock(){return $("simulation-clock")?.textContent||"05:00:00";}
  function dayType(){
    if(state.specialSettings?.base_calendar)return state.specialSettings.base_calendar;
    if(typeof window.avgServiceDayType==="function")return window.avgServiceDayType();
    const raw=$("operating-date")?.textContent||"22.12.2026";
    const p=raw.split(".");const date=p.length===3?new Date(Number(p[2]),Number(p[1])-1,Number(p[0])):new Date();
    const d=date.getDay();return d===0?"sunday_holiday":d===6?"saturday":"weekday";
  }
  function updateClock(){
    $("control-clock").textContent=currentClock();
    $("control-operating-date").textContent=$("operating-date")?.textContent||"22.12.2026";
    $("control-operation-state").textContent=$("simulation-state")?.textContent?.includes("aktiv")||$("simulation-state")?.textContent?.includes("läuft")?"BETRIEB LÄUFT":"BETRIEBSSERVER VERBINDEN";
  }
  async function loadPagedTrips(){
    const rows=[];
    let from=0;
    while(true){
      const {data,error}=await db().from("avg_trips")
        .select("id,line_id,calendar_id,vehicle_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,status,service_note_code,service_note_rule,service_note_text")
        .eq("operator_id",operatorId).order("scheduled_departure_time").range(from,from+999);
      if(error)throw error;
      rows.push(...(data||[]));
      if(!data||data.length<1000)break;
      from+=1000;
    }
    return {data:rows,error:null};
  }
  async function loadPagedTripStops(){
    const rows=[];
    let from=0;
    while(true){
      const {data,error}=await db().from("avg_trip_stops")
        .select("trip_id,stop_id,stop_sequence,scheduled_arrival_time,scheduled_departure_time,avg_stops(name,latitude,longitude)")
        .order("trip_id").order("stop_sequence").range(from,from+999);
      if(error)throw error;
      rows.push(...(data||[]));
      if(!data||data.length<1000)break;
      from+=1000;
    }
    return {data:rows,error:null};
  }
  async function loadAll(){
    if(state.loading)return;
    if(!db()){$("control-db-status").textContent="Supabase-Verbindung nicht initialisiert";return;}
    state.loading=true;$("control-db-status").textContent="Lade Betriebsdaten …";
    try{
      const loadPromise=Promise.all([
        db().from("avg_lines").select("id,line_number,mode,name,color,status,route_geometry,direction_1_name,direction_2_name").neq("status","archived").order("line_number"),
        db().from("avg_line_stops").select("id,line_id,stop_id,direction,stop_sequence,avg_stops(name,public_code,latitude,longitude)").order("stop_sequence"),
        db().from("avg_vehicles").select("id,operator_id,fleet_number,mode,vehicle_type,status,manufacturer,model").eq("operator_id",operatorId).order("fleet_number"),
        loadPagedTrips(),
        loadPagedTripStops(),
        db().from("avg_service_calendars").select("id,name,service_type,weekdays,includes_public_holidays,valid_from,valid_until,exceptions").eq("operator_id",operatorId),
        db().from("avg_incidents").select("id,title,description,severity,status,started_at,resolved_at,line_id,vehicle_id,source_type,source_name,confirmation_status,affected_area,affected_stop_id,location_latitude,location_longitude,location_address,location_precision,valid_from_time,valid_until_time").eq("operator_id",operatorId).order("started_at",{ascending:false}).limit(100),
        db().from("avg_incident_dispatches").select("id,incident_id,vehicle_id,dispatch_text,status,created_at").eq("operator_id",operatorId).order("created_at",{ascending:false}).limit(500),
        db().from("avg_stops").select("id,name,public_code").eq("operator_id",operatorId).order("name"),
        db().from("avg_special_timetable").select("id,trip_id,action_type,status,created_at").eq("operator_id",operatorId).eq("service_date",operatingDateISO()).neq("status","cancelled").order("created_at"),
        db().from("avg_special_timetable_settings").select("base_calendar,operating_start_time,operating_end_time").eq("operator_id",operatorId).eq("service_date",operatingDateISO()).limit(1),
        db().from("avg_construction_sites").select("id,title,status,severity,affected_area,location_address,location_latitude,location_longitude,starts_at,ends_at,road_closure").eq("operator_id",operatorId).in("status",["reported","checking","planned","active"]).limit(300),
        db().from("avg_daily_trip_assignments").select("trip_id,vehicle_id,driver_id,status,assignment_source").eq("operator_id",operatorId).eq("service_date",operatingDateISO()).eq("status","active"),
        db().from("avg_trip_dispositions").select("id,incident_id,trip_id,action_type,delay_minutes,affected_stop_id,start_stop_id,end_stop_id,replacement_stop_id,detour_text,route_geometry,route_distance_m,route_duration_s,status,updated_at").eq("operator_id",operatorId).eq("status","active").or("service_date.is.null,service_date.eq."+ operatingDateISO()).limit(600)
      ]);
      const timeoutPromise=new Promise((_,reject)=>setTimeout(()=>reject(new Error("Zeitüberschreitung beim Laden der Leitstellendaten (25 Sekunden). Bitte Verbindung prüfen und erneut versuchen.")),25000));
      const [lines,stops,vehicles,trips,tripStops,calendars,incidents,dispatches,allStops,specialOverrides,specialSettings,constructionSites,dailyAssignments,dispositions]=await Promise.race([loadPromise,timeoutPromise]);
      for(const x of [lines,stops,vehicles,trips,tripStops,calendars,incidents,dispatches,allStops,specialOverrides,specialSettings,constructionSites,dailyAssignments,dispositions])if(x.error)throw x.error;
      state.lines=lines.data||[];state.stops=stops.data||[];state.vehicles=vehicles.data||[];state.trips=trips.data||[];state.tripStops=tripStops.data||[];state.tripStopsByTrip=new Map();state.tripStops.forEach(row=>{if(!state.tripStopsByTrip.has(row.trip_id))state.tripStopsByTrip.set(row.trip_id,[]);state.tripStopsByTrip.get(row.trip_id).push(row);});state.calendars=calendars.data||[];state.incidents=incidents.data||[];state.dispatches=dispatches.data||[];state.specialOverrides=specialOverrides.data||[];state.specialSettings=specialSettings.data?.[0]||null;state.constructionSites=constructionSites.data||[];state.dailyAssignments=dailyAssignments.data||[];state.dispositions=dispositions.data||[];
      renderSelectors();renderMetrics();renderFleet();renderIncidents();renderDepartures();renderMap();
      $("control-db-status").textContent="Datenbank verbunden";
      $("control-last-refresh").textContent=new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
    }catch(error){
      console.error("Leitstelle:",error);$("control-db-status").textContent="Datenfehler: "+error.message;$("control-map-state").textContent="Netzdaten konnten nicht geladen werden: "+error.message;
      $("control-departure-table").innerHTML='<tr><td colspan="8" class="table-empty">Betriebsdaten konnten nicht geladen werden: '+safe(error.message)+'</td></tr>';
    }finally{state.loading=false;}
  }
  function renderSelectors(){
    $("control-incident-line").innerHTML='<option value="">Keine Zuordnung</option>'+state.lines.map(l=>'<option value="'+l.id+'">Linie '+safe(l.line_number)+' · '+safe(l.name||"")+'</option>').join("");
    $("control-incident-vehicle").innerHTML='<option value="">Kein Fahrzeug</option>'+state.vehicles.map(v=>'<option value="'+v.id+'">'+fleetNo(v.fleet_number)+' · '+(v.mode==="bus"?"Bus":"Straßenbahn")+'</option>').join("");
    $("control-incident-stop").innerHTML='<option value="">Keine Zuordnung</option>'+Array.from(new Map(state.stops.map(x=>[x.stop_id,x.avg_stops])).entries()).filter(x=>x[1]).map(([id,stop])=>'<option value="'+id+'">'+safe(stop.name)+'</option>').join("");
  }
  function renderMetrics(){
    const buses=state.vehicles.filter(v=>v.mode==="bus").length,trams=state.vehicles.filter(v=>v.mode==="tram").length;
    const active=state.vehicles.filter(v=>v.status==="in_service").length;
    const open=state.incidents.filter(i=>i.status!=="resolved").length;
    const today=state.trips.filter(t=>{const c=state.calendars.find(x=>x.id===t.calendar_id);const line=state.lines.find(x=>x.id===t.line_id);return line?.status==="active"&&c&&calendarRuns(c)&&serviceNoteRuns(t);});
    const unassigned=today.filter(t=>t.status!=="cancelled"&&!specialTripCancelled(t.id)&&!t.vehicle_id).length;
    $("control-vehicle-total").textContent=state.vehicles.length;
    $("control-vehicle-detail").textContent=buses+" Busse · "+trams+" Straßenbahnen";
    $("control-vehicle-service").textContent=active;
    $("control-trip-total").textContent=today.filter(t=>t.status!=="cancelled"&&!specialTripCancelled(t.id)).length;
    $("control-trip-detail").textContent=state.lines.length+" Linien · "+unassigned+" ohne Fahrzeug";
    $("control-incident-total").textContent=open;
    $("control-incident-detail").textContent=state.incidents.filter(i=>i.status==="open").length+" neu · "+state.incidents.filter(i=>i.status==="in_progress").length+" in Bearbeitung";
  }
  function calendarRuns(calendar){
    if(!calendar)return false;
    const type=calendar.service_type;
    const d=dayType();
    const date=operatingDateISO();
    const jsDay=new Date(date+"T12:00:00").getDay();
    const isoDay=((jsDay+6)%7)+1;
    if(!(type==="daily"||type===d))return false;
    if(Array.isArray(calendar.weekdays)&&calendar.weekdays.length&&!calendar.weekdays.includes(isoDay))return false;
    if(calendar.valid_from&&date<calendar.valid_from)return false;
    if(calendar.valid_until&&date>calendar.valid_until)return false;
    if((calendar.exceptions?.excluded_dates||[]).includes(date))return false;
    if(calendar.exceptions?.exclude_dec24_31===true&&date.slice(5,7)==="12"&&Number(date.slice(8,10))>=24)return false;
    return true;
  }
  const schoolHolidayRanges=[
    ["2026-02-02","2026-02-03"],["2026-03-23","2026-04-07"],["2026-05-15","2026-05-15"],["2026-05-26","2026-05-26"],["2026-07-02","2026-08-12"],["2026-10-12","2026-10-24"],["2026-12-23","2027-01-09"],
    ["2027-02-01","2027-02-02"],["2027-03-22","2027-04-03"],["2027-05-07","2027-05-07"],["2027-05-18","2027-05-18"],["2027-07-08","2027-08-18"],["2027-10-16","2027-10-30"],["2027-12-23","2028-01-08"],
    ["2028-01-31","2028-02-01"],["2028-04-10","2028-04-22"],["2028-05-26","2028-05-26"],["2028-06-06","2028-06-06"],["2028-07-20","2028-08-30"],["2028-10-02","2028-10-02"],["2028-10-23","2028-11-04"],["2028-12-27","2029-01-06"],
    ["2029-02-01","2029-02-02"],["2029-03-19","2029-04-03"],["2029-04-30","2029-04-30"],["2029-05-11","2029-05-11"],["2029-05-22","2029-05-22"],["2029-07-19","2029-08-29"],["2029-10-04","2029-10-05"],["2029-10-22","2029-11-02"],["2029-12-21","2030-01-05"],
    ["2030-01-31","2030-02-01"],["2030-04-08","2030-04-23"],["2030-05-31","2030-05-31"],["2030-06-11","2030-06-11"],["2030-07-11","2030-08-21"]
  ];
  function operatingDateISO(){
    const raw=$("operating-date")?.textContent||"22.12.2026";
    const p=raw.split(".");
    return p.length===3?p[2]+"-"+p[1].padStart(2,"0")+"-"+p[0].padStart(2,"0"):new Date().toISOString().slice(0,10);
  }
  function isSchoolHoliday(dateISO){
    return schoolHolidayRanges.some(([from,to])=>dateISO>=from&&dateISO<=to);
  }
  function serviceNoteRuns(trip){
    const dateISO=operatingDateISO();
    const day=new Date(dateISO+"T12:00:00").getDay();
    const weekday=day>=1&&day<=5;
    const holiday=isSchoolHoliday(dateISO);
    if(trip.service_note_rule==="weekends")return day===0||day===6;
    if(trip.service_note_rule==="school_days")return weekday&&!holiday;
    if(trip.service_note_rule==="school_holidays")return weekday&&holiday;
    return true;
  }
  function specialOverrideFor(tripId){return state.specialOverrides.filter(x=>x.trip_id===tripId).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0]||null;}
  function specialTripCancelled(tripId){return specialOverrideFor(tripId)?.action_type==="cancel";}
  const tripStatusLabels={planned:"Geplant",running:"Unterwegs",completed:"Beendet",cancelled:"Ausfall"};
  function minutes(value){
    const t=timeOnly(value);if(!/^\d{2}:\d{2}$/.test(t))return null;
    const [h,m]=t.split(":").map(Number);return h*60+m;
  }
  function tripWindow(trip){
    const start=minutes(trip.scheduled_departure_time);let end=minutes(trip.scheduled_arrival_time);
    if(start===null)return null;
    if(end===null)end=start+90;
    if(end<=start)end+=1440;
    return {start,end};
  }
  function assignmentConflict(trip,vehicleId){
    const target=tripWindow(trip);if(!target)return "Abfahrtszeit fehlt";
    const conflicts=state.trips.filter(other=>{
      const otherCalendar=state.calendars.find(x=>x.id===other.calendar_id);if(other.id===trip.id||other.status==="cancelled"||!otherCalendar||!calendarRuns(otherCalendar)||specialTripCancelled(other.id))return false;
      const assigned=state.dailyAssignments.find(a=>a.trip_id===other.id&&a.status==="active");
      return (assigned?.vehicle_id||other.vehicle_id)===vehicleId;
    });
    for(const other of conflicts){
      const window=tripWindow(other);if(!window)continue;
      for(const shift of [-1440,0,1440]){
        const start=window.start+shift,end=window.end+shift;
        if(target.start<end+5&&target.end+5>start)return "Bereits für Fahrt "+(other.trip_number||"ohne Nummer")+" ("+timeOnly(other.scheduled_departure_time)+") eingeplant (inkl. 5 Min. Wendezeit)";
      }
    }
    return "";
  }
  function vehicleCanRun(vehicle,line){
    if(!vehicle||!line)return false;
    return vehicle.mode===line.mode&&!["maintenance","out_of_service","retired"].includes(vehicle.status);
  }
  function renderDepartures(){
    const clock=currentClock().slice(0,5);
    const toMinutes=value=>{
      const parts=String(value||"").split(":").map(Number);
      return parts.length>=2&&Number.isFinite(parts[0])&&Number.isFinite(parts[1])?parts[0]*60+parts[1]:-1;
    };
    const nowMinutes=toMinutes(clock),windowEnd=nowMinutes+60;
    const dispositions=window.avgTripDispositions||[];
    const rows=state.trips.map(t=>{
      const assignment=state.dailyAssignments.find(a=>a.trip_id===t.id&&a.status==="active");
      const effectiveVehicleId=assignment?.vehicle_id||t.vehicle_id;
      const effectiveDriverId=assignment?.driver_id||t.driver_id;
      const line=state.lines.find(l=>l.id===t.line_id),cal=state.calendars.find(x=>x.id===t.calendar_id),vehicle=state.vehicles.find(v=>v.id===effectiveVehicleId);
      const decision=dispositions.find(d=>d.trip_id===t.id);
      const delay=decision?.action_type==="delay"?Number(decision.delay_minutes||0):0;
      const newStart=decision?.action_type==="start_change"?(state.tripStopsByTrip.get(t.id)||[]).find(stop=>stop.stop_id===decision.start_stop_id):null;
      const departureTime=newStart?.scheduled_departure_time||t.scheduled_departure_time;
      let arrivalTime=t.scheduled_arrival_time;
      if(decision?.action_type==="short_turn"&&decision.end_stop_id){
        const endpoint=(state.tripStopsByTrip.get(t.id)||[]).find(stop=>stop.stop_id===decision.end_stop_id);
        if(endpoint?.scheduled_arrival_time)arrivalTime=endpoint.scheduled_arrival_time;
      }
      return {...t,vehicle_id:effectiveVehicleId,driver_id:effectiveDriverId,line,cal,vehicle,decision,specialCancelled:specialTripCancelled(t.id),serviceDayCancelled:!calendarRuns(cal)||specialTripCancelled(t.id),departureMinutes:toMinutes(timeOnly(departureTime))+delay,arrivalMinutes:toMinutes(timeOnly(arrivalTime))+delay};
    }).filter(t=>t.line&&t.cal&&(t.serviceDayCancelled||serviceNoteRuns(t)))
      .sort((a,b)=>a.departureMinutes-b.departureMinutes);
    const visible=rows.filter(t=>
      t.status==="running"||
      (t.departureMinutes>=nowMinutes&&t.departureMinutes<=windowEnd&&t.status!=="completed")
    );
    $("control-departure-count").textContent=visible.length+" FAHRTEN · 60 MIN";
    if(!visible.length){$("control-departure-table").innerHTML='<tr><td colspan="8" class="table-empty">In den nächsten 60 Minuten sind keine Abfahrten vorgesehen.</td></tr>';}
    else $("control-departure-table").innerHTML=visible.map(t=>{
      const dir=t.direction===1?(t.line.direction_1_name||"Richtung 1"):(t.line.direction_2_name||"Richtung 2");
      const decision=t.decision;
      const cancellation=(decision&&["cancel","mass_cancel"].includes(decision.action_type))||t.serviceDayCancelled;
      const delayEvent=decision?.action_type==="delay"?decision:null;
      const replacementName=decision?.replacement_stop_id?state.stops.find(s=>s.id===decision.replacement_stop_id)?.name:"";
      const skippedStopName=decision?.action_type==="skip_stop"&&decision.affected_stop_id?state.stops.find(s=>s.id===decision.affected_stop_id)?.name:"";
      const decisionLabel=decision?(decision.action_type==="detour"?(replacementName?"Umleitung · Ersatzhalt "+replacementName:"Umleitung"):decision.action_type==="skip_stop"?"Halt entfällt · "+(skippedStopName||"Haltestelle"):({short_turn:"Kurzführung",start_change:"Neuer Start ab "+(state.stops.find(s=>s.id===decision.start_stop_id)?.name||"Haltestelle"),cancel:"Fahrt abgebrochen",mass_cancel:"Fällt aus",continue:"Regulär"}[decision.action_type]||"Maßnahme")):"";
      const status=t.specialCancelled?"Fällt heute aus (Sonderfahrplan)":t.serviceDayCancelled?"Fällt heute aus (Fahrplan)":cancellation?(decision?.action_type==="cancel"?"Fahrt abgebrochen":"Fällt aus"):delayEvent?"+"+(delayEvent.delay_minutes||0)+" Min. Verspätung":decisionLabel||tripStatusLabels[t.status]||t.status||"Geplant";
      const options=state.vehicles.filter(v=>!t.serviceDayCancelled&&vehicleCanRun(v,t.line)).map(v=>'<option value="'+v.id+'" '+(v.id===t.vehicle_id?"selected":"")+'>'+fleetNo(v.fleet_number)+' · '+(v.mode==="bus"?"Bus":"Straßenbahn")+'</option>').join("");
      const actions=t.serviceDayCancelled?'<span class="control-action-done">Heute nicht disponieren</span>':cancellation?'<span class="control-action-done">Durch Betriebsmanagement aufgehoben</span>':t.status==="planned"?'<button class="control-action control-dispatch-button" data-assign-trip="'+t.id+'">Zuweisen</button><button class="control-action" data-trip-start="'+t.id+'">Start</button><button class="control-action control-cancel-trip" data-trip-cancel="'+t.id+'">Ausfall</button>':t.status==="running"?'<button class="control-action" data-trip-finish="'+t.id+'">Beenden</button>':t.status==="completed"?'<span class="control-action-done">Abgeschlossen</span>':'<button class="control-action" data-trip-restore="'+t.id+'">Wieder freigeben</button>';
      const detail=[decision?.detour_text,replacementName?"Ersatzhalt: "+replacementName:"",decision?.passenger_text,decision?.accessibility_text].filter(Boolean).join(" · ");
      const displayTime=n=>{const x=((n%1440)+1440)%1440;return String(Math.floor(x/60)).padStart(2,"0")+":"+String(x%60).padStart(2,"0");};
      return `<tr><td class="fleet-number">${displayTime(t.departureMinutes)}</td><td><strong style="color:${safe(t.line.color||"#416b98")}">${safe(t.line.line_number)}</strong></td><td>${safe(dir)}</td><td>${safe(t.trip_number||"—")}${detail?'<small class="ops-inline-note">'+safe(detail)+'</small>':""}</td><td>${displayTime(t.arrivalMinutes)}</td><td><select class="control-vehicle-select" data-trip-vehicle="${t.id}" aria-label="Fahrzeug für Fahrt ${safe(t.trip_number||"")}"><option value="">Nicht zugewiesen</option>${options}</select></td><td><span class="control-status ${cancellation?"cancelled":delayEvent?"delayed":safe(t.status||"planned")}">${safe(status)}</span></td><td><div class="control-dispatch-actions">${actions}</div></td></tr>`;
    }).join("");
    $("control-service-note").textContent="Anzeigezeitraum: aktuelle Simulationszeit bis 60 Minuten im Voraus. Laufende Fahrten bleiben sichtbar. S-/F-Fahrten werden anhand des eingestellten Betriebstags und des Schulferienkalenders gefiltert. Fahrzeugzuweisungen gelten für die jeweilige wiederkehrende Fahrt.";
  }
  async function assignVehicle(tripId){
    const trip=state.trips.find(t=>t.id===tripId),select=document.querySelector('[data-trip-vehicle="'+tripId+'"]');
    if(!trip||!select)return;
    const vehicleId=select.value||null;
    if(!vehicleId){say("control-dispatch-feedback","Bitte zuerst ein Fahrzeug auswählen.",true);return;}
    const vehicle=state.vehicles.find(v=>v.id===vehicleId),line=state.lines.find(l=>l.id===trip.line_id);
    if(!vehicleCanRun(vehicle,line)){say("control-dispatch-feedback","Das Fahrzeug ist für diese Fahrt nicht geeignet oder nicht verfügbar.",true);return;}
    const conflict=assignmentConflict(trip,vehicleId);
    if(conflict){say("control-dispatch-feedback","Zuweisung nicht möglich: "+conflict,true);return;}
    const payload={operator_id:operatorId,service_date:operatingDateISO(),trip_id:tripId,vehicle_id:vehicleId,driver_id:state.dailyAssignments.find(a=>a.trip_id===tripId)?.driver_id||trip.driver_id||null,assignment_source:"manual",status:"active",notes:"Manuelle tagesbezogene Zuweisung aus der Leitstelle.",updated_at:new Date().toISOString()};
    const {data,error}=await db().from("avg_daily_trip_assignments").upsert(payload,{onConflict:"operator_id,service_date,trip_id"}).select().single();
    if(error){say("control-dispatch-feedback","Tagesbezogene Fahrzeugzuweisung konnte nicht gespeichert werden: "+error.message,true);return;}
    state.dailyAssignments=state.dailyAssignments.filter(a=>a.trip_id!==tripId);state.dailyAssignments.push(data);
    trip.vehicle_id=vehicleId;renderDepartures();say("control-dispatch-feedback","Fahrzeug "+fleetNo(vehicle.fleet_number)+" wurde Fahrt "+(trip.trip_number||"")+" nur für den Betriebstag "+operatingDateISO()+" zugewiesen. Der Grundfahrplan bleibt unverändert.");
  }
  async function publishTripCancellation(trip){
    const line=state.lines.find(item=>item.id===trip.line_id);
    const lineName=line?"Linie "+line.line_number:"AVG-Fahrt";
    const departure=timeOnly(trip.scheduled_departure_time);
    const title="Fahrt "+(trip.trip_number||"")+" · "+lineName+" fällt aus";
    const content=lineName+" um "+departure+" Uhr fällt aus. Bitte nutzen Sie eine alternative Verbindung. Die AVG bittet um Verständnis.";
    const stops=(state.tripStopsByTrip.get(trip.id)||[]).filter(row=>row.stop_id);
    if(stops.length){
      const payload=stops.map(row=>({operator_id:operatorId,stop_id:row.stop_id,source_trip_id:trip.id,title,content,severity:"warning",status:"published",valid_from:new Date().toISOString(),valid_until:null,updated_at:new Date().toISOString()}));
      const {error}=await db().from("avg_passenger_notices").upsert(payload,{onConflict:"source_trip_id,stop_id"});
      if(error)throw new Error("Fahrgastinformation konnte nicht veröffentlicht werden: "+error.message);
    }
    if(trip.vehicle_id){
      const vehicle=state.vehicles.find(item=>item.id===trip.vehicle_id);
      window.dispatchEvent(new CustomEvent("avg:dispatch-incident",{detail:{
        incident:{line_id:trip.line_id},
        vehicleIds:[trip.vehicle_id],
        content:"BETRIEBLICHER FAHRTAUSFALL: "+title+". Die Fahrt ist ab sofort aufgehoben. Bitte bestätigen Sie den Empfang und beachten Sie die Disposition."
      }}));
      return vehicle?"Fahrgastinformation an "+stops.length+" Haltestellen veröffentlicht; Fahrer von Fahrzeug "+fleetNo(vehicle.fleet_number)+" wurde per Busfunk informiert.":"Fahrgastinformation an "+stops.length+" Haltestellen veröffentlicht; Busfunkauftrag ausgelöst.";
    }
    return "Fahrgastinformation an "+stops.length+" Haltestellen veröffentlicht. Kein Fahrzeug ist dieser Fahrt zugewiesen; daher konnte kein konkreter Fahrer per Busfunk adressiert werden.";
  }
  async function restoreTripNotices(trip){
    const {error}=await db().from("avg_passenger_notices").update({status:"expired",updated_at:new Date().toISOString()}).eq("source_trip_id",trip.id);
    if(error)throw new Error("Ausfallhinweise konnten nicht zurückgezogen werden: "+error.message);
    if(trip.vehicle_id){
      window.dispatchEvent(new CustomEvent("avg:dispatch-incident",{detail:{
        incident:{line_id:trip.line_id},vehicleIds:[trip.vehicle_id],
        content:"Die zuvor ausgefallene Fahrt "+(trip.trip_number||"")+" auf Linie "+(state.lines.find(l=>l.id===trip.line_id)?.line_number||"—")+" ist wieder freigegeben. Bitte bestätigen Sie den Empfang."
      }}));
    }
  }
  async function changeTripStatus(tripId,status){
    const trip=state.trips.find(t=>t.id===tripId);if(!trip)return;
    if(status==="running"&&!trip.vehicle_id){say("control-dispatch-feedback","Die Fahrt kann erst mit zugewiesenem Fahrzeug gestartet werden.",true);return;}
    const previous=trip.status;
    const {error}=await db().from("avg_trips").update({status}).eq("id",tripId);
    if(error){say("control-dispatch-feedback","Fahrtstatus konnte nicht geändert werden: "+error.message,true);return;}
    trip.status=status;renderDepartures();renderMetrics();renderMap();
    try{
      let message="Fahrt "+(trip.trip_number||"")+" steht jetzt auf „"+(tripStatusLabels[status]||status)+"“.";
      if(status==="cancelled"&&previous!=="cancelled")message+=" "+await publishTripCancellation(trip);
      if(status!=="cancelled"&&previous==="cancelled") {await restoreTripNotices(trip);message+=" Die zugehörigen Haltestellenhinweise wurden zurückgezogen und der Fahrer informiert.";}
      say("control-dispatch-feedback",message);
    }catch(error){
      say("control-dispatch-feedback","Fahrtstatus wurde gespeichert, aber eine Folgemaßnahme ist fehlgeschlagen: "+error.message,true);
    }
  }
  function wireDepartureActions(){
    const table=$("control-departure-table");
    table.addEventListener("click",event=>{
      const button=event.target.closest("button");if(!button)return;
      if(button.dataset.assignTrip)assignVehicle(button.dataset.assignTrip);
      else if(button.dataset.tripStart)changeTripStatus(button.dataset.tripStart,"running");
      else if(button.dataset.tripFinish)changeTripStatus(button.dataset.tripFinish,"completed");
      else if(button.dataset.tripCancel)changeTripStatus(button.dataset.tripCancel,"cancelled");
      else if(button.dataset.tripRestore)changeTripStatus(button.dataset.tripRestore,"planned");
    });
  }
  function renderFleet(){
    const rows=state.vehicles;
    $("control-fleet-count").textContent=rows.length+" FAHRZEUGE";
    if(!rows.length){$("control-fleet-list").innerHTML='<div class="table-empty">Keine Fahrzeuge geladen.</div>';return;}
    $("control-fleet-list").innerHTML=rows.map(v=>'<div class="control-fleet-row"><strong class="control-fleet-number">'+fleetNo(v.fleet_number)+'</strong><div class="control-fleet-copy"><strong>'+(v.mode==="bus"?"Bus":"Straßenbahn")+' · '+safe(v.manufacturer||"AVG-Fahrzeug")+' '+safe(v.model||"")+'</strong><small>'+safe(v.vehicle_type||"")+'</small></div><span class="control-fleet-status '+safe(v.status)+'">'+safe(vehicleStatus[v.status]||v.status)+'</span></div>').join("");
  }
  const incidentAreaCenters=[
    {key:"westerstede",name:"Westerstede",lat:53.25845,lng:7.9281},
    {key:"bad zwischenahn",name:"Bad Zwischenahn",lat:53.185944,lng:8.004773},
    {key:"edewecht",name:"Edewecht",lat:53.127934,lng:7.984824},
    {key:"apen",name:"Apen",lat:53.21839,lng:7.802268},
    {key:"rastede",name:"Rastede",lat:53.244038,lng:8.191791},
    {key:"wiefelstede",name:"Wiefelstede",lat:53.258871,lng:8.112349},
    {key:"oldenburg",name:"Oldenburg",lat:53.14512,lng:8.145343}
  ];
  const distanceMeters=(a,b)=>{
    const rad=n=>n*Math.PI/180,R=6371000;
    const dLat=rad(b[0]-a[0]),dLng=rad(b[1]-a[1]);
    const x=Math.sin(dLat/2)**2+Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(dLng/2)**2;
    return 2*R*Math.atan2(Math.sqrt(x),Math.sqrt(1-x));
  };
  function incidentLocation(incident){
    const lat=Number(incident.location_latitude),lng=Number(incident.location_longitude);
    if(incident.location_precision==="exact"&&Number.isFinite(lat)&&Number.isFinite(lng))
      return {lat,lng,label:incident.location_address||"Exakter Kartenpunkt",precision:"Exakter Standort"};
    if(incident.affected_stop_id){
      const row=state.stops.find(x=>x.stop_id===incident.affected_stop_id),stop=row?.avg_stops;
      if(stop?.latitude!=null&&stop?.longitude!=null)return {lat:Number(stop.latitude),lng:Number(stop.longitude),label:stop.name,precision:"Haltestellenstandort"};
    }
    return null;
  }
  function setIncidentLocation(lat,lng,address=""){
    const f=$("control-incident-form");
    f.elements.location_latitude.value=Number(lat).toFixed(7);
    f.elements.location_longitude.value=Number(lng).toFixed(7);
    f.elements.location_precision.value="exact";
    if(address)f.elements.location_address.value=address;
    if(state.locationMap&&window.L){
      if(state.locationMarker)state.locationMarker.setLatLng([lat,lng]);
      else {
        state.locationMarker=window.L.marker([lat,lng],{draggable:true}).addTo(state.locationMap);
        state.locationMarker.on("dragend",()=>{const p=state.locationMarker.getLatLng();reverseIncidentGeocode(p.lat,p.lng);});
      }
      state.locationMap.setView([lat,lng],17);
    }
    $("incident-location-status").textContent="Exakter Kartenpunkt gesetzt · "+Number(lat).toFixed(6)+", "+Number(lng).toFixed(6);
    $("incident-location-status").classList.remove("feedback-error");
  }
  let reverseGeocodeBusy=false;
  async function reverseIncidentGeocode(lat,lng){
    if(reverseGeocodeBusy)return;
    reverseGeocodeBusy=true;
    setIncidentLocation(lat,lng);
    $("incident-location-status").textContent="Straßenname wird ermittelt …";
    try{
      const response=await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat="+encodeURIComponent(lat)+"&lon="+encodeURIComponent(lng)+"&zoom=18&addressdetails=1&accept-language=de");
      if(!response.ok)throw new Error("HTTP "+response.status);
      const data=await response.json();
      const a=data.address||{};
      const road=a.road||a.pedestrian||a.path||a.footway||a.cycleway||"";
      const number=a.house_number?" "+a.house_number:"";
      const area=a.suburb||a.neighbourhood||a.village||a.town||a.city||a.municipality||"";
      const label=[road+number,area].filter(Boolean).join(", ")||data.display_name||"";
      if(label)$("control-incident-form").elements.location_address.value=label;
      $("incident-location-status").textContent=(label?"Standort: "+label+" · ":"")+"Koordinaten exakt gespeichert.";
    }catch(error){
      $("incident-location-status").textContent="Koordinaten sind exakt gespeichert; Straßenname konnte nicht automatisch ermittelt werden. Bitte Ortsangabe ergänzen.";
    }finally{reverseGeocodeBusy=false;}
  }
  function initIncidentLocationMap(){
    if(state.locationMap||!window.L)return;
    const el=$("incident-location-map");if(!el)return;
    state.locationMap=window.L.map(el,{zoomControl:true,scrollWheelZoom:false}).setView([53.256,7.927],12);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(state.locationMap);
    state.locationMap.on("click",event=>reverseIncidentGeocode(event.latlng.lat,event.latlng.lng));
    setTimeout(()=>state.locationMap.invalidateSize(),150);
  }
  function clearIncidentLocation(){
    const f=$("control-incident-form");
    f.elements.location_latitude.value="";f.elements.location_longitude.value="";
    f.elements.location_precision.value="approximate";f.elements.location_address.value="";
    if(state.locationMarker){state.locationMap?.removeLayer(state.locationMarker);state.locationMarker=null;}
    $("incident-location-status").textContent="Noch kein genauer Standort gesetzt.";
  }
  function incidentImpact(incident){
    const location=incidentLocation(incident);
    const radius=2500;
    const stopMap=new Map();
    if(location){
      state.stops.forEach(row=>{
        const stop=row.avg_stops;
        if(!stop||stop.latitude==null||stop.longitude==null)return;
        const d=distanceMeters([location.lat,location.lng],[Number(stop.latitude),Number(stop.longitude)]);
        if(d<=radius)stopMap.set(row.stop_id,{id:row.stop_id,name:stop.name,distance:d});
      });
    }
    const lineIds=new Set(incident.line_id?[incident.line_id]:[]);
    if(location){
      state.stops.forEach(row=>{
        if(stopMap.has(row.stop_id))lineIds.add(row.line_id);
      });
      state.lines.forEach(line=>{
        const geo=line.route_geometry||{};
        const points=[...(Array.isArray(geo["1"])?geo["1"]:[]),...(Array.isArray(geo["2"])?geo["2"]:[])];
        if(points.some(p=>Array.isArray(p)&&distanceMeters([location.lat,location.lng],[Number(p[0]),Number(p[1])])<=radius))lineIds.add(line.id);
      });
    }
    const impactedLines=state.lines.filter(line=>lineIds.has(line.id));
    const now=minutes(currentClock())??300;
    const hasWindow=!!(incident.valid_from_time&&incident.valid_until_time);
    const from=hasWindow?minutes(incident.valid_from_time):null;
    let until=hasWindow?minutes(incident.valid_until_time):null;
    if(hasWindow&&from!==null&&until!==null&&until<=from)until+=1440;
    const vehicleIds=new Set();
    state.trips.forEach(trip=>{
      if(!lineIds.has(trip.line_id)||!trip.vehicle_id||trip.status==="cancelled"||specialTripCancelled(trip.id))return;
      const calendar=state.calendars.find(x=>x.id===trip.calendar_id);
      if(!calendar||!calendarRuns(calendar)||!serviceNoteRuns(trip))return;
      const dep=minutes(trip.scheduled_departure_time);
      let arr=minutes(trip.scheduled_arrival_time);
      if(dep===null)return;
      if(arr===null)arr=dep+90;
      if(arr<=dep)arr+=1440;
      if(hasWindow){
        const overlaps=[-1440,0,1440].some(shift=>dep+shift<until&&arr+shift>from);
        if(overlaps)vehicleIds.add(trip.vehicle_id);
      }else if(trip.status==="running"||(dep>=now-10&&dep<=now+120)||(arr>=now-10&&arr<=now+120)){
        vehicleIds.add(trip.vehicle_id);
      }
    });
    const vehicles=state.vehicles.filter(v=>vehicleIds.has(v.id)&&!["maintenance","out_of_service","retired"].includes(v.status));
    return {location,stops:[...stopMap.values()].sort((a,b)=>a.distance-b.distance),lines:impactedLines,vehicles,radius};
  }
  function focusIncidentOnMap(id){
    const incident=state.incidents.find(x=>x.id===id);if(!incident)return;
    const impact=incidentImpact(incident);
    if(!impact.location){say("control-incident-feedback","Für diese Meldung ist keine Kartenposition ableitbar. Bitte eine betroffene Haltestelle oder einen bekannten Ortsbereich eintragen.",true);return;}
    document.querySelector('[data-control-target="control-map-section"]')?.click();
    setTimeout(()=>{
      if(!state.map)return;
      state.map.invalidateSize();
      state.map.setView([impact.location.lat,impact.location.lng],13);
      const marker=state.incidentLayer?.getLayers().find(layer=>layer.options?.incidentId===id);
      marker?.openPopup();
    },120);
  }
  function renderIncidents(){
    const list=$("control-incident-list");
    if(!state.incidents.length){list.innerHTML='<div class="table-empty">Aktuell sind keine Störungen gemeldet.</div>';return;}
    list.innerHTML=state.incidents.map(i=>{
      const line=state.lines.find(l=>l.id===i.line_id),vehicle=state.vehicles.find(v=>v.id===i.vehicle_id);
      const stop=state.stops.find(x=>x.stop_id===i.affected_stop_id)?.avg_stops;
      const when=new Date(i.started_at).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
      const impact=incidentImpact(i);
      const hasWindow=!!(i.valid_from_time&&i.valid_until_time);
      const targets=impact.vehicles;
      const validLabel=hasWindow?" · Gültig "+timeOnly(i.valid_from_time)+"–"+timeOnly(i.valid_until_time):" · Zeitlich unbegrenzt";
      const assignments=state.dispatches.filter(d=>d.incident_id===i.id);
      const lineNames=impact.lines.map(x=>x.line_number).join(", ");
      const stopNames=impact.stops.slice(0,8).map(x=>x.name).join(", ");
      return '<article class="control-incident"><div class="control-incident-head"><strong>'+safe(i.title)+'</strong><span class="control-severity '+safe(i.severity)+'">'+safe(severityLabels[i.severity]||i.severity)+'</span></div>'+
        '<div class="control-incident-meta">'+when+' · Quelle: '+safe(incidentSources[i.source_type]||"Leitstelle")+(i.source_name?' ('+safe(i.source_name)+')':"")+(line?' · Linie '+safe(line.line_number):"")+(stop?' · '+safe(stop.name):"")+(i.affected_area?' · '+safe(i.affected_area):"")+(i.location_address?' · '+safe(i.location_address):"")+safe(validLabel)+'</div>'+
        '<div class="control-incident-meta"><b>'+safe(confirmationLabels[i.confirmation_status]||"Bestätigt")+'</b>'+(vehicle?' · Direkt zugeordnet: '+fleetNo(vehicle.fleet_number):"")+'</div>'+
        '<div class="incident-impact-summary"><strong>Betroffenheitsanalyse</strong><span>'+(impact.location?safe(impact.location.label)+" · "+impact.location.precision:"KEIN EXAKTER STANDORT – automatische räumliche Zuordnung nicht möglich")+'</span><span>Linien: '+safe(lineNames||"Noch nicht ermittelt")+'</span><span>Haltestellen im Umkreis: '+impact.stops.length+(stopNames?" · "+safe(stopNames):"")+'</span><span>Fahrzeuge im betroffenen Umlauf: '+targets.length+'</span></div>'+
        (i.description?'<p>'+safe(i.description)+'</p>':"")+
        '<div class="control-incident-actions"><span class="control-status '+(i.status==="resolved"?"resolved":"")+'">'+safe(incidentStatus[i.status]||i.status)+'</span><button class="control-action" data-incident-map="'+i.id+'">Auf Karte zeigen</button><button class="control-action" data-incident-edit="'+i.id+'">Bearbeiten</button>'+(i.status==="open"?'<button class="control-action" data-incident-progress="'+i.id+'">Übernehmen</button>':"")+(i.status!=="resolved"?'<button class="control-action" data-incident-resolve="'+i.id+'">Erledigen</button>':'<button class="control-action" data-incident-reopen="'+i.id+'">Wieder öffnen</button>')+(i.confirmation_status==="received"?'<button class="control-action" data-incident-check="'+i.id+'">Prüfung starten</button>':"")+(i.confirmation_status==="checking"?'<button class="control-action" data-incident-confirm="'+i.id+'">Als bestätigt markieren</button>':"")+'</div>'+
        (i.status!=="resolved"?'<details class="incident-dispatch" open><summary>Betroffene Fahrzeuge informieren ('+assignments.length+' bereits zugeordnet)</summary><div class="incident-dispatch-list">'+targets.map(v=>'<label><input type="checkbox" data-incident-vehicle="'+i.id+'" value="'+v.id+'" '+(assignments.some(d=>d.vehicle_id===v.id)||impact.vehicles.some(x=>x.id===v.id)||!impact.vehicles.length?' checked':'')+'> '+(v.mode==="tram"?"Tram ":"Bus ")+fleetNo(v.fleet_number)+'</label>').join("")+'</div><button class="control-action incident-dispatch-send" data-dispatch-incident="'+i.id+'">Ausgewählte Fahrer per Busfunk informieren</button></details>':"")+
        '</article>';
    }).join("");
    list.querySelectorAll("[data-incident-map]").forEach(b=>b.addEventListener("click",()=>focusIncidentOnMap(b.dataset.incidentMap)));
    list.querySelectorAll("[data-incident-edit]").forEach(b=>b.addEventListener("click",()=>editIncident(b.dataset.incidentEdit)));
    list.querySelectorAll("[data-incident-progress]").forEach(b=>b.addEventListener("click",()=>setIncidentStatus(b.dataset.incidentProgress,"in_progress")));
    list.querySelectorAll("[data-incident-resolve]").forEach(b=>b.addEventListener("click",()=>setIncidentStatus(b.dataset.incidentResolve,"resolved")));
    list.querySelectorAll("[data-incident-reopen]").forEach(b=>b.addEventListener("click",()=>setIncidentStatus(b.dataset.incidentReopen,"open")));
    list.querySelectorAll("[data-incident-check]").forEach(b=>b.addEventListener("click",()=>setConfirmation(b.dataset.incidentCheck,"checking")));
    list.querySelectorAll("[data-incident-confirm]").forEach(b=>b.addEventListener("click",()=>setConfirmation(b.dataset.incidentConfirm,"confirmed")));
    list.querySelectorAll("[data-dispatch-incident]").forEach(b=>b.addEventListener("click",()=>dispatchIncident(b.dataset.dispatchIncident)));
  }
  function editIncident(id){
    const i=state.incidents.find(x=>x.id===id);if(!i)return;
    const f=$("control-incident-form");f.elements.id.value=i.id;f.elements.title.value=i.title||"";
    f.elements.source_type.value=i.source_type||"leitstelle";f.elements.source_name.value=i.source_name||"";
    f.elements.confirmation_status.value=i.confirmation_status||"confirmed";f.elements.severity.value=i.severity||"info";
    f.elements.valid_from_time.value=i.valid_from_time?timeOnly(i.valid_from_time):"";f.elements.valid_until_time.value=i.valid_until_time?timeOnly(i.valid_until_time):"";
    f.elements.line_id.value=i.line_id||"";f.elements.affected_stop_id.value=i.affected_stop_id||"";
    f.elements.affected_area.value=i.affected_area||"";f.elements.description.value=i.description||"";
    f.elements.location_address.value=i.location_address||"";
    f.elements.location_latitude.value=i.location_latitude??"";
    f.elements.location_longitude.value=i.location_longitude??"";
    f.elements.location_precision.value=i.location_precision||"approximate";
    if(i.location_precision==="exact"&&Number.isFinite(Number(i.location_latitude))&&Number.isFinite(Number(i.location_longitude))){
      initIncidentLocationMap();setTimeout(()=>setIncidentLocation(Number(i.location_latitude),Number(i.location_longitude),i.location_address||""),180);
    }else clearIncidentLocation();
    f.elements.vehicle_id.value=i.vehicle_id||"";
    f.querySelector('button[type="submit"]').textContent="Änderungen speichern";
    $("control-incident-feedback").textContent="Meldung wird bearbeitet.";
    f.scrollIntoView({behavior:"smooth",block:"center"});
  }
  async function createIncident(event){
    event.preventDefault();const form=event.currentTarget,fd=new FormData(form),id=String(fd.get("id")||"");
    const title=String(fd.get("title")||"").trim();if(!title){say("control-incident-feedback","Bitte eine Meldung eingeben.",true);return;}const description=String(fd.get("description")||"").trim();if(description.length<30){say("control-incident-feedback","Bitte den Vorfall mit mindestens 30 Zeichen genau beschreiben.",true);return;}
    const lat=String(fd.get("location_latitude")||"").trim(),lng=String(fd.get("location_longitude")||"").trim();
    if((lat&&!lng)||(!lat&&lng)){say("control-incident-feedback","Der genaue Standort ist unvollständig. Bitte den Kartenpunkt neu setzen.",true);return;}
    const exact=!!lat&&!!lng&&fd.get("location_precision")==="exact";
    const validFrom=String(fd.get("valid_from_time")||"").trim(),validUntil=String(fd.get("valid_until_time")||"").trim();
    if((validFrom&&!validUntil)||(!validFrom&&validUntil)){say("control-incident-feedback","Bitte Start- und Endzeit gemeinsam eintragen oder beide Felder leer lassen.",true);return;}
    const payload={operator_id:operatorId,valid_from_time:validFrom||null,valid_until_time:validUntil||null,title,description,line_id:String(fd.get("line_id")||"")||null,vehicle_id:String(fd.get("vehicle_id")||"")||null,severity:String(fd.get("severity")||"info"),source_type:String(fd.get("source_type")||"leitstelle"),source_name:String(fd.get("source_name")||"").trim()||null,confirmation_status:String(fd.get("confirmation_status")||"confirmed"),affected_area:String(fd.get("affected_area")||"").trim()||null,affected_stop_id:String(fd.get("affected_stop_id")||"")||null,location_latitude:exact?Number(lat):null,location_longitude:exact?Number(lng):null,location_address:String(fd.get("location_address")||"").trim()||null,location_precision:exact?"exact":"approximate"};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="Speichert …";
    const result=id?await db().from("avg_incidents").update(payload).eq("id",id).select().single():await db().from("avg_incidents").insert({...payload,status:"open"}).select().single();
    button.disabled=false;button.textContent="Meldung aufnehmen";
    if(result.error){say("control-incident-feedback","Meldung konnte nicht gespeichert werden: "+result.error.message,true);return;}
    const index=state.incidents.findIndex(x=>x.id===result.data.id);if(index>=0)state.incidents[index]=result.data;else state.incidents.unshift(result.data);
    form.reset();form.elements.id.value="";form.querySelector('button[type="submit"]').textContent="Meldung aufnehmen";clearIncidentLocation();renderIncidents();renderMetrics();say("control-incident-feedback",id?"Meldung wurde aktualisiert.":"Meldung wurde aufgenommen und ist in der Betriebsübersicht sichtbar.");
  }
  async function setConfirmation(id,confirmation_status){
    const {error}=await db().from("avg_incidents").update({confirmation_status}).eq("id",id);
    if(error){say("control-incident-feedback","Meldungsstatus konnte nicht geändert werden: "+error.message,true);return;}
    const item=state.incidents.find(x=>x.id===id);if(item)item.confirmation_status=confirmation_status;renderIncidents();
  }
  async function dispatchIncident(id){
    const incident=state.incidents.find(x=>x.id===id);if(!incident)return;
    const vehicleIds=Array.from(document.querySelectorAll('[data-incident-vehicle="'+id+'"]:checked')).map(x=>x.value);
    if(!vehicleIds.length){say("control-incident-feedback","Bitte mindestens ein betroffenes Fahrzeug auswählen.",true);return;}
    const impact=incidentImpact(incident);
    const dispatchText="Betriebsmeldung: "+incident.title+". "+(incident.description||"")+" "+(incident.affected_area?"Ort: "+incident.affected_area+". ":"")+(impact.lines.length?"Betroffene Linien: "+impact.lines.map(x=>x.line_number).join(", ")+". ":"")+(impact.stops.length?"Möglicherweise betroffene Haltestellen: "+impact.stops.slice(0,8).map(x=>x.name).join(", ")+". ":"")+(incident.confirmation_status==="confirmed"?"Die Meldung ist bestätigt. ":"Die Meldung ist noch nicht abschließend bestätigt. Bitte vorsichtig fahren und Rückmeldung geben.");
    for(const vehicleId of vehicleIds){
      const {error}=await db().from("avg_incident_dispatches").upsert({incident_id:id,vehicle_id:vehicleId,operator_id:operatorId,dispatch_text:dispatchText,status:"sent"},{onConflict:"incident_id,vehicle_id"});
      if(error){say("control-incident-feedback","Disposition konnte nicht gespeichert werden: "+error.message,true);return;}
    }
    state.dispatches=state.dispatches.filter(d=>!(d.incident_id===id&&vehicleIds.includes(d.vehicle_id)));
    vehicleIds.forEach(vehicleId=>state.dispatches.unshift({incident_id:id,vehicle_id:vehicleId,dispatch_text:dispatchText,status:"sent"}));
    window.dispatchEvent(new CustomEvent("avg:dispatch-incident",{detail:{incident,vehicleIds,content:dispatchText}}));
    renderIncidents();say("control-incident-feedback",vehicleIds.length+" Fahrzeug(e) wurden disponiert und per Busfunk informiert.");
  }
  const policeScenarios=[
    {title:"Verkehrsunfall – Polizeimeldung",area:"Westerstede – Ammerlandallee",severity:"critical",description:"Simulierte Eingangsmeldung der Polizei: Verkehrsunfall mit zeitweiser Behinderung. Lage und Dauer sind noch nicht bestätigt. Betroffene AVG-Fahrten bitte prüfen."},
    {title:"Fahrbahn teilweise gesperrt – Polizeimeldung",area:"Bad Zwischenahn – Ortsdurchfahrt",severity:"warning",description:"Simulierte Polizeimeldung: Eine Fahrspur ist nach einem Verkehrsvorfall vorübergehend gesperrt. Umfang und Dauer der Maßnahme sind noch unklar."},
    {title:"Gefahrenstelle auf der Fahrbahn – Polizeimeldung",area:"Edewecht – Hauptstraße",severity:"warning",description:"Simulierte Polizeimeldung: Gegenstände auf der Fahrbahn stellen eine mögliche Gefahrenstelle dar. Verkehrsteilnehmer werden um erhöhte Aufmerksamkeit gebeten."},
    {title:"Vollsperrung nach Verkehrsunfall – Polizeimeldung",area:"Apen – Hauptstraße",severity:"critical",description:"Simulierte Polizeimeldung: Der betroffene Straßenabschnitt ist vorübergehend voll gesperrt. Dauer und Umleitung sind noch nicht bestätigt."},
    {title:"Verkehrsbehinderung durch Einsatzmaßnahme – Polizeimeldung",area:"Rastede – Oldenburger Straße",severity:"warning",description:"Simulierte Polizeimeldung: Aufgrund einer polizeilichen Einsatzmaßnahme kommt es zu Verkehrsbehinderungen. Bitte Auswirkungen auf den Linienverkehr prüfen."}
  ];
  function simulationMinute(){
    const value=currentClock().slice(0,5).split(":").map(Number);
    return value[0]*60+value[1];
  }
  async function maybeCreatePoliceReport(){
    if(state.policeSending||$("simulation-state")?.textContent!=="Läuft")return;
    const now=simulationMinute();
    if(state.policeNextMinute===null){state.policeNextMinute=now+8+Math.floor(Math.random()*7);return;}
    if(now<state.policeNextMinute)return;
    state.policeSending=true;
    try{
      const scenario=policeScenarios[Math.floor(Math.random()*policeScenarios.length)];
      const line=null;
      // Simulationsmeldungen erhalten einen realen Netzpunkt: zufällig eine georeferenzierte AVG-Haltestelle.
      // So können Linien- und Fahrtenauswirkungen räumlich wie bei einer manuell gesetzten Meldung geprüft werden.
      const candidateStops=[...new Map(state.stops.filter(row=>row.avg_stops&&row.avg_stops.latitude!=null&&row.avg_stops.longitude!=null).map(row=>[row.stop_id,row])).values()];
      if(!candidateStops.length)throw new Error("Keine georeferenzierte Haltestelle für den Simulationsstandort geladen.");
      const selectedStop=candidateStops[Math.floor(Math.random()*candidateStops.length)];
      const stop=selectedStop.avg_stops;
      const latitude=Number(stop.latitude),longitude=Number(stop.longitude);
      let simulatedAddress="Simulationspunkt an Haltestelle "+stop.name;
      // Straßenadresse ergänzen, wenn der kostenlose OSM-Geocoder erreichbar ist.
      try{
        const response=await fetch("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat="+encodeURIComponent(latitude)+"&lon="+encodeURIComponent(longitude)+"&zoom=18&addressdetails=1&accept-language=de");
        if(response.ok){
          const geo=await response.json(),a=geo.address||{};
          const road=a.road||a.pedestrian||a.path||"";
          const number=a.house_number?" "+a.house_number:"";
          const area=a.suburb||a.neighbourhood||a.village||a.town||a.city||"";
          const address=[road+number,area].filter(Boolean).join(", ");
          if(address)simulatedAddress=address+" (Simulationspunkt nahe "+stop.name+")";
        }
      }catch(_){}
      const sourceKey="police-sim:"+operatorId+":"+Date.now();
      const payload={operator_id:operatorId,title:scenario.title,description:scenario.description,severity:scenario.severity,status:"open",line_id:line?.id||null,source_type:"polizei",source_name:"Polizeileitstelle (Simulation)",confirmation_status:"received",affected_area:scenario.area,location_latitude:latitude,location_longitude:longitude,location_address:simulatedAddress,location_precision:"exact",affected_stop_id:selectedStop.stop_id,source_key:sourceKey};
      const {data,error}=await db().from("avg_incidents").insert(payload).select().single();
      if(error)throw error;
      await db().from("avg_radio_messages").insert({operator_id:operatorId,direction:"system_to_control",sender_type:"system",sender_label:"Polizeileitstelle (Simulation)",line_id:line?.id||null,message_type:"traffic",content:"Neue simulierte Polizeimeldung: "+scenario.title+". "+scenario.area+". "+scenario.description,source_key:sourceKey});
      if(data){state.incidents.unshift(data);state.incidents=state.incidents.slice(0,100);renderIncidents();renderMetrics();}
      window.dispatchEvent(new CustomEvent("avg:incident-created"));
      say("control-incident-feedback","Neue automatische Polizeimeldung ist eingegangen.");
      state.policeNextMinute=now+12+Math.floor(Math.random()*14);
    }catch(error){console.warn("Polizeisimulation:",error.message);state.policeNextMinute=now+5;}
    finally{state.policeSending=false;}
  }
  async function simulatePoliceReport(){
    const form=$("control-incident-form");
    form.elements.title.value="Verkehrsunfall – Polizeimeldung (Simulation)";
    form.elements.source_type.value="polizei";
    form.elements.source_name.value="Polizeileitstelle – simulierte Meldung";
    form.elements.confirmation_status.value="received";
    form.elements.severity.value="critical";
    form.elements.affected_area.value="Westerstede – Ammerlandallee (Beispielereignis)";
    form.elements.location_address.value="Westerstede, Ammerlandallee (Beispielpunkt)";
    reverseIncidentGeocode(53.25645,7.92765);
    form.elements.description.value="Simulierte Eingangsmeldung der Polizei: Verkehrsunfall mit zeitweiser Behinderung. Lage und Dauer sind noch nicht bestätigt. Bitte betroffene AVG-Fahrten prüfen.";
    form.requestSubmit();
  }
  async function setIncidentStatus(id,status){
    const {error}=await db().from("avg_incidents").update({status,resolved_at:status==="resolved"?new Date().toISOString():null}).eq("id",id);
    if(error){say("control-incident-feedback","Status konnte nicht geändert werden: "+error.message,true);return;}
    const incident=state.incidents.find(i=>i.id===id);if(incident){incident.status=status;incident.resolved_at=status==="resolved"?new Date().toISOString():null;}
    renderIncidents();renderMetrics();renderMap();
  }
  function initMap(){
    if(state.map)return;
    if(!window.L){
      $("control-map").innerHTML='<div class="map-loading">Kartenbibliothek wird geladen …</div>';
      if(!document.querySelector('[data-leaflet-fallback]')){
        const script=document.createElement("script");script.src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js";script.dataset.leafletFallback="true";
        script.onload=()=>{initMap();renderMap();setTimeout(()=>state.map?.invalidateSize(),150);};
        script.onerror=()=>{$("control-map").innerHTML='<div class="map-loading">Karte nicht verfügbar. Bitte Internetverbindung prüfen und erneut laden.</div>';};
        document.head.appendChild(script);
      }
      return;
    }
    $("control-map").innerHTML="";
    state.map=window.L.map("control-map",{zoomControl:true}).setView([53.256,7.927],11);
    initIncidentLocationMap();
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(state.map);
    state.layers=window.L.layerGroup().addTo(state.map);
    state.incidentLayer=window.L.layerGroup().addTo(state.map);
    state.constructionLayer=window.L.layerGroup().addTo(state.map);
    state.vehicleLayer=window.L.layerGroup().addTo(state.map);
    setTimeout(()=>state.map?.invalidateSize(),150);
  }
  function renderMap(){
    if(!state.map||!state.layers)return;
    state.layers.clearLayers();state.vehicleLayer?.clearLayers();state.incidentLayer?.clearLayers();state.constructionLayer?.clearLayers();state.vehicleMarkers.clear();let bounds=[];
    state.lines.filter(l=>l.status!=="archived").forEach(line=>{
      const geometry=line.route_geometry||{},color=/^#[0-9a-f]{6}$/i.test(line.color||"")?line.color:"#416b98";
      [1,2].forEach(dir=>{
        let points=geometry[String(dir)];
        if((!Array.isArray(points)||points.length<2)&&dir===2&&Array.isArray(geometry["1"]))points=[...geometry["1"]].reverse();
        if(Array.isArray(points)&&points.length>1){L.polyline(points,{color,weight:4,opacity:.8}).bindTooltip("Linie "+line.line_number+" · Richtung "+dir).addTo(state.layers);bounds.push(...points);}
      });
    });
    state.constructionSites.forEach(site=>{
      if(site.location_latitude==null||site.location_longitude==null)return;
      const point=[Number(site.location_latitude),Number(site.location_longitude)];
      const color=site.severity==="critical"?"#c43b3b":site.severity==="info"?"#527da7":"#d18a19";
      const marker=L.marker(point,{icon:L.divIcon({className:"avg-construction-marker",html:'<span>⚒</span>',iconSize:[30,30],iconAnchor:[15,15]})});
      const period=[site.starts_at?new Date(site.starts_at).toLocaleDateString("de-DE"):"Beginn offen",site.ends_at?new Date(site.ends_at).toLocaleDateString("de-DE"):"Ende offen"].join(" – ");
      marker.bindPopup('<strong>Baustelle: '+safe(site.title)+'</strong><br>'+safe(site.affected_area||site.location_address||"Standort")+'<br>'+safe(site.status)+" · "+safe(period));
      marker.addTo(state.constructionLayer);
      L.circle(point,{radius:350,color,weight:1,opacity:.75,fillColor:color,fillOpacity:.10}).addTo(state.constructionLayer);
      bounds.push(point);
    });
    const drawnDetours=new Set();
    state.dispositions.filter(d=>d.action_type==="detour"&&Array.isArray(d.route_geometry)&&d.route_geometry.length>1).forEach(d=>{
      const routeKey=d.incident_id+":"+JSON.stringify(d.route_geometry);if(drawnDetours.has(routeKey))return;drawnDetours.add(routeKey);
      const points=d.route_geometry.map(p=>[Number(p[1]),Number(p[0])]).filter(p=>Number.isFinite(p[0])&&Number.isFinite(p[1]));
      if(points.length<2)return;
      const trip=state.trips.find(t=>t.id===d.trip_id),line=state.lines.find(l=>l.id===trip?.line_id);
      const popup='<strong>Aktive Umleitung · Linie '+safe(line?.line_number||"—")+'</strong><br>'+safe(d.detour_text||"Umleitungsfahrt")+'<br>Verspätung: '+Number(d.delay_minutes||0)+' Min.';
      window.L.polyline(points,{color:"#d97706",weight:7,opacity:.9,dashArray:"10 7"}).bindPopup(popup).bindTooltip("Umleitung · "+safe(line?.line_number||"AVG")).addTo(state.constructionLayer);
      bounds.push(...points);
    });
    state.stops.forEach(row=>{
      const stop=row.avg_stops;if(!stop||stop.latitude==null||stop.longitude==null)return;
      const point=[Number(stop.latitude),Number(stop.longitude)];
      L.circleMarker(point,{radius:5,color:"#fff",weight:2,fillColor:"#416b98",fillOpacity:1}).bindTooltip(safe(stop.name)).addTo(state.layers);bounds.push(point);
    });
    if(bounds.length>1)state.map.fitBounds(bounds,{padding:[22,22]});
    else if(bounds.length===1)state.map.setView(bounds[0],13);
    state.incidents.filter(i=>i.status!=="resolved").forEach(incident=>{
      const impact=incidentImpact(incident);if(!impact.location||!state.incidentLayer)return;
      const point=[impact.location.lat,impact.location.lng];
      const color=incident.severity==="critical"?"#c0392b":incident.severity==="warning"?"#d18b22":"#3976a8";
      L.circle(point,{radius:impact.radius,color,weight:2,opacity:.9,fillColor:color,fillOpacity:.13,dashArray:"7 6"}).addTo(state.incidentLayer);
      impact.lines.forEach(line=>{const geometry=line.route_geometry||{};["1","2"].forEach(dir=>{const points=geometry[dir];if(Array.isArray(points)&&points.length>1)L.polyline(points,{color,weight:7,opacity:.55,dashArray:"5 7"}).addTo(state.incidentLayer);});});
      const icon=L.divIcon({className:"avg-incident-marker-wrap",html:'<div class="avg-incident-marker '+safe(incident.severity)+'">!</div>',iconSize:[30,30],iconAnchor:[15,15]});
      const lineText=impact.lines.map(x=>safe(x.line_number)).join(", ")||"noch nicht ermittelt";
      const popup='<div class="avg-incident-popup"><strong>'+safe(incident.title)+'</strong><span>'+safe(impact.location.label)+'</span><span>Betroffene Linien: '+lineText+'</span><span>Haltestellen im Umkreis: '+impact.stops.length+'</span><button type="button" onclick="window.dispatchEvent(new CustomEvent(\'avg:open-incident\',{detail:{id:\''+incident.id+'\'}}))">Störung öffnen</button></div>';
      const marker=L.marker(point,{icon,zIndexOffset:2000}).addTo(state.incidentLayer).bindPopup(popup);
      marker.options.incidentId=incident.id;
    });
    $("control-map-state").textContent=state.incidents.filter(i=>i.status!=="resolved").length+" aktive Störungen · Warnbereiche und Live-Fahrzeuge";
    renderVehiclePositions();
  }
  function stopMinute(row,field){
    const value=row?.[field];if(!value)return null;
    const parsed=minutes(value);return parsed;
  }
  function positionOnTrip(trip,rows,current){
    if(!rows||rows.length<2)return null;
    const first=stopMinute(rows[0],"scheduled_arrival_time")??stopMinute(rows[0],"scheduled_departure_time");
    const last=stopMinute(rows[rows.length-1],"scheduled_arrival_time")??stopMinute(rows[rows.length-1],"scheduled_departure_time");
    if(first===null||last===null||current<first||current>last)return null;
    for(const row of rows){
      const stop=row.avg_stops;
      if(!stop||stop.latitude==null||stop.longitude==null)continue;
      const arrival=stopMinute(row,"scheduled_arrival_time");
      const departure=stopMinute(row,"scheduled_departure_time");
      if(arrival!==null&&departure!==null&&current>=arrival&&current<=departure){
        return {lat:Number(stop.latitude),lng:Number(stop.longitude),heading:0,from:stop.name||"Haltestelle",to:stop.name||"Haltestelle"};
      }
    }
    for(let i=0;i<rows.length-1;i++){
      const a=rows[i],b=rows[i+1],pa=a.avg_stops,pb=b.avg_stops;
      if(!pa||!pb||pa.latitude==null||pa.longitude==null||pb.latitude==null||pb.longitude==null)continue;
      const depart=stopMinute(a,"scheduled_departure_time")??stopMinute(a,"scheduled_arrival_time");
      const arrive=stopMinute(b,"scheduled_arrival_time")??stopMinute(b,"scheduled_departure_time");
      if(depart===null||arrive===null)continue;
      const start=Math.min(depart,arrive),end=Math.max(depart,arrive);
      if(current<start||current>end)continue;
      const ratio=end===start?1:Math.max(0,Math.min(1,(current-start)/(end-start)));
      const lat=Number(pa.latitude)+(Number(pb.latitude)-Number(pa.latitude))*ratio;
      const lng=Number(pa.longitude)+(Number(pb.longitude)-Number(pa.longitude))*ratio;
      const heading=Math.atan2(Number(pb.longitude)-Number(pa.longitude),Number(pb.latitude)-Number(pa.latitude))*180/Math.PI;
      return {lat,lng,heading,from:pa.name||"Haltestelle",to:pb.name||"Haltestelle"};
    }
    const lastStop=rows[rows.length-1].avg_stops;
    if(lastStop&&lastStop.latitude!=null&&lastStop.longitude!=null&&current===last){
      return {lat:Number(lastStop.latitude),lng:Number(lastStop.longitude),heading:0,from:lastStop.name||"Endhaltestelle",to:lastStop.name||"Endhaltestelle"};
    }
    return null;
  }
  function renderVehiclePositions(){
    if(!state.map||!state.vehicleLayer)return;
    const current=minutes(currentClock());if(current===null)return;
    const stopsByTrip=state.tripStopsByTrip;
    const activeMarkers=new Set();
    let activeCount=0;
    state.trips.forEach(trip=>{
      if(!trip.vehicle_id||trip.status==="cancelled"||specialTripCancelled(trip.id))return;
      const calendar=state.calendars.find(c=>c.id===trip.calendar_id);
      if(!calendar||!calendarRuns(calendar)||!serviceNoteRuns(trip))return;
      const disposition=(window.avgTripDispositions||[]).find(d=>d.trip_id===trip.id);
      if(disposition&&["cancel","mass_cancel"].includes(disposition.action_type))return;
      let routeStops=stopsByTrip.get(trip.id)||[];
      if(disposition?.action_type==="skip_stop"&&disposition.affected_stop_id)routeStops=routeStops.filter(s=>s.stop_id!==disposition.affected_stop_id);
      if(disposition?.action_type==="detour"&&disposition.affected_stop_id&&disposition.replacement_stop_id){
        const index=routeStops.findIndex(s=>s.stop_id===disposition.affected_stop_id);
        const replacement=state.stops.find(s=>s.stop_id===disposition.replacement_stop_id);
        if(index>=0&&replacement)routeStops=routeStops.map((s,n)=>n===index?{...s,stop_id:replacement.stop_id,avg_stops:replacement.avg_stops}:s);
      }
      if(disposition?.action_type==="short_turn"&&disposition.end_stop_id){const endIndex=routeStops.findIndex(s=>s.stop_id===disposition.end_stop_id);if(endIndex>=0)routeStops=routeStops.slice(0,endIndex+1);}
      const delay=disposition?.action_type==="delay"?Number(disposition.delay_minutes||0):0;
      const position=positionOnTrip(trip,routeStops,current-delay);
      if(!position)return;
      const vehicle=state.vehicles.find(v=>v.id===trip.vehicle_id);
      const line=state.lines.find(l=>l.id===trip.line_id);
      if(!vehicle||!line)return;
      activeCount++;activeMarkers.add(vehicle.id);
      const isTram=vehicle.mode==="tram",label=fleetNo(vehicle.fleet_number);
      const icon=L.divIcon({
        className:"avg-vehicle-marker-wrap",
        html:'<div class="avg-vehicle-marker '+(isTram?"tram":"bus")+'" style="--vehicle-color:'+safe(line.color||"#416b98")+'"><span>'+(isTram?"T":"B")+'</span><b>'+safe(label)+'</b></div>',
        iconSize:[48,25],iconAnchor:[24,12]
      });
      const tooltip=(isTram?"Straßenbahn ":"Bus ")+label+" · Linie "+line.line_number+" · "+position.from+" → "+position.to;
      let marker=state.vehicleMarkers.get(vehicle.id);
      if(!marker){
        marker=L.marker([position.lat,position.lng],{icon,zIndexOffset:1000}).addTo(state.vehicleLayer);
        marker.bindTooltip(tooltip,{direction:"top",offset:[0,-10]});
        state.vehicleMarkers.set(vehicle.id,marker);
      }else{
        marker.setLatLng([position.lat,position.lng]);marker.setIcon(icon);marker.setTooltipContent(tooltip);
      }
    });
    for(const [vehicleId,marker] of state.vehicleMarkers){
      if(!activeMarkers.has(vehicleId)){state.vehicleLayer.removeLayer(marker);state.vehicleMarkers.delete(vehicleId);}
    }
    $("control-map-state").textContent=activeCount+" Fahrzeuge unterwegs · "+state.incidents.filter(i=>i.status!=="resolved").length+" aktive Störungen";
  }
  function wire(){
    $("control-refresh").addEventListener("click",loadAll);
    window.addEventListener("avg:incident-created",loadAll);
    window.addEventListener("avg:operations-updated",renderDepartures);
    window.addEventListener("avg:trip-dispositions-updated",renderDepartures);
    window.addEventListener("avg:service-day-changed",()=>loadAll());
    window.addEventListener("avg:open-incident",event=>{const target=event.detail?.id;if(target){document.querySelector('[data-control-target="control-incident-section"]')?.click();setTimeout(()=>editIncident(target),100);}});
    $("control-incident-form").addEventListener("submit",createIncident);
    $("incident-location-clear").addEventListener("click",clearIncidentLocation);
    $("control-simulate-police").addEventListener("click",simulatePoliceReport);
    if(!state.incidentChannel&&db()){
      state.incidentChannel=db().channel("avg-incident-inbox").on("postgres_changes",{event:"*",schema:"public",table:"avg_incidents",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadAll();}).on("postgres_changes",{event:"*",schema:"public",table:"avg_construction_sites",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadAll();}).subscribe();
    }
    if(!state.specialChannel&&db()){
      state.specialChannel=db().channel("avg-special-timetable-live")
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_special_timetable",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadAll();})
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_special_timetable_settings",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadAll();})
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_daily_trip_assignments",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadAll();}).subscribe();
    }
    wireDepartureActions();
    state.initialized=true;
    window.addEventListener("avg:control-section-shown",event=>{
      if(event.detail?.id==="control-incident-section")setTimeout(()=>state.locationMap?.invalidateSize(),100);
    });
    window.addEventListener("avg:network-routes-updated",async()=>{
      if(!db()||!$("view-control")?.classList.contains("active"))return;
      const {data,error}=await db().from("avg_lines").select("id,line_number,mode,name,color,status,route_geometry,direction_1_name,direction_2_name").neq("status","archived").order("line_number");
      if(!error){state.lines=data||[];renderMap();}
    });
    window.addEventListener("avg:view-opened",event=>{
      if(event.detail?.name!=="control")return;
      initMap();setTimeout(()=>state.map?.invalidateSize(),100);loadAll();
    });
    updateClock();window.setInterval(()=>{updateClock();renderDepartures();renderVehiclePositions();maybeCreatePoliceReport();},1000);
  }
  wire();
  // Die Live-Kartenansicht kann von app.js bereits vor diesem Modul aktiviert worden sein.
  // Deshalb den aktiven Zustand nach Registrierung der Listener zusätzlich prüfen.
  if(document.getElementById("view-control")?.classList.contains("active") || new URLSearchParams(window.location.search).get("livemap")==="1"){
    initMap();
    setTimeout(()=>state.map?.invalidateSize(),180);
    loadAll();
  }
})();
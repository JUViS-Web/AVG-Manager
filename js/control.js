(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { initialized:false, loading:false, map:null, layers:null, lines:[], stops:[], trips:[], calendars:[], vehicles:[], incidents:[] };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const vehicleStatus = {available:"Einsatzbereit",in_service:"Im Einsatz",maintenance:"In Wartung",out_of_service:"Außer Betrieb",retired:"Ausgemustert"};
  const severityLabels = {info:"INFORMATION",warning:"STÖRUNG",critical:"BETRIEBSBEHINDERND"};
  const incidentStatus = {open:"Offen",in_progress:"In Bearbeitung",resolved:"Erledigt"};
  const timeOnly = value => value ? String(value).slice(0,5) : "—";
  const say = (id,message,error=false) => {const el=$(id);if(el){el.textContent=message;el.className=error?"feedback-error":"";}};
  const fleetNo = n => Number(n)>=201?String(n):String(n??"").padStart(3,"0");
  function currentClock(){return $("simulation-clock")?.textContent||"05:00:00";}
  function dayType(){
    const raw=$("operating-date")?.textContent||"22.12.2026";
    const p=raw.split(".");const date=p.length===3?new Date(Number(p[2]),Number(p[1])-1,Number(p[0])):new Date();
    const d=date.getDay();return d===0?"sunday_holiday":d===6?"saturday":"weekday";
  }
  function updateClock(){
    $("control-clock").textContent=currentClock();
    $("control-operating-date").textContent=$("operating-date")?.textContent||"22.12.2026";
    $("control-operation-state").textContent=$("simulation-state")?.textContent==="Läuft"?"BETRIEB LÄUFT":"ANGEHALTEN";
  }
  async function loadAll(){
    if(state.loading||!db())return;
    state.loading=true;$("control-db-status").textContent="Lade Betriebsdaten …";
    try{
      const [lines,stops,vehicles,trips,calendars,incidents]=await Promise.all([
        db().from("avg_lines").select("id,line_number,mode,name,color,status,route_geometry,direction_1_name,direction_2_name").neq("status","archived").order("line_number"),
        db().from("avg_line_stops").select("id,line_id,stop_id,direction,stop_sequence,avg_stops(name,public_code,latitude,longitude)").order("stop_sequence"),
        db().from("avg_vehicles").select("id,operator_id,fleet_number,mode,vehicle_type,status,manufacturer,model").eq("operator_id",operatorId).order("fleet_number"),
        db().from("avg_trips").select("id,line_id,calendar_id,vehicle_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,status,service_note_code,service_note_rule,service_note_text").eq("operator_id",operatorId).order("scheduled_departure_time"),
        db().from("avg_service_calendars").select("id,name,service_type,weekdays,includes_public_holidays").eq("operator_id",operatorId),
        db().from("avg_incidents").select("id,title,description,severity,status,started_at,resolved_at,line_id,vehicle_id").eq("operator_id",operatorId).order("started_at",{ascending:false}).limit(80)
      ]);
      for(const x of [lines,stops,vehicles,trips,calendars,incidents])if(x.error)throw x.error;
      state.lines=lines.data||[];state.stops=stops.data||[];state.vehicles=vehicles.data||[];state.trips=trips.data||[];state.calendars=calendars.data||[];state.incidents=incidents.data||[];
      renderSelectors();renderMetrics();renderFleet();renderIncidents();renderDepartures();renderMap();
      $("control-db-status").textContent="Datenbank verbunden";
      $("control-last-refresh").textContent=new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",second:"2-digit"});
    }catch(error){
      console.error("Leitstelle:",error);$("control-db-status").textContent="Datenfehler";
      $("control-departure-table").innerHTML='<tr><td colspan="7" class="table-empty">Betriebsdaten konnten nicht geladen werden: '+safe(error.message)+'</td></tr>';
    }finally{state.loading=false;}
  }
  function renderSelectors(){
    $("control-incident-line").innerHTML='<option value="">Keine Zuordnung</option>'+state.lines.map(l=>'<option value="'+l.id+'">Linie '+safe(l.line_number)+' · '+safe(l.name||"")+'</option>').join("");
    $("control-incident-vehicle").innerHTML='<option value="">Kein Fahrzeug</option>'+state.vehicles.map(v=>'<option value="'+v.id+'">'+fleetNo(v.fleet_number)+' · '+(v.mode==="bus"?"Bus":"Straßenbahn")+'</option>').join("");
  }
  function renderMetrics(){
    const buses=state.vehicles.filter(v=>v.mode==="bus").length,trams=state.vehicles.filter(v=>v.mode==="tram").length;
    const active=state.vehicles.filter(v=>v.status==="in_service").length;
    const open=state.incidents.filter(i=>i.status!=="resolved").length;
    const today=state.trips.filter(t=>{const c=state.calendars.find(x=>x.id===t.calendar_id);return c&&calendarRuns(c);});
    $("control-vehicle-total").textContent=state.vehicles.length;
    $("control-vehicle-detail").textContent=buses+" Busse · "+trams+" Straßenbahnen";
    $("control-vehicle-service").textContent=active;
    $("control-trip-total").textContent=today.filter(t=>t.status!=="cancelled").length;
    $("control-trip-detail").textContent=state.lines.length+" Linien im Netz";
    $("control-incident-total").textContent=open;
    $("control-incident-detail").textContent=state.incidents.filter(i=>i.status==="open").length+" neu · "+state.incidents.filter(i=>i.status==="in_progress").length+" in Bearbeitung";
  }
  function calendarRuns(calendar){
    const type=calendar.service_type;
    const d=dayType();
    if(type==="daily")return true;
    if(type==="weekday")return d==="weekday";
    if(type==="saturday")return d==="saturday";
    if(type==="sunday_holiday")return d==="sunday_holiday";
    return false;
  }
  function serviceNoteRuns(trip){
    if(trip.service_note_rule==="weekends")return dayType()==="saturday"||dayType()==="sunday_holiday";
    // S/F require the official Lower Saxony school-holiday calendar; retain them but flag that validation is pending.
    return true;
  }
  function renderDepartures(){
    const clock=currentClock().slice(0,5);
    const rows=state.trips.map(t=>{
      const line=state.lines.find(l=>l.id===t.line_id),cal=state.calendars.find(c=>c.id===t.calendar_id),vehicle=state.vehicles.find(v=>v.id===t.vehicle_id);
      return {...t,line,cal,vehicle};
    }).filter(t=>t.line&&t.cal&&calendarRuns(t.cal)&&serviceNoteRuns(t))
      .sort((a,b)=>String(a.scheduled_departure_time||"").localeCompare(String(b.scheduled_departure_time||"")));
    const visible=rows.filter(t=>t.status==="cancelled"||timeOnly(t.scheduled_departure_time)>=clock).slice(0,14);
    $("control-departure-count").textContent=rows.length+" FAHRTEN";
    if(!visible.length){$("control-departure-table").innerHTML='<tr><td colspan="7" class="table-empty">Für die aktuelle Simulationszeit stehen keine weiteren Fahrten an.</td></tr>';}
    else $("control-departure-table").innerHTML=visible.map(t=>{
      const dir=t.direction===1?(t.line.direction_1_name||"Richtung 1"):(t.line.direction_2_name||"Richtung 2");
      const status=t.status==="cancelled"?"Ausfall":t.vehicle?"Eingeplant":"Nicht disponiert";
      return '<tr><td class="fleet-number">'+timeOnly(t.scheduled_departure_time)+'</td><td><strong style="color:'+safe(t.line.color||"#416b98")+'"> '+safe(t.line.line_number)+'</strong></td><td>'+safe(dir)+'</td><td>'+safe(t.trip_number||"—")+'</td><td>'+timeOnly(t.scheduled_arrival_time)+'</td><td>'+(t.vehicle?fleetNo(t.vehicle.fleet_number):"—")+'</td><td><span class="control-status">'+status+'</span></td></tr>';
    }).join("");
    const pending=rows.some(t=>["school_days","school_holidays"].includes(t.service_note_rule));
    $("control-service-note").textContent=pending?"Hinweis: S-/F-Fahrten werden angezeigt; die automatische Prüfung gegen den niedersächsischen Schulferienkalender folgt mit dem Betriebskalender.":"Fahrten werden anhand der hinterlegten Fahrplanart und Simulationszeit angezeigt.";
  }
  function renderFleet(){
    const rows=state.vehicles;
    $("control-fleet-count").textContent=rows.length+" FAHRZEUGE";
    if(!rows.length){$("control-fleet-list").innerHTML='<div class="table-empty">Keine Fahrzeuge geladen.</div>';return;}
    $("control-fleet-list").innerHTML=rows.map(v=>'<div class="control-fleet-row"><strong class="control-fleet-number">'+fleetNo(v.fleet_number)+'</strong><div class="control-fleet-copy"><strong>'+(v.mode==="bus"?"Bus":"Straßenbahn")+' · '+safe(v.manufacturer||"AVG-Fahrzeug")+' '+safe(v.model||"")+'</strong><small>'+safe(v.vehicle_type||"")+'</small></div><span class="control-fleet-status '+safe(v.status)+'">'+safe(vehicleStatus[v.status]||v.status)+'</span></div>').join("");
  }
  function renderIncidents(){
    const list=$("control-incident-list");
    if(!state.incidents.length){list.innerHTML='<div class="table-empty">Aktuell sind keine Störungen gemeldet.</div>';return;}
    list.innerHTML=state.incidents.map(i=>{
      const line=state.lines.find(l=>l.id===i.line_id),vehicle=state.vehicles.find(v=>v.id===i.vehicle_id);
      const when=new Date(i.started_at).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
      return '<article class="control-incident"><div class="control-incident-head"><strong>'+safe(i.title)+'</strong><span class="control-severity '+safe(i.severity)+'">'+safe(severityLabels[i.severity]||i.severity)+'</span></div><div class="control-incident-meta">'+when+(line?' · Linie '+safe(line.line_number):"")+(vehicle?' · Fahrzeug '+fleetNo(vehicle.fleet_number):"")+'</div>'+(i.description?'<p>'+safe(i.description)+'</p>':"")+'<div class="control-incident-actions"><span class="control-status '+(i.status==="resolved"?"resolved":"")+'">'+safe(incidentStatus[i.status]||i.status)+'</span>'+(i.status==="open"?'<button class="control-action" data-incident-progress="'+i.id+'">Übernehmen</button>':"")+(i.status!=="resolved"?'<button class="control-action" data-incident-resolve="'+i.id+'">Erledigen</button>':"")+'</div></article>';
    }).join("");
    list.querySelectorAll("[data-incident-progress]").forEach(b=>b.addEventListener("click",()=>setIncidentStatus(b.dataset.incidentProgress,"in_progress")));
    list.querySelectorAll("[data-incident-resolve]").forEach(b=>b.addEventListener("click",()=>setIncidentStatus(b.dataset.incidentResolve,"resolved")));
  }
  async function createIncident(event){
    event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
    const title=String(fd.get("title")||"").trim();if(!title){say("control-incident-feedback","Bitte eine Meldung eingeben.",true);return;}
    const payload={operator_id:operatorId,title,description:String(fd.get("description")||"").trim()||null,line_id:String(fd.get("line_id")||"")||null,vehicle_id:String(fd.get("vehicle_id")||"")||null,severity:String(fd.get("severity")||"info"),status:"open"};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="Speichert …";
    const {data,error}=await db().from("avg_incidents").insert(payload).select().single();
    button.disabled=false;button.textContent="Störung erfassen";
    if(error){say("control-incident-feedback","Störung konnte nicht gespeichert werden: "+error.message,true);return;}
    state.incidents.unshift(data);form.reset();renderIncidents();renderMetrics();say("control-incident-feedback","Störung wurde in der AVG-Datenbank gespeichert.");
  }
  async function setIncidentStatus(id,status){
    const {error}=await db().from("avg_incidents").update({status,resolved_at:status==="resolved"?new Date().toISOString():null}).eq("id",id);
    if(error){say("control-incident-feedback","Status konnte nicht geändert werden: "+error.message,true);return;}
    const incident=state.incidents.find(i=>i.id===id);if(incident){incident.status=status;incident.resolved_at=status==="resolved"?new Date().toISOString():null;}
    renderIncidents();renderMetrics();
  }
  function initMap(){
    if(state.map||!window.L)return;
    $("control-map").innerHTML="";
    state.map=L.map("control-map",{zoomControl:true}).setView([53.256,7.927],11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(state.map);
    state.layers=L.layerGroup().addTo(state.map);
  }
  function renderMap(){
    if(!state.map||!state.layers)return;
    state.layers.clearLayers();let bounds=[];
    state.lines.filter(l=>l.status!=="archived").forEach(line=>{
      const geometry=line.route_geometry||{},color=/^#[0-9a-f]{6}$/i.test(line.color||"")?line.color:"#416b98";
      [1,2].forEach(dir=>{
        let points=geometry[String(dir)];
        if((!Array.isArray(points)||points.length<2)&&dir===2&&Array.isArray(geometry["1"]))points=[...geometry["1"]].reverse();
        if(Array.isArray(points)&&points.length>1){L.polyline(points,{color,weight:4,opacity:.8}).bindTooltip("Linie "+line.line_number+" · Richtung "+dir).addTo(state.layers);bounds.push(...points);}
      });
    });
    state.stops.forEach(row=>{
      const stop=row.avg_stops;if(!stop||stop.latitude==null||stop.longitude==null)return;
      const point=[Number(stop.latitude),Number(stop.longitude)];
      L.circleMarker(point,{radius:5,color:"#fff",weight:2,fillColor:"#416b98",fillOpacity:1}).bindTooltip(safe(stop.name)).addTo(state.layers);bounds.push(point);
    });
    if(bounds.length>1)state.map.fitBounds(bounds,{padding:[22,22]});
    else if(bounds.length===1)state.map.setView(bounds[0],13);
    $("control-map-state").textContent="Statische Netzkarte · Live-Fahrzeugpositionen folgen mit dem Simulationskern";
  }
  function wire(){
    $("control-refresh").addEventListener("click",loadAll);
    $("control-incident-form").addEventListener("submit",createIncident);
    document.querySelector('.tab[data-view="control"]')?.addEventListener("click",()=>{
      if(!state.initialized){state.initialized=true;initMap();loadAll();}
      else{initMap();setTimeout(()=>state.map?.invalidateSize(),100);loadAll();}
    });
    updateClock();window.setInterval(()=>{updateClock();renderDepartures();},1000);
  }
  wire();
})();
(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { incidents:[], lines:[], lineStops:[], stops:[], trips:[], tripStops:[], calendars:[], vehicles:[], duties:[], dispositions:[], specialOverrides:[], specialSettings:null, dailyAssignments:[], employees:[], mileageLog:[], sevRuns:[], delayPredictions:[], channels:[], drafts:new Map(), loading:false, bulkPublishing:false, staticLoaded:false, loadedTripStopIds:new Set() };
  const safe = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const actionLabels = { continue:"Regulär weiterfahren", delay:"Verspätung", detour:"Umleitung", short_turn:"Kurzführung / vorzeitige Wende", start_change:"Fahrt beginnt erst ab Haltestelle", skip_stop:"Haltestelle auslassen", cancel:"Fahrt abbrechen", mass_cancel:"Fahrt fällt aus" };
  const areaCenters = [
    ["westerstede",53.25845,7.9281],["bad zwischenahn",53.185944,8.004773],["zwischenahn",53.185944,8.004773],
    ["edewecht",53.127934,7.984824],["apen",53.21839,7.802268],["rastede",53.244038,8.191791],
    ["wiefelstede",53.258871,8.112349],["oldenburg",53.14512,8.145343]
  ];
  const feedback = (msg,bad=false) => { const el=$("ops-feedback"); if(el){el.textContent=msg;el.className=bad?"feedback-error":"";} };
  function operatingDate(){const p=($("operating-date")?.textContent||"22.12.2026").split(".");return p.length===3?p[2]+"-"+p[1]+"-"+p[0]:new Date().toISOString().slice(0,10);}
  function dayType(){if(state.specialSettings?.base_calendar)return state.specialSettings.base_calendar;const d=new Date(operatingDate()+"T12:00:00").getDay();return d===0?"sunday_holiday":d===6?"saturday":"weekday";}
  function calendarRuns(t){const c=state.calendars.find(x=>x.id===t.calendar_id);if(!c)return true;const date=operatingDate();const day=new Date(date+"T12:00:00").getDay();const isoDay=((day+6)%7)+1;const type=c.service_type||"weekday";if(!(type==="daily"||type===dayType()))return false;if(Array.isArray(c.weekdays)&&c.weekdays.length&&!c.weekdays.includes(isoDay))return false;if(c.valid_from&&date<c.valid_from)return false;if(c.valid_until&&date>c.valid_until)return false;if((c.exceptions?.excluded_dates||[]).includes(date))return false;if(c.exceptions?.exclude_dec24_31===true&&date.slice(5,7)==="12"&&Number(date.slice(8,10))>=24)return false;return true;}
  function specialTripCancelled(tripId){const latest=state.specialOverrides.filter(x=>x.trip_id===tripId).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0];return latest?.action_type==="cancel";}
  function distKm(a,b){const r=Math.PI/180,dy=(a.latitude-b.latitude)*r,dx=(a.longitude-b.longitude)*r;return 6371*2*Math.asin(Math.sqrt(Math.sin(dy/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin(dx/2)**2));}
  async function fetchTripRows(query){const rows=[];for(let from=0;;from+=1000){const {data,error}=await query().range(from,from+999);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<1000)break;}return rows;}
  async function loadTripsForIncidents(){
    const active=state.incidents.filter(i=>i.status!=="resolved");
    const vehicleIds=[...new Set(active.map(i=>i.vehicle_id).filter(Boolean))];
    const vehicleTrips=vehicleIds.length?await fetchTripRows(()=>db().from("avg_trips").select("id,line_id,calendar_id,vehicle_id,trip_number,scheduled_departure_time,scheduled_arrival_time,status").eq("operator_id",operatorId).in("vehicle_id",vehicleIds)): [];
    const lineIds=new Set(active.map(i=>i.line_id).filter(Boolean));
    vehicleTrips.forEach(t=>lineIds.add(t.line_id));
    active.forEach(incident=>{
      const point=incidentPoint(incident);
      if(incident.affected_stop_id)state.lineStops.filter(row=>row.stop_id===incident.affected_stop_id).forEach(row=>lineIds.add(row.line_id));
      if(point){
        const groups=new Map();
        state.lineStops.forEach(row=>{const key=row.line_id+"|"+row.direction;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);});
        for(const [key,rows] of groups){rows.sort((a,b)=>a.stop_sequence-b.stop_sequence);if(routeDistanceKm(point,rows)<=INCIDENT_RADIUS_KM)lineIds.add(key.split("|")[0]);}
      }
    });
    const byLine=lineIds.size?await fetchTripRows(()=>db().from("avg_trips").select("id,line_id,calendar_id,vehicle_id,trip_number,scheduled_departure_time,scheduled_arrival_time,status").eq("operator_id",operatorId).in("line_id",[...lineIds])):[];
    const savedIds=[...new Set(state.dispositions.filter(d=>d.status==="active").map(d=>d.trip_id).filter(Boolean))];
    const saved=savedIds.length?await fetchTripRows(()=>db().from("avg_trips").select("id,line_id,calendar_id,vehicle_id,trip_number,scheduled_departure_time,scheduled_arrival_time,status").eq("operator_id",operatorId).in("id",savedIds)):[];
    state.trips=[...new Map([...vehicleTrips,...byLine,...saved].map(t=>[t.id,t])).values()];
  }
  const INCIDENT_RADIUS_KM=0.5;
  function routeDistanceKm(point,rows){
    const pts=rows.map(row=>({latitude:Number(row.avg_stops?.latitude),longitude:Number(row.avg_stops?.longitude)})).filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));
    if(!pts.length)return Infinity;
    if(pts.length===1)return distKm(point,pts[0]);
    let nearest=Infinity;
    for(let n=0;n<pts.length-1;n++)nearest=Math.min(nearest,pointSegmentDistanceKm(point,pts[n],pts[n+1]));
    return nearest;
  }
  function incidentLines(i){
    const ids=new Set();
    if(i.line_id)ids.add(i.line_id);
    if(i.vehicle_id)state.trips.filter(t=>t.vehicle_id===i.vehicle_id).forEach(t=>ids.add(t.line_id));
    const point=incidentPoint(i);
    if(!point)return [...ids];
    const byLineDirection=new Map();
    state.lineStops.forEach(row=>{
      const key=row.line_id+"|"+row.direction;
      if(!byLineDirection.has(key))byLineDirection.set(key,[]);
      byLineDirection.get(key).push(row);
    });
    for(const [key,rows] of byLineDirection){
      rows.sort((a,b)=>a.stop_sequence-b.stop_sequence);
      if(routeDistanceKm(point,rows)<=INCIDENT_RADIUS_KM)ids.add(key.split("|")[0]);
    }
    return [...ids];
  }
  function stopName(id){return state.stops.find(s=>s.id===id)?.name||"Haltestelle";}
  function vehicleName(id){const v=state.vehicles.find(x=>x.id===id);return v?(v.mode==="tram"?"Tram ":"Bus ")+String(v.fleet_number).padStart(3,"0"):"Nicht zugewiesen";}
  function dailyAssignment(tripId){return state.dailyAssignments.find(x=>x.trip_id===tripId&&x.status==="active")||null;}
  function driverName(vehicleId,time){
    if(!vehicleId)return "—";
    const clock=String(time||"").slice(0,5);
    const duty=state.duties.find(d=>d.vehicle_id===vehicleId&&d.avg_employees&&String(d.start_time||"").slice(11,16)<=clock&&String(d.end_time||"").slice(11,16)>=clock);
    return duty?duty.avg_employees.first_name+" "+duty.avg_employees.last_name:"Nicht hinterlegt";
  }
  function timeMinutes(value){
    const match=String(value||"").match(/^(\d{1,2}):(\d{2})/);
    return match?Number(match[1])*60+Number(match[2]):null;
  }
  function overlapsIncidentTime(incident,trip){
    const rawFrom=timeMinutes(incident.valid_from_time),rawUntil=timeMinutes(incident.valid_until_time);
    if(rawFrom===null&&rawUntil===null)return true;
    const start=timeMinutes(trip.scheduled_departure_time);
    if(start===null)return false;
    let end=timeMinutes(trip.scheduled_arrival_time);
    if(end===null)end=start+90;
    if(end<=start)end+=1440;
    let from=rawFrom??0,until=rawUntil??1440;
    if(until<=from)until+=1440;
    for(const shift of [-1440,0,1440]){
      const tripStart=start+shift,tripEnd=end+shift;
      if(tripStart<until&&tripEnd>from)return true;
    }
    return false;
  }
  function incidentTimeLabel(incident){
    const from=timeMinutes(incident.valid_from_time),until=timeMinutes(incident.valid_until_time);
    if(from===null&&until===null)return "Zeitlich unbegrenzt";
    const label=value=>String(Math.floor(value/60)%24).padStart(2,"0")+":"+String(value%60).padStart(2,"0");
    return (from===null?"Tagesbeginn":label(from))+"–"+(until===null?"Tagesende":label(until))+" Uhr";
  }
  function tripsForIncident(i){
    const lineIds=incidentLines(i);
    const point=incidentPoint(i);
    const matching=state.trips.filter(t=>lineIds.includes(t.line_id)&&calendarRuns(t)&&overlapsIncidentTime(i,t)&&(t.status||"planned")!=="cancelled"&&(t.status||"planned")!=="completed"&&!specialTripCancelled(t.id)&&(!i.vehicle_id||t.vehicle_id===i.vehicle_id));
    const impacted=matching.filter(t=>{
      if(!point)return Boolean(i.line_id||i.affected_stop_id||i.vehicle_id);
      return routeDistanceKm(point,tripStops(t.id))<=INCIDENT_RADIUS_KM;
    });
    // Bereits gespeicherte Dispositionen bleiben sichtbar, auch wenn eine Fahrt
    // inzwischen außerhalb des Zeitfensters liegt oder die Lageanalyse sie nicht mehr findet.
    const savedIds=new Set(state.dispositions.filter(d=>d.incident_id===i.id&&d.status==="active").map(d=>d.trip_id));
    const saved=state.trips.filter(t=>savedIds.has(t.id));
    return [...new Map([...impacted,...saved].map(t=>[t.id,t])).values()]
      .sort((a,b)=>String(a.scheduled_departure_time||"").localeCompare(String(b.scheduled_departure_time||"")));
  }
  function incidentPoint(i){
    const lat=Number(i.location_latitude),lng=Number(i.location_longitude);
    if(i.location_precision==="exact"&&Number.isFinite(lat)&&Number.isFinite(lng))
      return {latitude:lat,longitude:lng,precision:"exact",label:i.location_address||"Exakter Kartenpunkt"};
    if(i.affected_stop_id){const stop=state.stops.find(s=>s.id===i.affected_stop_id);if(stop&&Number.isFinite(Number(stop.latitude))&&Number.isFinite(Number(stop.longitude)))return {latitude:Number(stop.latitude),longitude:Number(stop.longitude),precision:"exact",label:stop.name};}
    return null;
  }
  function pointSegmentDistanceKm(point,a,b){
    const latScale=111.32,lonScale=111.32*Math.cos(point.latitude*Math.PI/180);
    const ax=(a.longitude-point.longitude)*lonScale,ay=(a.latitude-point.latitude)*latScale;
    const bx=(b.longitude-point.longitude)*lonScale,by=(b.latitude-point.latitude)*latScale;
    const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy;
    const t=len?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len)):0;
    return Math.hypot(ax+t*dx,ay+t*dy);
  }
  function passageForIncident(incident,trip){
    const point=incidentPoint(incident);
    const route=tripStops(trip.id).map(row=>({id:row.stop_id,latitude:Number(row.avg_stops?.latitude),longitude:Number(row.avg_stops?.longitude),name:row.avg_stops?.name||stopName(row.stop_id)})).filter(p=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude));
    if(incident.affected_stop_id&&route.some(p=>p.id===incident.affected_stop_id))
      return {kind:"direct",label:"Fährt direkt an der betroffenen Haltestelle vorbei",detail:stopName(incident.affected_stop_id)};
    if(!point||route.length<2)
      return {kind:"unknown",label:"Streckenlage nicht eindeutig bestimmbar",detail:"Keine ausreichend genaue Orts- oder Streckenposition hinterlegt."};
    let nearest=Infinity;
    for(let i=0;i<route.length-1;i++)nearest=Math.min(nearest,pointSegmentDistanceKm(point,route[i],route[i+1]));
    if(point.precision==="exact"){
      if(nearest<=0.5)return {kind:"direct",label:"Fahrt liegt im 500-m-Umkreis",detail:"Abstand zur Strecke ca. "+Math.round(nearest*1000)+" m"};
      return {kind:"none",label:"Liegt außerhalb des 500-m-Umkreises",detail:"Abstand zur Streckenachse ca. "+nearest.toFixed(1).replace(".",",")+" km"};
    }
    if(nearest<=0.75)return {kind:"near",label:"Fährt durch das ermittelte Ortsumfeld",detail:"Ortszentrum als Näherungsposition – keine exakte Unfallstelle."};
    if(nearest<=1.8)return {kind:"near",label:"Fährt möglicherweise im weiteren Ortsumfeld",detail:"Ortszentrum als Näherungsposition – bitte Lage prüfen."};
    return {kind:"none",label:"Fährt nach Streckenverlauf nicht durch das ermittelte Ortsumfeld",detail:"Nur eine ungefähre Ortsposition ist hinterlegt."};
  }
  function dispositionFor(incidentId,tripId){return state.dispositions.find(d=>d.incident_id===incidentId&&d.trip_id===tripId);}
  function tripStops(tripId){return state.tripStops.filter(s=>s.trip_id===tripId).sort((a,b)=>a.stop_sequence-b.stop_sequence);}
  function renderTrip(i,t){
    const d=dispositionFor(i.id,t.id)||{};
    const stops=tripStops(t.id), first=stops[0]?.avg_stops?.name||"—", last=stops[stops.length-1]?.avg_stops?.name||"—";
    const assignment=dailyAssignment(t.id);
    const vehicleId=assignment?.vehicle_id||t.vehicle_id;
    const driverId=assignment?.driver_id||t.driver_id;
    const vehicle=vehicleId?vehicleName(vehicleId):"Nicht zugewiesen";
    const employee=state.employees.find(e=>e.id===driverId);
    const driver=employee?employee.first_name+" "+employee.last_name:driverName(vehicleId,t.scheduled_departure_time);
    const routeStops=stops.map(row=>state.stops.find(s=>s.id===row.stop_id)).filter(Boolean);
    const options=routeStops.map(s=>'<option value="'+s.id+'" '+(d.affected_stop_id===s.id?"selected":"")+'>'+safe(s.name)+'</option>').join("");
    const endOptions=routeStops.map(s=>'<option value="'+s.id+'" '+(d.end_stop_id===s.id?"selected":"")+'>'+safe(s.name)+'</option>').join("");
    const startOptions=routeStops.slice(1).map(s=>'<option value="'+s.id+'" '+(d.start_stop_id===s.id?"selected":"")+'>'+safe(s.name)+'</option>').join("");
    const replacementOptions=state.stops.map(s=>'<option value="'+s.id+'" '+(d.replacement_stop_id===s.id?"selected":"")+'>'+safe(s.name)+'</option>').join("");
    const passage=passageForIncident(i,t);
    return '<article class="ops-trip-card" data-incident-id="'+i.id+'" data-trip-id="'+t.id+'"><div class="ops-trip-head"><div><strong>Linie '+safe(state.lines.find(l=>l.id===t.line_id)?.line_number||"?")+' · '+safe(t.trip_number||"Fahrt")+'</strong><span>'+safe(t.scheduled_departure_time||"—")+'–'+safe(t.scheduled_arrival_time||"—")+' · '+safe(first)+' → '+safe(last)+'</span></div><div><b>'+safe(vehicle)+'</b><small>Fahrer: '+safe(driver)+'</small></div></div><div class="ops-passage '+passage.kind+'"><strong>'+safe(passage.label)+'</strong><span>'+safe(passage.detail)+'</span></div><div class="ops-trip-controls"><label class="ops-field-action">Maßnahme<select name="action_type">'+Object.entries(actionLabels).map(([v,l])=>'<option value="'+v+'" '+((d.action_type||"continue")===v?"selected":"")+'>'+l+'</option>').join("")+'</select></label><label data-op-field="delay">Verspätung (Min.)<input name="delay_minutes" type="number" min="0" max="240" value="'+safe(d.delay_minutes??"")+'" placeholder="0"></label><label data-op-field="affected-stop">Betroffene Haltestelle<select name="affected_stop_id"><option value="">Keine Auswahl</option>'+options+'</select></label><label data-op-field="replacement-stop">Ersatzhaltestelle<select name="replacement_stop_id"><option value="">Keine Auswahl</option>'+replacementOptions+'</select></label><label data-op-field="start-stop">Neue Starthaltestelle<select name="start_stop_id"><option value="">Keine Änderung</option>'+startOptions+'</select></label><label data-op-field="end-stop">Neue Endhaltestelle<select name="end_stop_id"><option value="">Keine Auswahl</option>'+endOptions+'</select></label></div><details class="ops-trip-details"><summary>Umleitung und Fahrgastinformationen</summary><div class="ops-trip-detail-grid"><label>Umleitung / geänderter Fahrtweg<textarea name="detour_text" rows="2" placeholder="Neuen Fahrtweg oder Ersatzhalt beschreiben">'+safe(d.detour_text||"")+'</textarea></label><label>Hinweis für Fahrgäste<textarea name="passenger_text" rows="2" placeholder="Text für Haltestellenanzeigen">'+safe(d.passenger_text||"")+'</textarea></label><label>Barrierefreiheit<textarea name="accessibility_text" rows="2" placeholder="z. B. Keine Rollstuhlmitnahme möglich">'+safe(d.accessibility_text||"")+'</textarea></label></div></details><div class="ops-trip-footer"><span class="ops-disposition-state">'+(d.id?"Gespeicherte Maßnahme: "+safe(actionLabels[d.action_type]||d.action_type):"Noch keine individuelle Maßnahme")+'</span><button class="primary-button" type="button" data-save-disposition>Maßnahme speichern</button></div></article>';
  }
  function renderFleetMonitor(){
    const body=$("ops-fleet-rows");if(!body)return;
    const rows=[...state.vehicles].sort((a,b)=>{
      const dueA=(Number(a.next_service_due_km||0)-Number(a.odometer_km||0)),dueB=(Number(b.next_service_due_km||0)-Number(b.odometer_km||0));
      const flagA=(dueA<=0||a.next_service_due_date&&a.next_service_due_date<=operatingDate())?0:dueA<=1000?1:2;
      const flagB=(dueB<=0||b.next_service_due_date&&b.next_service_due_date<=operatingDate())?0:dueB<=1000?1:2;
      return flagA-flagB||dueA-dueB||Number(a.fleet_number)-Number(b.fleet_number);
    });
    let due=0,soon=0,unavailable=0;
    body.innerHTML=rows.map(v=>{
      const km=Number(v.odometer_km||0),next=Number(v.next_service_due_km||km+Number(v.service_interval_km||30000)),remaining=next-km;
      const dateDue=Boolean(v.next_service_due_date&&v.next_service_due_date<=operatingDate());
      const isDue=remaining<=0||dateDue,isSoon=!isDue&&(remaining<=1000||v.next_service_due_date&&((new Date(v.next_service_due_date+"T00:00:00")-new Date(operatingDate()+"T00:00:00"))/86400000)<=30);
      if(isDue)due++;else if(isSoon)soon++;
      if(v.status!=="available")unavailable++;
      const status=isDue?"Wartung fällig":isSoon?"Bald fällig":v.status==="available"?"Verfügbar":v.status==="maintenance"?"Werkstatt":v.status==="out_of_service"?"Außer Betrieb":safe(v.status||"Unbekannt");
      return '<tr class="'+(isDue?"maintenance-due":isSoon?"maintenance-soon":"")+'"><td><strong>'+(v.mode==="tram"?"Tram ":"Bus ")+String(v.fleet_number).padStart(3,"0")+'</strong></td><td>'+status+'</td><td>'+km.toLocaleString("de-DE")+' km</td><td>'+next.toLocaleString("de-DE")+' km</td><td>'+Math.max(0,remaining).toLocaleString("de-DE")+' km</td><td>'+safe(v.next_service_due_date||"—")+'</td><td>'+safe(v.last_service_date||"—")+'</td></tr>';
    }).join("")||'<tr><td colspan="7">Keine Fahrzeuge vorhanden.</td></tr>';
    const summary=$("ops-fleet-summary");
    if(summary)summary.innerHTML='<span><strong>'+state.vehicles.length+'</strong> Fahrzeuge</span><span class="fleet-due"><strong>'+due+'</strong> Wartung fällig</span><span class="fleet-soon"><strong>'+soon+'</strong> bald fällig</span><span><strong>'+unavailable+'</strong> nicht verfügbar</span>';
    const log=$("ops-mileage-log");
    if(log){
      const recent=state.mileageLog.slice(0,12);
      log.innerHTML=recent.length?'<div class="table-wrap"><table class="ops-mileage-table"><thead><tr><th>Zeitpunkt</th><th>Fahrt</th><th>Fahrzeug</th><th>Strecke</th><th>Quelle</th></tr></thead><tbody>'+recent.map(m=>{
        const trip=state.trips.find(t=>t.id===m.trip_id);
        return '<tr><td>'+safe(new Date(m.recorded_at).toLocaleString("de-DE"))+'</td><td>'+safe(m.trip_source==="sev"?"SEV":trip?.trip_number||"Fahrt")+'</td><td>'+safe(vehicleName(m.vehicle_id))+'</td><td>'+Number(m.distance_km||0).toLocaleString("de-DE",{maximumFractionDigits:2})+' km</td><td>Haltestellen-Schätzung</td></tr>';
      }).join("")+'</tbody></table></div>':'<div class="table-empty">Noch keine Kilometerbuchungen vorhanden.</div>';
    }
    const note=$("ops-fleet-note");
    if(note)note.textContent="Letzte Verbuchungen: "+state.mileageLog.length+" Fahrt-Datensätze geladen. Kilometer werden nach abgeschlossenen Linien- und SEV-Fahrten serverseitig gebucht; die Streckenwerte basieren auf Haltestellenkoordinaten und sind Näherungen.";
  }
  function renderDelayPredictions(){
    const host=$("ops-delay-predictions");if(!host)return;
    const delayFeedback=(message,bad=false)=>{const el=$("ops-delay-feedback");if(el){el.textContent=message;el.className=bad?"ops-feedback feedback-error":"ops-feedback";}};
    const rows=state.delayPredictions.filter(p=>p.passenger_info_status==="pending"&&p.status==="active"&&Number(p.predicted_delay_minutes)>0);
    const bulk=$("ops-delay-publish-all");
    if(bulk){
      bulk.disabled=!rows.length||state.bulkPublishing;
      bulk.textContent=state.bulkPublishing?"Veröffentlichung läuft …":"Alle Verspätungen veröffentlichen ("+rows.length+")";
      bulk.onclick=publishAllDelayPredictions;
    }
    host.innerHTML=rows.length?'<div class="table-wrap"><table class="ops-delay-table"><thead><tr><th>Bus / Fahrt</th><th>Linie</th><th>Prognose</th><th>Fahrgastinformation</th><th>Aktion</th></tr></thead><tbody>'+rows.map(p=>{
      const trip=state.trips.find(t=>t.id===p.trip_id),vehicle=state.vehicles.find(v=>v.id===p.vehicle_id),line=state.lines.find(l=>l.id===trip?.line_id);
      return '<tr><td><strong>Bus '+safe(String(vehicle?.fleet_number||"—").padStart(3,"0"))+'</strong><br><small>'+safe(trip?.trip_number||"Fahrt")+'</small></td><td>'+safe(line?.line_number||"—")+'</td><td><strong>+'+Number(p.predicted_delay_minutes)+' Min.</strong><br><small>Automatische Prognose</small></td><td>Noch nicht freigegeben</td><td><button type="button" class="primary-button" data-delay-publish="'+p.id+'">Fahrgäste informieren</button> <button type="button" data-delay-dismiss="'+p.id+'">Nicht veröffentlichen</button></td></tr>';
    }).join('')+'</tbody></table></div>':'<div class="table-empty">Keine offenen Verspätungsprognosen zur Freigabe.</div>';
    host.querySelectorAll("[data-delay-publish]").forEach(b=>b.addEventListener("click",()=>publishDelayPrediction(b.dataset.delayPublish)));
    host.querySelectorAll("[data-delay-dismiss]").forEach(b=>b.addEventListener("click",()=>dismissDelayPrediction(b.dataset.delayDismiss)));
  }
  async function publishAllDelayPredictions(){
    const pending=state.delayPredictions.filter(p=>p.passenger_info_status==="pending"&&p.status==="active"&&Number(p.predicted_delay_minutes)>0);
    if(!pending.length||state.bulkPublishing)return;
    state.bulkPublishing=true;renderDelayPredictions();
    try{
      const now=new Date().toISOString(),ids=pending.map(p=>p.id);
      const {data,error}=await db().from("avg_delay_predictions")
        .update({passenger_info_status:"published",passenger_approved_at:now,updated_at:now})
        .in("id",ids).eq("operator_id",operatorId).select("*");
      if(error)throw error;
      const updated=new Map((data||[]).map(p=>[p.id,p]));
      state.delayPredictions=state.delayPredictions.map(p=>updated.get(p.id)||p);
      delayFeedback((data||[]).length+" Verspätungsprognosen für die Fahrgastinformation freigegeben.");
    }catch(error){delayFeedback("Sammelfreigabe fehlgeschlagen: "+error.message,true);}
    finally{state.bulkPublishing=false;renderDelayPredictions();}
  }
  async function publishDelayPrediction(id){
    const now=new Date().toISOString();
    const {data,error}=await db().from("avg_delay_predictions")
      .update({passenger_info_status:"published",passenger_approved_at:now,updated_at:now})
      .eq("id",id).eq("operator_id",operatorId).select().single();
    if(error){delayFeedback("Freigabestatus konnte nicht gespeichert werden: "+error.message,true);return;}
    state.delayPredictions=state.delayPredictions.map(x=>x.id===id?data:x);
    renderDelayPredictions();delayFeedback("Verspätungsprognose für die Fahrgastinformation freigegeben.");
  }
  async function dismissDelayPrediction(id){
    const {data,error}=await db().from("avg_delay_predictions").update({passenger_info_status:"dismissed",updated_at:new Date().toISOString()}).eq("id",id).eq("operator_id",operatorId).select().single();
    if(error){delayFeedback("Prognose konnte nicht geschlossen werden: "+error.message,true);return;}
    state.delayPredictions=state.delayPredictions.map(x=>x.id===id?data:x);renderDelayPredictions();delayFeedback("Prognose wird nicht an Fahrgäste weitergegeben.");
  }
  function renderSevRuns(){
    const host=$("ops-sev-runs");if(!host)return;
    const rows=state.sevRuns||[];
    if(!rows.length){host.innerHTML='<div class="table-empty">Für diesen Betriebstag sind keine SEV-Fahrten geplant.</div>';return;}
    host.innerHTML='<div class="table-wrap"><table class="ops-sev-table"><thead><tr><th>Abfahrt</th><th>Linie</th><th>Strecke</th><th>Fahrzeug</th><th>Fahrer</th><th>Status</th><th>Hinweis</th></tr></thead><tbody>'+rows.map(r=>{
      const line=state.lines.find(x=>x.id===r.tram_line_id),start=stopName(r.start_stop_id),end=stopName(r.end_stop_id);
      const vehicle=r.assigned_vehicle_id?vehicleName(r.assigned_vehicle_id):"Noch offen";
      const employee=state.employees.find(x=>x.id===r.assigned_driver_id);
      const driver=employee?employee.first_name+" "+employee.last_name:"Noch offen";
      const status=r.status==="assigned"?"Zugewiesen":r.status==="active"?"Im Einsatz":r.status==="completed"?"Abgeschlossen":r.status==="unassigned"?"Ressource fehlt":"Geplant";
      return '<tr><td>'+safe(String(r.departure_time||"").slice(0,5))+'</td><td>SEV '+safe(line?.line_number||"—")+'</td><td>'+safe(start)+' → '+safe(end)+'</td><td>'+safe(vehicle)+'</td><td>'+safe(driver)+'</td><td>'+safe(status)+'</td><td>'+safe(r.assignment_notes||"—")+'</td></tr>';
    }).join("")+'</tbody></table></div>';
  }
  function captureDrafts(root){
    root.querySelectorAll("[data-trip-id]").forEach(card=>{
      const values={};card.querySelectorAll("input[name],select[name],textarea[name]").forEach(field=>{values[field.name]=field.value;});
      if(Object.keys(values).length)state.drafts.set(card.dataset.tripId,values);
    });
  }
  function restoreDrafts(root){
    root.querySelectorAll("[data-trip-id]").forEach(card=>{
      const values=state.drafts.get(card.dataset.tripId);if(!values)return;
      Object.entries(values).forEach(([name,value])=>{const field=card.querySelector('[name="'+name+'"]');if(field)field.value=value;});
    });
  }
  function syncTripControls(card){
    const action=card.querySelector('[name="action_type"]')?.value||"continue";
    const visible={
      delay:action==="delay",
      "affected-stop":action==="skip_stop"||action==="detour",
      "replacement-stop":action==="detour",
      "end-stop":action==="short_turn",
      "start-stop":action==="start_change"
    };
    card.querySelectorAll("[data-op-field]").forEach(field=>{field.hidden=!visible[field.dataset.opField];});
  }
  function render(){
    renderFleetMonitor();renderSevRuns();renderDelayPredictions();
    const root=$("ops-incident-list"); if(!root)return;
    captureDrafts(root);
    const hadIncidentDetails=Boolean(root.querySelector("details[data-incident-id]"));
    const openIncidentIds=new Set([...root.querySelectorAll("details[data-incident-id][open]")].map(x=>x.dataset.incidentId));
    const incidents=state.incidents.filter(i=>i.status!=="resolved").sort((a,b)=>new Date(b.started_at)-new Date(a.started_at));
    const tripsAll=incidents.reduce((n,i)=>n+tripsForIncident(i).length,0);
    $("ops-active-count").textContent=incidents.length;
    $("ops-trip-count").textContent=tripsAll;
    $("ops-pending-count").textContent=state.dispositions.filter(d=>d.status==="active").length;
    root.innerHTML=incidents.length?incidents.map((i,index)=>{
      const lineIds=incidentLines(i), trips=tripsForIncident(i);
      const lineNames=lineIds.map(id=>state.lines.find(l=>l.id===id)?.line_number).filter(Boolean).join(", ");
      const area=i.affected_area||"Bereich nicht angegeben";
      const stop=i.affected_stop_id?stopName(i.affected_stop_id):"";
      const isOpen=openIncidentIds.has(i.id)||(!hadIncidentDetails&&index===0);
      return '<details class="ops-incident-block" data-incident-id="'+i.id+'" '+(isOpen?'open':'')+'><summary class="ops-incident-summary"><span class="ops-incident-kicker">'+safe(i.source_name||i.source_type||"Leitstelle")+' · '+safe(i.severity||"warning")+' · '+safe(incidentTimeLabel(i))+'</span><strong>'+safe(i.title)+'</strong><span>'+safe(area)+' · '+trips.length+' betroffene Fahrten</span></summary><div class="ops-incident-body"><header class="ops-incident-head"><div><p>'+safe(area)+(stop?" · Haltestelle: "+safe(stop):"")+'</p><small>'+safe(i.description||"")+'</small></div><div class="ops-incident-count"><strong>'+trips.length+'</strong><span>Fahrten im Suchbereich</span></div></header><div class="ops-impact-line"><b>Ermittelte Linien:</b> '+(lineNames?"Linie "+safe(lineNames):"Keine Linie automatisch ermittelt – Zuordnung in der Leitstelle prüfen.")+'</div>'+(trips.length?'<div class="ops-trip-list">'+trips.map(t=>renderTrip(i,t)).join("")+'</div>':'<div class="ops-no-trips">Keine betroffenen Fahrten ermittelt.</div>')+'</div></details>';
    }).join(""):'<div class="table-empty">Keine offenen Störungen vorhanden. Neue Leitstellenmeldungen erscheinen hier automatisch.</div>';
    restoreDrafts(root);
    root.querySelectorAll("[data-trip-id]").forEach(card=>{
      const action=card.querySelector('[name="action_type"]');
      if(action){action.addEventListener("change",()=>syncTripControls(card));syncTripControls(card);}
    });
    root.querySelectorAll("[data-save-disposition]").forEach(b=>b.addEventListener("click",()=>saveDisposition(b.closest("[data-trip-id]"))));
    window.avgTripDispositions=state.dispositions.filter(d=>d.status==="active");
    window.dispatchEvent(new CustomEvent("avg:trip-dispositions-updated"));
  }
  async function saveDisposition(card){
    if(!card)return;
    const incidentId=card.dataset.incidentId,tripId=card.dataset.tripId;
    const val=n=>card.querySelector('[name="'+n+'"]')?.value||"";
    const action=val("action_type");
    const delay=val("delay_minutes");
    const stop=val("affected_stop_id"),endStop=val("end_stop_id"),startStop=val("start_stop_id"),replacementStop=val("replacement_stop_id");
    if(action==="skip_stop"&&!stop){feedback("Für „Haltestelle auslassen“ bitte eine Haltestelle auswählen.",true);return;}
    if(action==="short_turn"&&!endStop){feedback("Für eine Kurzführung bitte eine neue Endhaltestelle auswählen.",true);return;}
    if(action==="start_change"&&!startStop){feedback("Bitte eine neue Starthaltestelle auswählen.",true);return;}
    if(action==="start_change"&&startStop===tripStops(tripId)[0]?.stop_id){feedback("Die neue Starthaltestelle muss hinter dem bisherigen Start liegen.",true);return;}
    if(action==="delay"&&(!delay||Number(delay)<1)){feedback("Bitte eine Verspätung in Minuten eintragen.",true);return;}
    if(action==="detour"&&replacementStop&&!stop){feedback("Für einen Ersatzhalt bitte auch die betroffene ursprüngliche Haltestelle auswählen.",true);return;}
    const payload={operator_id:operatorId,incident_id:incidentId,trip_id:tripId,action_type:action,delay_minutes:delay?Number(delay):null,detour_text:val("detour_text").trim()||null,affected_stop_id:stop||null,start_stop_id:startStop||null,end_stop_id:endStop||null,replacement_stop_id:replacementStop||null,passenger_text:val("passenger_text").trim()||null,accessibility_text:val("accessibility_text").trim()||null,status:"active",updated_at:new Date().toISOString()};
    const previous=dispositionFor(incidentId,tripId);
    const {data,error}=await db().from("avg_trip_dispositions").upsert(payload,{onConflict:"incident_id,trip_id"}).select().single();
    if(error){feedback("Disposition konnte nicht gespeichert werden: "+error.message,true);return;}
    state.dispositions=state.dispositions.filter(d=>!(d.incident_id===incidentId&&d.trip_id===tripId));state.dispositions.push(data);
    const trip=state.trips.find(t=>t.id===tripId), incident=state.incidents.find(i=>i.id===incidentId), line=state.lines.find(l=>l.id===trip?.line_id);
    const vehicle=state.vehicles.find(v=>v.id===trip?.vehicle_id);
    const summary=actionLabels[action]+(delay?" · "+delay+" Minuten":"")+(action==="skip_stop"&&stop?" · Entfallender Halt: "+stopName(stop):"")+(action==="short_turn"&&endStop?" · Neue Endhaltestelle: "+stopName(endStop):"")+(action==="start_change"&&startStop?" · Neue Starthaltestelle: "+stopName(startStop):"")+(payload.replacement_stop_id?" · Ersatzhalt: "+stopName(payload.replacement_stop_id):"")+(payload.detour_text?" · "+payload.detour_text:"");
    if(vehicle&&(action!=="continue"||(previous&&previous.action_type!=="continue"))){
      const message=action==="continue"?"Aktualisierung zur Störung "+(incident?.title||""): "Disposition zu "+(incident?.title||"einer Störung")+": "+summary;
      window.dispatchEvent(new CustomEvent("avg:dispatch-incident",{detail:{incident:{line_id:trip.line_id,title:incident?.title||"Betriebsmaßnahme"},vehicleIds:[vehicle.id],content:message+". Bitte Anweisung bestätigen."}}));
    }
    const allStopRows=tripStops(tripId);
    const endIndex=payload.end_stop_id?allStopRows.findIndex(s=>s.stop_id===payload.end_stop_id):-1;
    const endSequence=endIndex>=0?allStopRows[endIndex].stop_sequence:null;
    const startIndex=payload.start_stop_id?allStopRows.findIndex(s=>s.stop_id===payload.start_stop_id):-1;
    const targetStopRows=action==="short_turn"&&endSequence!==null?allStopRows.filter(s=>s.stop_sequence>endSequence):action==="start_change"&&startIndex>0?allStopRows.slice(0,startIndex):action==="detour"&&payload.replacement_stop_id?[...allStopRows,{stop_id:payload.replacement_stop_id}]:allStopRows;
    await db().from("avg_passenger_notices").update({status:"expired",updated_at:new Date().toISOString()}).eq("source_trip_id",tripId);
    const passengerContent=[payload.passenger_text,payload.accessibility_text,action!=="continue"?"Fahrtmaßnahme: "+summary:null].filter(Boolean).join(" · ");
    if(passengerContent){
      const uniqueTargetStops=[...new Map(targetStopRows.filter(s=>s.stop_id).map(s=>[s.stop_id,s])).values()];
      const notices=uniqueTargetStops.map(s=>({operator_id:operatorId,stop_id:s.stop_id,source_trip_id:tripId,title:"Änderung "+(line?"Linie "+line.line_number:"Ihrer Fahrt"),content:passengerContent,severity:action==="cancel"||action==="mass_cancel"?"critical":"warning",status:"published",valid_from:new Date(operatingDate()+"T"+($("simulation-clock")?.textContent||"05:00:00")).toISOString(),valid_until:null,updated_at:new Date().toISOString()}));
      if(notices.length){const {error:noticeError}=await db().from("avg_passenger_notices").upsert(notices,{onConflict:"source_trip_id,stop_id"});if(noticeError)feedback("Disposition gespeichert, Fahrgastinformation fehlgeschlagen: "+noticeError.message,true);}
    }
    state.drafts.delete(tripId);
    card.querySelector(".ops-disposition-state").textContent="Gespeichert: "+summary;
    feedback("Fahrt-Disposition gespeichert. "+(vehicle&&(action!=="continue"||(previous&&previous.action_type!=="continue"))?"Fahrer wurde per Busfunk informiert. ":"")+(passengerContent?"Fahrgastinformation wurde veröffentlicht.":""));
    render();
  }
  async function loadIncidentTripStops(){
    const needed=new Set();
    const activeIncidents=state.incidents.filter(i=>i.status!=="resolved");
    activeIncidents.forEach(incident=>{
      const lineIds=incidentLines(incident);
      state.trips.filter(t=>lineIds.includes(t.line_id)&&calendarRuns(t)&&overlapsIncidentTime(incident,t)&&(t.status||"planned")!=="cancelled"&&(t.status||"planned")!=="completed"&&!specialTripCancelled(t.id)&&(!incident.vehicle_id||t.vehicle_id===incident.vehicle_id)).forEach(t=>needed.add(t.id));
      state.dispositions.filter(d=>d.incident_id===incident.id&&d.status==="active").forEach(d=>needed.add(d.trip_id));
    });
    const missing=[...needed].filter(id=>!state.loadedTripStopIds.has(id));
    for(let i=0;i<missing.length;i+=100){
      const batch=missing.slice(i,i+100);
      const {data,error}=await db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence,scheduled_arrival_time,scheduled_departure_time,avg_stops(name,latitude,longitude)").in("trip_id",batch).order("trip_id").order("stop_sequence");
      if(error)throw error;
      state.tripStops.push(...(data||[]));batch.forEach(id=>state.loadedTripStopIds.add(id));
    }
  }
  async function load(){
    if(state.loading||!db())return;
    state.loading=true;
    const setStatus=message=>{const el=$("ops-loading-status");if(el)el.textContent=message;};
    try{
      setStatus("Störungen und Fahrzeuge werden geladen …");
      const [incidents,vehicles,dispositions]=await Promise.all([
        db().from("avg_incidents").select("id,title,description,severity,status,started_at,line_id,vehicle_id,source_type,source_name,affected_area,affected_stop_id,location_latitude,location_longitude,location_address,location_precision,valid_from_time,valid_until_time").eq("operator_id",operatorId).order("started_at",{ascending:false}).limit(150),
        db().from("avg_vehicles").select("id,fleet_number,mode,status,vehicle_type,odometer_km,service_interval_km,next_service_due_km,next_service_due_date,last_service_date").eq("operator_id",operatorId),
        db().from("avg_trip_dispositions").select("*").eq("operator_id",operatorId).eq("status","active").or("service_date.is.null,service_date.eq."+ operatingDate())
      ]);
      for(const q of [incidents,vehicles,dispositions])if(q.error)throw q.error;
      state.incidents=(incidents.data||[]).filter(i=>i.status!=="resolved");
      state.vehicles=vehicles.data||[];
      state.dispositions=(dispositions.data||[]).sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
      if(!state.staticLoaded){
        setStatus("Linien und Haltestellen werden geladen …");
        const [lines,lineStops,stops,calendars]=await Promise.all([
          db().from("avg_lines").select("id,line_number,name,mode").eq("operator_id",operatorId).neq("status","archived"),
          db().from("avg_line_stops").select("line_id,stop_id,direction,stop_sequence,avg_stops(id,name,latitude,longitude)").order("stop_sequence"),
          db().from("avg_stops").select("id,name,latitude,longitude").eq("operator_id",operatorId).order("name"),
          db().from("avg_service_calendars").select("id,service_type,weekdays,valid_from,valid_until,exceptions").eq("operator_id",operatorId)
        ]);
        for(const q of [lines,lineStops,stops,calendars])if(q.error)throw q.error;
        state.lines=lines.data||[];state.lineStops=lineStops.data||[];state.stops=stops.data||[];state.calendars=calendars.data||[];state.staticLoaded=true;
      }
      setStatus("Betroffene Fahrten werden ermittelt …");
      await loadTripsForIncidents();
      await loadIncidentTripStops();
      render();
      setStatus("Störungen und Disposition geladen.");
      const optional=await Promise.allSettled([
        db().from("avg_duties").select("vehicle_id,employee_id,start_time,end_time,status,avg_employees(first_name,last_name)").eq("operator_id",operatorId),
        db().from("avg_special_timetable").select("id,trip_id,action_type,status,created_at").eq("operator_id",operatorId).eq("service_date",operatingDate()).neq("status","cancelled").order("created_at"),
        db().from("avg_special_timetable_settings").select("base_calendar").eq("operator_id",operatorId).eq("service_date",operatingDate()).limit(1),
        db().from("avg_daily_trip_assignments").select("trip_id,vehicle_id,driver_id,status,assignment_source").eq("operator_id",operatorId).eq("service_date",operatingDate()).eq("status","active"),
        db().from("avg_employees").select("id,first_name,last_name,employment_status").eq("operator_id",operatorId),
        db().from("avg_vehicle_trip_mileage").select("trip_id,vehicle_id,distance_km,distance_method,trip_source,service_date,recorded_at").eq("operator_id",operatorId).order("recorded_at",{ascending:false}).limit(30),
        db().from("avg_sev_runs").select("id,service_date,tram_line_id,start_stop_id,end_stop_id,direction,departure_time,arrival_time,assigned_vehicle_id,assigned_driver_id,status,assignment_notes").eq("operator_id",operatorId).eq("service_date",operatingDate()).neq("status","cancelled").order("departure_time"),
        db().from("avg_delay_predictions").select("id,trip_id,vehicle_id,service_date,predicted_delay_minutes,confidence,reason,passenger_info_status,status,updated_at").eq("operator_id",operatorId).eq("service_date",operatingDate()).eq("status","active").gt("predicted_delay_minutes",0).order("predicted_delay_minutes",{ascending:false})
      ]);
      const names=["duties","special","settings","assignments","employees","mileage","sev","delays"];
      optional.forEach((result,index)=>{
        if(result.status!=="fulfilled"||result.value.error){console.warn("AVG Betriebsmanagement Zusatzbereich "+names[index]+":",result.status==="rejected"?result.reason:result.value.error);return;}
        const data=result.value.data||[];
        if(names[index]==="duties")state.duties=data;
        if(names[index]==="special")state.specialOverrides=data;
        if(names[index]==="settings")state.specialSettings=data[0]||null;
        if(names[index]==="assignments")state.dailyAssignments=data;
        if(names[index]==="employees")state.employees=data;
        if(names[index]==="mileage")state.mileageLog=data;
        if(names[index]==="sev")state.sevRuns=data;
        if(names[index]==="delays")state.delayPredictions=data;
      });
      render();
      if(!state.channels.length){
        state.channels.push(db().channel("avg-ops-incidents").on("postgres_changes",{event:"*",schema:"public",table:"avg_incidents",filter:"operator_id=eq."+operatorId},()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));}).subscribe());
        state.channels.push(db().channel("avg-ops-dispositions").on("postgres_changes",{event:"*",schema:"public",table:"avg_trip_dispositions",filter:"operator_id=eq."+operatorId},()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));}).subscribe());
        state.channels.push(db().channel("avg-ops-daily-assignments").on("postgres_changes",{event:"*",schema:"public",table:"avg_daily_trip_assignments",filter:"operator_id=eq."+operatorId},()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));}).subscribe());
        state.channels.push(db().channel("avg-ops-sev-runs").on("postgres_changes",{event:"*",schema:"public",table:"avg_sev_runs",filter:"operator_id=eq."+operatorId},()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));}).subscribe());
        state.channels.push(db().channel("avg-ops-delay-predictions").on("postgres_changes",{event:"*",schema:"public",table:"avg_delay_predictions",filter:"operator_id=eq."+operatorId},()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));}).subscribe());
        state.channels.push(db().channel("avg-ops-mileage").on("postgres_changes",{event:"*",schema:"public",table:"avg_vehicle_trip_mileage",filter:"operator_id=eq."+operatorId},()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));}).subscribe());
      }
    }finally{state.loading=false;}
  }
  function init(){if(!db())return;
    const root=$("ops-incident-list");
    if(root){const save=()=>captureDrafts(root);root.addEventListener("input",save);root.addEventListener("change",save);}
    window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="operations")load().catch(e=>feedback("Betriebsmanagement konnte nicht geladen werden: "+e.message,true));});window.addEventListener("avg:incident-created",()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));});window.setInterval(()=>{if($("view-operations")?.classList.contains("active"))load().catch(e=>feedback(e.message,true));},60000);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
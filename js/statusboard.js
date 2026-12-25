(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = {vehicles:[],depots:[],lines:[],calendars:[],trips:[],tripStops:[],loadedTripStopIds:new Set(),stops:[],sevRuns:[],dispositions:[],predictions:[],overrides:[],dailyAssignments:[],employees:[],radio:[],events:[],incidents:[],settings:null,lastRefresh:null,loading:false,bulkPublishing:false,staticLoaded:false,channel:null};
  const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const fleet = v => Number(v.fleet_number)>=201?String(v.fleet_number):String(v.fleet_number??"").padStart(3,"0");
  const modeName = v => v.mode==="tram"?"Straßenbahn":"Bus";
  const minutes = value => {const m=String(value||"").match(/^(\d{1,2}):(\d{2})/);return m?Number(m[1])*60+Number(m[2]):null;};
  const fmt = n => n==null?"—":String(Math.floor(((n%1440)+1440)%1440/60)).padStart(2,"0")+":"+String(((n%60)+60)%60).padStart(2,"0");
  function operatingDateISO(){
    const raw=$("operating-date")?.textContent||"22.12.2026",p=raw.split(".");
    return p.length===3?p[2]+"-"+p[1].padStart(2,"0")+"-"+p[0].padStart(2,"0"):new Date().toISOString().slice(0,10);
  }
  function simMinutes(){return minutes($("simulation-clock")?.textContent)||300;}
  function dayType(){
    if(state.settings?.base_calendar)return state.settings.base_calendar;
    if(typeof window.avgServiceDayType==="function")return window.avgServiceDayType();
    const d=new Date(operatingDateISO()+"T12:00:00").getDay();
    return d===0?"sunday_holiday":d===6?"saturday":"weekday";
  }
  function schoolHoliday(){
    const d=operatingDateISO();
    return [["2026-12-23","2027-01-09"],["2027-02-01","2027-02-02"],["2027-03-22","2027-04-03"],["2027-07-08","2027-08-18"],["2027-10-16","2027-10-30"],["2027-12-23","2028-01-08"]].some(([a,b])=>d>=a&&d<=b);
  }
  function tripRuns(t){
    const cal=state.calendars.find(x=>x.id===t.calendar_id);
    if(!cal||!(cal.service_type==="daily"||cal.service_type===dayType()))return false;
    const day=new Date(operatingDateISO()+"T12:00:00").getDay();
    if(t.service_note_rule==="weekends"&&day!==0&&day!==6)return false;
    if(t.service_note_rule==="school_days"&&(!(day>=1&&day<=5)||schoolHoliday()))return false;
    if(t.service_note_rule==="school_holidays"&&(!(day>=1&&day<=5)||!schoolHoliday()))return false;
    return true;
  }
  async function allRows(queryFactory){
    const rows=[];for(let from=0;;from+=1000){const {data,error}=await queryFactory().range(from,from+999);if(error)throw error;rows.push(...(data||[]));if(!data||data.length<1000)break;}return rows;
  }
  function stopRows(tripId){
    const rows=state.tripStops.filter(x=>x.trip_id===tripId).sort((a,b)=>a.stop_sequence-b.stop_sequence);
    const disposition=latestDisposition(tripId);
    if(disposition?.action_type==="short_turn"&&disposition.end_stop_id){
      const index=rows.findIndex(x=>x.stop_id===disposition.end_stop_id);
      if(index>=0)return rows.slice(0,index+1);
    }
    return rows;
  }
  async function loadRelevantTripStops(){
    const needed=new Set();
    state.vehicles.forEach(vehicle=>{
      const current=getCurrentTrip(vehicle);
      const next=current?null:getNextTrip(vehicle);
      [current,next].forEach(trip=>{if(trip&&!trip.sev)needed.add(trip.id);});
    });
    const missing=[...needed].filter(id=>!state.loadedTripStopIds.has(id));
    for(let i=0;i<missing.length;i+=100){
      const batch=missing.slice(i,i+100);
      const {data,error}=await db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence,scheduled_arrival_time,scheduled_departure_time,avg_stops(name,latitude,longitude)").in("trip_id",batch).order("trip_id").order("stop_sequence");
      if(error)throw error;
      state.tripStops.push(...(data||[]));
      batch.forEach(id=>state.loadedTripStopIds.add(id));
    }
  }
  function positionFor(trip,delay){
    const rows=stopRows(trip.id),now=simMinutes()-delay;
    if(rows.length<2)return null;
    const val=(row,key)=>minutes(row[key]);
    for(const row of rows){
      const s=row.avg_stops;if(!s||s.latitude==null||s.longitude==null)continue;
      const a=val(row,"scheduled_arrival_time"),d=val(row,"scheduled_departure_time");
      if(a!==null&&d!==null&&now>=a&&now<=d)return {name:s.name,lat:Number(s.latitude),lng:Number(s.longitude)};
    }
    for(let i=0;i<rows.length-1;i++){
      const a=rows[i],b=rows[i+1],pa=a.avg_stops,pb=b.avg_stops;
      if(!pa||!pb||pa.latitude==null||pb.latitude==null||pa.longitude==null||pb.longitude==null)continue;
      const dep=val(a,"scheduled_departure_time")??val(a,"scheduled_arrival_time"),arr=val(b,"scheduled_arrival_time")??val(b,"scheduled_departure_time");
      if(dep===null||arr===null)continue;
      const end=arr<=dep?arr+1440:arr,cur=now<dep?now+1440:now;
      if(cur<dep||cur>end)continue;
      const ratio=end===dep?1:Math.max(0,Math.min(1,(cur-dep)/(end-dep)));
      const lat=Number(pa.latitude)+(Number(pb.latitude)-Number(pa.latitude))*ratio,lng=Number(pa.longitude)+(Number(pb.longitude)-Number(pa.longitude))*ratio;
      return {name:"zwischen "+pa.name+" und "+pb.name,lat,lng};
    }
    const last=rows[rows.length-1]?.avg_stops;
    if(last&&last.latitude!=null&&now===val(rows[rows.length-1],"scheduled_arrival_time"))return {name:last.name,lat:Number(last.latitude),lng:Number(last.longitude)};
    return null;
  }
  function nextStopForTrip(trip,delay=0){
    if(!trip)return null;
    const now=simMinutes()-Number(delay||0);
    if(trip.sev){
      const route=(trip.route_stop_ids||[]).map(id=>state.stops.find(x=>x.id===id)).filter(Boolean);
      const dep=minutes(trip.scheduled_departure_time),arr=minutes(trip.scheduled_arrival_time);
      if(route.length<2||dep===null||arr===null)return null;
      const end=arr<=dep?arr+1440:arr;let current=now;if(current<dep-720)current+=1440;
      const progress=Math.max(0,Math.min(.999,(current-dep)/(end-dep)));
      return route[Math.min(route.length-1,Math.floor(progress*(route.length-1))+1)]?.name||null;
    }
    const rows=stopRows(trip.id);if(rows.length<2)return null;
    const firstDep=minutes(rows[0].scheduled_departure_time)||0;
    let current=now;if(current<firstDep-720)current+=1440;
    for(let i=1;i<rows.length;i++){
      const row=rows[i],raw=minutes(row.scheduled_arrival_time)??minutes(row.scheduled_departure_time);
      if(raw===null)continue;let arrival=raw;if(arrival<firstDep-720)arrival+=1440;
      if(current<=arrival)return row.avg_stops?.name||state.stops.find(x=>x.id===row.stop_id)?.name||null;
    }
    return null;
  }
  function latestDisposition(tripId){
    return state.dispositions.filter(x=>x.trip_id===tripId).sort((a,b)=>String(b.updated_at||"").localeCompare(String(a.updated_at||"")))[0]||null;
  }
  function predictionFor(tripId){return state.predictions.find(x=>x.trip_id===tripId&&x.status==="active")||null;}
  function specialCancelled(tripId){
    const rows=state.overrides.filter(x=>x.trip_id===tripId).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")));
    return rows[0]?.action_type==="cancel";
  }
  function nonPassenger(t){
    return /leerfahrt|betriebshof|werkstatt|sonderfahrt|überführung|ueberfuehrung|betriebsfahrt|pause|abstellung/i.test([t.service_note_code,t.service_note_text,t.service_note_rule].join(" "));
  }
  function statusFor(vehicle,trip,disposition,event,radio,prediction){
    if(!trip||trip.cancelled||trip.status==="cancelled")return {key:"white",label:trip?.cancelled?"Ausfall":"Keine Fahrt",delay:null};
    if(nonPassenger(trip))return {key:"white",label:trip.service_note_text||trip.service_note_code||"Leer-/Betriebsfahrt",delay:null};
    if(radio)return {key:"blue",label:"Sprechwunsch",detail:radio.content,delay:null};
    const changed=disposition&&["detour","short_turn","skip_stop"].includes(disposition.action_type);
    const eventChanged=event&&event.action_type&&event.action_type!=="information"&&event.action_type!=="delay";
    if(changed||eventChanged)return {key:"pink",label:disposition?.action_type==="detour"||event?.action_type==="detour"?"Umleitung":disposition?.action_type==="short_turn"||event?.action_type==="short_turn"?"Vorzeitiges Ende":"Sonstige Änderung",detail:disposition?.detour_text||event?.detour_text||disposition?.passenger_text||event?.title,delay:null};
    const delay=Number(disposition?.action_type==="delay"?disposition.delay_minutes:prediction?.predicted_delay_minutes??event?.delay_minutes??0);
    if(delay<=1)return {key:"green",label:"Pünktlich",delay};
    if(delay<=3)return {key:"yellow",label:"Leichte Verspätung",delay};
    if(delay<=5)return {key:"orange",label:"Verspätet",delay};
    return {key:"red",label:"Sehr verspätet",delay};
  }
  function effectiveTrip(t){const a=state.dailyAssignments.find(x=>x.trip_id===t.id&&x.status==="active");return a?{...t,vehicle_id:a.vehicle_id||t.vehicle_id,driver_id:a.driver_id||t.driver_id}:t;}
  function getCurrentTrip(vehicle){
    const now=simMinutes();
    const sev=state.sevRuns.filter(r=>r.assigned_vehicle_id===vehicle.id&&["assigned","active"].includes(r.status)).map(r=>({...r,id:"sev-"+r.id,line_id:r.tram_line_id,vehicle_id:r.assigned_vehicle_id,driver_id:r.assigned_driver_id,trip_number:"SEV",scheduled_departure_time:r.departure_time,scheduled_arrival_time:r.arrival_time,sev:true})).find(r=>{const dep=minutes(r.scheduled_departure_time),arr=minutes(r.scheduled_arrival_time);return dep!==null&&arr!==null&&now>=dep&&now<=(arr<=dep?arr+1440:arr);});
    if(sev)return sev;
    const candidates=state.trips.map(effectiveTrip).filter(t=>t.vehicle_id===vehicle.id&&tripRuns(t)&&t.status!=="completed").map(t=>{
      const dep=minutes(t.scheduled_departure_time),arr=minutes(t.scheduled_arrival_time);
      if(dep===null)return null;
      const d=latestDisposition(t.id),p=predictionFor(t.id),delay=d?.action_type==="delay"?Number(d.delay_minutes||0):Number(p?.predicted_delay_minutes||0);
      let plannedEnd=arr===null?dep+90:arr;
      if(d?.action_type==="short_turn"&&d.end_stop_id){
        const endRow=state.tripStops.find(x=>x.trip_id===t.id&&x.stop_id===d.end_stop_id);
        const shortened=minutes(endRow?.scheduled_arrival_time);
        if(shortened!==null){plannedEnd=shortened<=dep?shortened+1440:shortened;}
      }
      const start=dep,end=plannedEnd+delay;
      return {...t,dep,start,end,delay,disposition:d,prediction:p,cancelled:t.status==="cancelled"||specialCancelled(t.id)};
    }).filter(Boolean).sort((a,b)=>a.start-b.start);
    return candidates.find(t=>now>=t.start&&now<=t.end)||null;
  }
  function getNextTrip(vehicle){
    const now=simMinutes();
    const regular=state.trips.map(effectiveTrip).filter(t=>t.vehicle_id===vehicle.id&&tripRuns(t)&&t.status!=="cancelled"&&!specialCancelled(t.id)).map(t=>({...t,dep:minutes(t.scheduled_departure_time)})).filter(t=>t.dep!==null&&t.dep>now).sort((a,b)=>a.dep-b.dep)[0]||null;
    const sev=state.sevRuns.filter(r=>r.assigned_vehicle_id===vehicle.id&&["assigned","active"].includes(r.status)).map(r=>({...r,id:"sev-"+r.id,line_id:r.tram_line_id,vehicle_id:r.assigned_vehicle_id,driver_id:r.assigned_driver_id,trip_number:"SEV",scheduled_departure_time:r.departure_time,scheduled_arrival_time:r.arrival_time,sev:true,dep:minutes(r.departure_time)})).filter(r=>r.dep!==null&&r.dep>now).sort((a,b)=>a.dep-b.dep)[0]||null;
    return sev&&(!regular||sev.dep<regular.dep)?sev:regular;
  }
  function eventsFor(vehicle,trip){
    return state.events.filter(e=>(e.vehicle_ids||[]).includes(vehicle.id)|| (trip&&e.line_ids?.includes(trip.line_id))).sort((a,b)=>String(b.starts_at||"").localeCompare(String(a.starts_at||"")))[0]||null;
  }
  function radioFor(vehicle){
    return state.radio.filter(m=>m.target_vehicle_id===vehicle.id&&m.direction==="driver_to_control"&&!m.acknowledged_at&&!String(m.source_key||"").startsWith("reply:")).sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)))[0]||null;
  }
  function locationFor(vehicle,trip,status){
    if(trip?.sev){
      const route=(trip.route_stop_ids||[]).map(id=>state.stops.find(s=>s.id===id)).filter(Boolean);
      const dep=minutes(trip.scheduled_departure_time),arr=minutes(trip.scheduled_arrival_time),now=simMinutes();
      if(route.length&&dep!==null&&arr!==null){const end=arr<=dep?arr+1440:arr,progress=Math.max(0,Math.min(0.999,(now-dep)/(end-dep))),idx=Math.min(route.length-2,Math.floor(progress*(route.length-1)));return "zwischen "+route[idx].name+" und "+route[idx+1].name;}
      return route[0]?.name||"SEV-Start";
    }
    if(trip){
      if(trip.cancelled)return "Ausfall · "+(stopRows(trip.id)[0]?.avg_stops?.name||"Startort");
      const pos=positionFor(trip,trip.delay||0);
      if(pos)return pos.name;
      const stops=stopRows(trip.id),now=simMinutes(),dep=minutes(trip.scheduled_departure_time);
      if(dep!==null&&now<dep)return "Bereitstellung · "+(state.depots.find(d=>d.id===vehicle.depot_id)?.name||"Betriebshof");
      return "Standort nicht verfügbar";
    }
    if(vehicle.status==="maintenance")return "Werkstatt";
    if(vehicle.status==="out_of_service"||vehicle.status==="retired")return "Abgestellt";
    return state.depots.find(d=>d.id===vehicle.depot_id)?.name||"Betriebshof";
  }
  function buildCard(vehicle){
    let trip=getCurrentTrip(vehicle),next=null;
    if(!trip)next=getNextTrip(vehicle);
    const active=trip||next;
    const disposition=trip?.disposition|| (active?latestDisposition(active.id):null);
    const event=eventsFor(vehicle,active);
    const radio=radioFor(vehicle);
    const cancelled=active&&specialCancelled(active.id);
    const prediction=active&&!active.sev?predictionFor(active.id):null;
    const status=cancelled?{key:"white",label:"Ausfall",delay:null}:radio?{key:"blue",label:"Sprechwunsch",detail:radio.content,delay:null}:trip?statusFor(vehicle,trip,disposition,event,null,prediction):{key:"white",label:vehicle.status==="maintenance"?"Werkstatt":vehicle.status==="out_of_service"?"Außer Betrieb":next?"Nächste Fahrt":"Betriebshof",delay:null};
    const line=active?state.lines.find(x=>x.id===active.line_id):null;
    const stops=active&&!active.sev?stopRows(active.id):[];
    const sevStart=active?.sev?state.stops.find(s=>s.id===active.start_stop_id)?.name:null;
    const sevEnd=active?.sev?state.stops.find(s=>s.id===active.end_stop_id)?.name:null;
    const destination=active?.sev?(sevEnd||"—"):(stops.length?stops[stops.length-1].avg_stops?.name||"—":"—");
    const origin=active?.sev?(sevStart||"—"):(stops.length?stops[0].avg_stops?.name||"—":"—");
    const location=locationFor(vehicle,trip,status);
    const kind=trip?(trip.sev?"SEV im Einsatz":"Im Einsatz"):next?(next.sev?"Nächster SEV-Umlauf":"Nächster Umlauf"):"Kein aktiver Umlauf";
    const note=status.detail||(prediction&&status.delay>0?"Automatische Verspätungsprognose · Fahrgastinformation noch nicht freigegeben":active?.sev?"Schienenersatzverkehr für Linie "+(line?.line_number||"—"):active?.service_note_text)||"";
    const delayText=status.delay===null?"—":status.delay+" Min.";
    const nextStop=trip?nextStopForTrip(trip,status.delay||0):null;
    return '<article class="status-vehicle-card compact '+status.key+'" data-vehicle-id="'+esc(vehicle.id)+'" tabindex="0" role="button" aria-label="Fahrzeug '+esc(fleet(vehicle))+' – Details öffnen"><div class="status-mini-head"><strong>'+esc(fleet(vehicle))+'</strong><span>'+(vehicle.mode==="tram"?"TRAM":"BUS")+'</span></div><div class="status-mini-line">'+esc(active?.sev?"SEV "+(line?.line_number||"—"):line?.line_number||"—")+' <span>'+esc(delayText==="—"?"":delayText)+'</span></div><div class="status-mini-dest" title="'+esc(destination)+'">'+esc(destination)+'</div><div class="status-mini-next" title="Nächste Haltestelle">'+esc(nextStop?"Nächster Halt: "+nextStop:"")+'</div><div class="status-mini-state">'+esc(status.label)+'</div></article>';
  }
  function detailMarkup(vehicleId){
    const vehicle=state.vehicles.find(v=>v.id===vehicleId);if(!vehicle)return "";
    const trip=getCurrentTrip(vehicle),next=trip?null:getNextTrip(vehicle),active=trip||next;
    const disposition=trip?.disposition||(active?latestDisposition(active.id):null),event=eventsFor(vehicle,active),radio=radioFor(vehicle);
    const cancelled=active&&specialCancelled(active.id),prediction=active&&!active.sev?predictionFor(active.id):null;
    const status=cancelled?{key:"white",label:"Ausfall",delay:null}:radio?{key:"blue",label:"Sprechwunsch",detail:radio.content,delay:null}:trip?statusFor(vehicle,trip,disposition,event,null,prediction):{key:"white",label:vehicle.status==="maintenance"?"Werkstatt":vehicle.status==="out_of_service"?"Außer Betrieb":next?"Nächste Fahrt":"Betriebshof",delay:null};
    const line=active?state.lines.find(x=>x.id===active.line_id):null;
    const rows=active&&!active.sev?stopRows(active.id):[];
    const origin=active?.sev?state.stops.find(s=>s.id===active.start_stop_id)?.name:rows[0]?.avg_stops?.name;
    const destination=active?.sev?state.stops.find(s=>s.id===active.end_stop_id)?.name:rows[rows.length-1]?.avg_stops?.name;
    const location=locationFor(vehicle,trip,status);
    const driverId=active?state.dailyAssignments.find(x=>x.trip_id===active.id&&x.status==="active")?.driver_id||active.driver_id:null;
    const driver=driverId?state.employees.find(e=>e.id===driverId):null;
    const driverLabel=driver?[driver.first_name,driver.last_name].filter(Boolean).join(" ")+" · "+(driver.personnel_number||""):"Nicht zugeordnet";
    const route=rows.map((r,i)=>'<div class="status-detail-stop"><span>'+String(i+1).padStart(2,"0")+'</span><strong>'+esc(r.avg_stops?.name||"Haltestelle")+'</strong><small>'+esc(r.scheduled_departure_time||r.scheduled_arrival_time||"—")+'</small></div>').join("");
    const delay=status.delay===null?"—":status.delay+" Minuten";
    const note=status.detail||(prediction&&status.delay>0?"Automatische Verspätungsprognose. Fahrgastinformation ist nicht automatisch freigegeben.":active?.service_note_text)||"Keine zusätzliche Betriebsmeldung.";
    const nextStop=trip?nextStopForTrip(trip,status.delay||0):null;
    const predictionAction=prediction?(prediction.passenger_info_status==="pending"?'<div class="status-detail-actions"><strong>Verspätungsprognose: +'+Number(prediction.predicted_delay_minutes)+' Min.</strong><button type="button" class="primary-button" data-prediction-action="publish" data-prediction-id="'+esc(prediction.id)+'">Fahrgäste informieren</button><button type="button" class="secondary-button" data-prediction-action="dismiss" data-prediction-id="'+esc(prediction.id)+'">Fahrgäste nicht informieren</button></div>':'<div class="status-detail-note">Fahrgastinformation: '+(prediction.passenger_info_status==="published"?"Freigegeben":"Nicht veröffentlicht")+'</div>'):"";
    const turnOptions=trip&&!trip.sev?rows.slice(0,-1).map(r=>'<option value="'+esc(r.stop_id)+'">'+esc(r.avg_stops?.name||state.stops.find(x=>x.id===r.stop_id)?.name||"Haltestelle")+'</option>').join(""):"";
    const turnAction=turnOptions?'<div class="status-detail-actions"><strong>Fahrt vorzeitig beenden</strong><p>Lege eine neue Endhaltestelle für diese Fahrt fest.</p><select data-short-turn-stop><option value="">Neue Endhaltestelle auswählen …</option>'+turnOptions+'</select><button type="button" class="primary-button" data-short-turn-save data-trip-id="'+esc(trip.id)+'" data-vehicle-id="'+esc(vehicle.id)+'">Fahrt hier beenden</button></div>':"";

    return '<div class="status-detail-head"><div><span>'+(vehicle.mode==="tram"?"STRASSENBAHN":"BUS")+'</span><h2>Fahrzeug '+esc(fleet(vehicle))+'</h2><p>'+esc(vehicle.manufacturer||"")+' '+esc(vehicle.model||"")+'</p></div><span class="status-detail-state '+status.key+'">'+esc(status.label)+'</span></div><div class="status-detail-grid"><div><small>LINIE</small><strong>'+esc(active?(active.sev?"SEV ":"")+(line?.line_number||"—"):"—")+'</strong></div><div><small>FAHRT</small><strong>'+esc(active?.trip_number||"—")+'</strong></div><div><small>START</small><strong>'+esc(origin||"—")+'</strong></div><div><small>ZIEL</small><strong>'+esc(destination||"—")+'</strong></div><div><small>AKTUELLER STANDORT</small><strong>'+esc(location)+'</strong></div><div><small>VERSPÄTUNG</small><strong>'+esc(delay)+'</strong></div><div><small>ABFAHRT</small><strong>'+esc(active?.scheduled_departure_time||"—")+'</strong></div><div><small>ANKUNFT</small><strong>'+esc(active?.scheduled_arrival_time||"—")+'</strong></div><div><small>FAHRER-ID</small><strong>'+esc(driverLabel)+'</strong></div><div><small>BETRIEBSSTATUS</small><strong>'+esc(trip?(trip.sev?"Schienenersatzverkehr":"Im Einsatz"):next?"Nächster Umlauf":"Kein aktiver Umlauf")+'</strong></div></div><div class="status-detail-next"><small>NÄCHSTE HALTESTELLE</small><strong>'+esc(nextStop||"—")+'</strong></div><div class="status-detail-note">'+esc(note)+'</div>'+predictionAction+turnAction+(route?'<h3>Haltestellenverlauf</h3><div class="status-detail-route">'+route+'</div>':'<p class="status-detail-empty">Für dieses Fahrzeug ist derzeit kein Haltestellenverlauf hinterlegt.</p>');
  }
  async function publishAllDelayPredictions(){
    const pending=state.predictions.filter(p=>p.status==="active"&&p.passenger_info_status==="pending"&&Number(p.predicted_delay_minutes)>0);
    if(!pending.length)return;
    state.bulkPublishing=true;updateBulkPublishButton();
    const now=new Date().toISOString();
    try{
      const tripMap=new Map(state.trips.map(t=>[t.id,t]));
      const tripIds=[...new Set(pending.map(p=>p.trip_id).filter(id=>tripMap.has(id)))];
      const stopRowsAll=[];
      for(let i=0;i<tripIds.length;i+=60){
        const batch=tripIds.slice(i,i+60);
        for(let from=0;;from+=1000){
          const {data,error}=await db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence").in("trip_id",batch).order("trip_id").order("stop_sequence").range(from,from+999);
          if(error)throw error;
          stopRowsAll.push(...(data||[]));
          if(!data||data.length<1000)break;
        }
      }
      const rowsByTrip=new Map();
      stopRowsAll.forEach(row=>{if(!rowsByTrip.has(row.trip_id))rowsByTrip.set(row.trip_id,[]);rowsByTrip.get(row.trip_id).push(row);});
      const noticesByKey=new Map(),publishedIds=[];
      for(const prediction of pending){
        const trip=tripMap.get(prediction.trip_id),tripStops=rowsByTrip.get(prediction.trip_id)||[];
        if(!trip||!tripStops.length)continue;
        const line=state.lines.find(x=>x.id===trip.line_id);
        let created=0;
        for(const row of tripStops){
          if(!row.stop_id)continue;
          noticesByKey.set(row.trip_id+":"+row.stop_id,{operator_id:operatorId,stop_id:row.stop_id,source_trip_id:trip.id,title:"Verspätungsprognose · Linie "+(line?.line_number||"—"),content:"Voraussichtliche Verspätung: etwa +"+Number(prediction.predicted_delay_minutes)+" Minuten. Dies ist eine Prognose und kann sich ändern.",severity:"warning",status:"published",valid_from:now,valid_until:null,updated_at:now});
          created++;
        }
        if(created)publishedIds.push(prediction.id);
      }
      const notices=[...noticesByKey.values()];
      if(!notices.length||!publishedIds.length)throw new Error("Für die offenen Prognosen wurden keine zugehörigen Haltestellen gefunden.");
      for(let i=0;i<notices.length;i+=300){
        const {error}=await db().from("avg_passenger_notices").upsert(notices.slice(i,i+300),{onConflict:"source_trip_id,stop_id"});
        if(error)throw error;
      }
      const {error}=await db().from("avg_delay_predictions").update({passenger_info_status:"published",passenger_approved_at:now,updated_at:now}).in("id",publishedIds);
      if(error)throw error;
      const publishedSet=new Set(publishedIds);
      state.predictions=state.predictions.map(p=>publishedSet.has(p.id)?{...p,passenger_info_status:"published",passenger_approved_at:now,updated_at:now}:p);
      $("statusboard-connection").textContent=notices.length+" Haltestellenhinweise veröffentlicht.";
      render();
    }catch(error){
      $("statusboard-connection").textContent="Sammelveröffentlichung fehlgeschlagen: "+error.message;
    }finally{
      state.bulkPublishing=false;updateBulkPublishButton();
    }
  }
  function updateBulkPublishButton(){
    const button=$("statusboard-publish-all");
    if(!button)return;
    const pending=state.predictions.filter(p=>p.status==="active"&&p.passenger_info_status==="pending"&&Number(p.predicted_delay_minutes)>0).length;
    button.disabled=pending===0||state.bulkPublishing;
    button.textContent=state.bulkPublishing?"Veröffentlichung läuft …":"Alle Verspätungen veröffentlichen ("+pending+")";
  }
  async function setPredictionPassengerInfo(id,action){
    const prediction=state.predictions.find(x=>x.id===id);if(!prediction)return;
    const now=new Date().toISOString();
    if(action==="dismiss"){
      const {data,error}=await db().from("avg_delay_predictions").update({passenger_info_status:"dismissed",updated_at:now}).eq("id",id).select().single();
      if(error){$("statusboard-connection").textContent="Freigabe fehlgeschlagen: "+error.message;return;}
      state.predictions=state.predictions.map(x=>x.id===id?data:x);openVehicleDetail(prediction.vehicle_id);return;
    }
    const trip=state.trips.find(x=>x.id===prediction.trip_id);if(!trip)return;
    const stops=stopRows(trip.id).filter(x=>x.stop_id),line=state.lines.find(x=>x.id===trip.line_id);
    const notices=[...new Map(stops.map(x=>[x.stop_id,{operator_id:operatorId,stop_id:x.stop_id,source_trip_id:trip.id,title:"Verspätungsprognose · Linie "+(line?.line_number||"—"),content:"Voraussichtliche Verspätung: etwa +"+Number(prediction.predicted_delay_minutes)+" Minuten. Dies ist eine Prognose und kann sich ändern.",severity:"warning",status:"published",valid_from:now,valid_until:null,updated_at:now}])).values()];
    if(notices.length){const {error}=await db().from("avg_passenger_notices").upsert(notices,{onConflict:"source_trip_id,stop_id"});if(error){$("statusboard-connection").textContent="Fahrgastinformation fehlgeschlagen: "+error.message;return;}}
    const {data,error}=await db().from("avg_delay_predictions").update({passenger_info_status:"published",passenger_approved_at:now,updated_at:now}).eq("id",id).select().single();
    if(error){$("statusboard-connection").textContent="Freigabe fehlgeschlagen: "+error.message;return;}
    state.predictions=state.predictions.map(x=>x.id===id?data:x);openVehicleDetail(prediction.vehicle_id);
  }
  async function applyShortTurn(tripId,vehicleId){
    const trip=state.trips.find(x=>x.id===tripId);if(!trip)return;
    const modal=$("statusboard-detail"),stopId=modal.querySelector("[data-short-turn-stop]")?.value;
    if(!stopId){$("statusboard-connection").textContent="Bitte eine neue Endhaltestelle auswählen.";return;}
    const rows=stopRows(tripId),endIndex=rows.findIndex(x=>x.stop_id===stopId);
    if(endIndex<0||endIndex>=rows.length-1){$("statusboard-connection").textContent="Die ausgewählte Haltestelle ist keine gültige vorzeitige Endhaltestelle.";return;}
    const line=state.lines.find(x=>x.id===trip.line_id),stopName=rows[endIndex].avg_stops?.name||state.stops.find(x=>x.id===stopId)?.name||"Haltestelle";
    const now=new Date().toISOString();
    const existingDisposition=state.dispositions.find(x=>x.trip_id===tripId&&x.status==="active");
    let incident=existingDisposition?state.incidents.find(x=>x.id===existingDisposition.incident_id):null;
    incident=incident||state.incidents.find(x=>x.vehicle_id===vehicleId&&x.status!=="resolved")||state.incidents.find(x=>x.line_id===trip.line_id&&x.status!=="resolved");
    if(!incident){
      const {data,error}=await db().from("avg_incidents").insert({operator_id:operatorId,line_id:trip.line_id,vehicle_id:vehicleId,title:"Disposition Statusplan · vorzeitige Fahrtbeendigung",description:"Manuell durch die Disposition im Fahrzeug-Statusplan angeordnet.",severity:"warning",status:"open",started_at:now,source_type:"leitstelle",source_name:"AVG-Statusplan",confirmation_status:"confirmed",affected_area:stopName}).select("id,title,line_id,vehicle_id,affected_area,status").single();
      if(error){$("statusboard-connection").textContent="Betriebsmaßnahme konnte nicht angelegt werden: "+error.message;return;}
      incident=data;state.incidents.unshift(data);
    }
    const payload={operator_id:operatorId,incident_id:incident.id,trip_id:tripId,action_type:"short_turn",end_stop_id:stopId,passenger_text:"Diese Fahrt endet vorzeitig an "+stopName+".",status:"active",updated_at:now};
    const {data,error}=await db().from("avg_trip_dispositions").upsert(payload,{onConflict:"incident_id,trip_id"}).select().single();
    if(error){$("statusboard-connection").textContent="Fahrt konnte nicht vorzeitig beendet werden: "+error.message;return;}
    state.dispositions=state.dispositions.filter(x=>!(x.incident_id===incident.id&&x.trip_id===tripId));state.dispositions.push(data);
    const downstream=rows.slice(endIndex+1).filter(x=>x.stop_id);
    const notices=[...new Map(downstream.map(x=>[x.stop_id,{operator_id:operatorId,stop_id:x.stop_id,source_trip_id:tripId,title:"Fahrt endet vorzeitig · Linie "+(line?.line_number||"—"),content:"Diese Fahrt endet vorzeitig an "+stopName+". Die folgenden Haltestellen werden nicht mehr bedient.",severity:"warning",status:"published",valid_from:now,valid_until:null,updated_at:now}])).values()];
    if(notices.length){const result=await db().from("avg_passenger_notices").upsert(notices,{onConflict:"source_trip_id,stop_id"});if(result.error)$("statusboard-connection").textContent="Fahrt gespeichert; Fahrgastinformation fehlgeschlagen: "+result.error.message;}
    openVehicleDetail(vehicleId);
  }
  function openVehicleDetail(vehicleId){
    const modal=$("statusboard-detail");if(!modal)return;
    const vehicle=state.vehicles.find(v=>v.id===vehicleId);if(!vehicle)return;
    modal.querySelector(".status-detail-content").innerHTML=detailMarkup(vehicleId);
    modal.hidden=false;document.body.classList.add("statusboard-detail-open");
    modal.querySelector("[data-detail-close]")?.focus();
  }
  function closeVehicleDetail(){
    const modal=$("statusboard-detail");if(!modal)return;
    modal.hidden=true;document.body.classList.remove("statusboard-detail-open");
  }
  function render(){
    const q=($("statusboard-search")?.value||"").trim().toLowerCase(),mode=$("statusboard-mode")?.value||"all";
    const vehicles=state.vehicles.filter(v=>(mode==="all"||v.mode===mode)&&(!q||[fleet(v),modeName(v),v.manufacturer,v.model].join(" ").toLowerCase().includes(q)));
    const counts={green:0,yellow:0,orange:0,red:0,blue:0,pink:0,white:0};
    const cards=vehicles.map(v=>{const html=buildCard(v);const key=(html.match(/status-vehicle-card(?: compact)? (\w+)/)||[])[1]||"white";counts[key]=(counts[key]||0)+1;return html;});
    $("statusboard-cards").innerHTML=cards.join("")||(state.staticLoaded?'<div class="table-empty">Keine Fahrzeuge gefunden.</div>':'<div class="table-empty">Fahrzeugdaten werden geladen …</div>');
    $("statusboard-total").textContent=vehicles.length;
    $("statusboard-buses").textContent=vehicles.filter(v=>v.mode==="bus").length;
    $("statusboard-trams").textContent=vehicles.filter(v=>v.mode==="tram").length;
    $("statusboard-delayed").textContent=counts.yellow+counts.orange+counts.red;
    $("statusboard-last-refresh").textContent=state.lastRefresh?new Date(state.lastRefresh).toLocaleTimeString("de-DE"):"—";
    $("statusboard-clock").textContent=($("simulation-clock")?.textContent||"05:00:00").slice(0,5);
    $("statusboard-date").textContent=$("operating-date")?.textContent||"";
    updateBulkPublishButton();
  }
  async function load(){
    if(state.loading)return;if(!db()){ $("statusboard-connection").textContent="Datenbankverbindung wird initialisiert …";return;}state.loading=true;
    try{
      const date=operatingDateISO();
      const dynamicPromise=Promise.all([
        db().from("avg_vehicles").select("id,fleet_number,mode,vehicle_type,status,manufacturer,model,depot_id").eq("operator_id",operatorId).order("fleet_number"),
        db().from("avg_trip_dispositions").select("trip_id,action_type,end_stop_id,delay_minutes,detour_text,passenger_text,updated_at,status").eq("operator_id",operatorId).eq("status","active").order("updated_at",{ascending:false}),
        db().from("avg_delay_predictions").select("id,trip_id,vehicle_id,predicted_delay_minutes,passenger_info_status,status,updated_at").eq("operator_id",operatorId).eq("service_date",date).eq("status","active").gt("predicted_delay_minutes",0),
        db().from("avg_special_timetable").select("trip_id,action_type,status,created_at").eq("operator_id",operatorId).eq("service_date",date).neq("status","cancelled").order("created_at"),
        db().from("avg_radio_messages").select("id,target_vehicle_id,direction,message_type,content,source_key,created_at,acknowledged_at").eq("operator_id",operatorId).eq("direction","driver_to_control").is("acknowledged_at",null).order("created_at",{ascending:false}).limit(300),
        db().from("avg_operational_events").select("id,vehicle_ids,line_ids,action_type,delay_minutes,detour_text,title,description,status,starts_at,ends_at").eq("operator_id",operatorId).eq("status","active").order("starts_at",{ascending:false}),
        db().from("avg_special_timetable_settings").select("base_calendar,operating_start_time,operating_end_time").eq("operator_id",operatorId).eq("service_date",date).limit(1),
        db().from("avg_daily_trip_assignments").select("trip_id,vehicle_id,driver_id,status,assignment_source").eq("operator_id",operatorId).eq("service_date",date).eq("status","active"),
        db().from("avg_sev_runs").select("id,tram_line_id,start_stop_id,end_stop_id,route_stop_ids,departure_time,arrival_time,assigned_vehicle_id,assigned_driver_id,status,service_date").eq("operator_id",operatorId).eq("service_date",date).in("status",["assigned","active"]),
        db().from("avg_incidents").select("id,title,line_id,vehicle_id,affected_area,status").eq("operator_id",operatorId).neq("status","resolved").order("started_at",{ascending:false}).limit(100)
      ]);
      let staticPromise=Promise.resolve(null);
      if(!state.staticLoaded){
        staticPromise=Promise.all([
          db().from("avg_depots").select("id,name,address").eq("operator_id",operatorId),
          db().from("avg_lines").select("id,line_number,name,mode,color,direction_1_name,direction_2_name").eq("operator_id",operatorId).neq("status","archived"),
          db().from("avg_service_calendars").select("id,service_type,weekdays").eq("operator_id",operatorId),
          db().from("avg_stops").select("id,name,latitude,longitude").eq("operator_id",operatorId),
          db().from("avg_employees").select("id,first_name,last_name,personnel_number").eq("operator_id",operatorId),
          allRows(()=>db().from("avg_trips").select("id,line_id,calendar_id,vehicle_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,status,service_note_code,service_note_rule,service_note_text").eq("operator_id",operatorId).order("scheduled_departure_time"))
        ]);
      }
      const [dynamic,statics]=await Promise.all([dynamicPromise,staticPromise]);
      for(const r of dynamic)if(r?.error)throw r.error;
      const [vehicles,dispositions,predictions,overrides,radio,events,settings,dailyAssignments,sevRuns,incidents]=dynamic;
      state.vehicles=vehicles.data||[];state.dispositions=dispositions.data||[];state.predictions=predictions.data||[];state.overrides=overrides.data||[];state.radio=radio.data||[];state.events=events.data||[];state.settings=settings.data?.[0]||null;state.dailyAssignments=dailyAssignments.data||[];state.sevRuns=sevRuns.data||[];state.incidents=incidents.data||[];
      if(statics){
        for(const r of statics)if(r?.error)throw r.error;
        const [depots,lines,calendars,stops,employees,trips]=statics;
        state.depots=depots.data||[];state.lines=lines.data||[];state.calendars=calendars.data||[];state.stops=stops.data||[];state.employees=employees.data||[];state.trips=trips;state.staticLoaded=true;
      }
      await loadRelevantTripStops();
      state.lastRefresh=Date.now();render();$("statusboard-connection").textContent="Datenverbindung aktiv";
    }catch(error){console.error("AVG-Statusplan:",error);$("statusboard-connection").textContent="Datenfehler: "+error.message;$("statusboard-cards").innerHTML='<div class="table-empty">Fahrzeugdaten konnten nicht geladen werden: '+esc(error.message)+'</div>';}
    finally{state.loading=false;}
  }
  function detectStatusboardDevice(){
    const width=window.innerWidth||document.documentElement.clientWidth;
    const coarse=window.matchMedia?.("(pointer: coarse)").matches||false;
    const device=width<=600?"phone":(coarse||width<=1100)?"tablet":"desktop";
    document.body.classList.remove("statusboard-device-phone","statusboard-device-tablet","statusboard-device-desktop");
    document.body.classList.add("statusboard-device-"+device);
  }
  function init(){
    if(new URLSearchParams(location.search).get("statusboard")!=="1")return;
    document.body.classList.add("statusboard-mode");
    detectStatusboardDevice();
    window.addEventListener("resize",detectStatusboardDevice,{passive:true});
    document.querySelectorAll(".view").forEach(v=>v.classList.remove("active"));
    $("view-statusboard").classList.add("active");
    document.title="AVG · Fahrzeug-Statusplan";
    $("statusboard-search").addEventListener("input",render);
    $("statusboard-publish-all").addEventListener("click",publishAllDelayPredictions);
    $("statusboard-cards").addEventListener("click",event=>{const card=event.target.closest("[data-vehicle-id]");if(card)openVehicleDetail(card.dataset.vehicleId);});
    $("statusboard-cards").addEventListener("keydown",event=>{if((event.key==="Enter"||event.key===" ")&&event.target.matches("[data-vehicle-id]")){event.preventDefault();openVehicleDetail(event.target.dataset.vehicleId);}});
    $("statusboard-detail").addEventListener("click",event=>{if(event.target.matches("[data-detail-close],.status-detail-backdrop"))closeVehicleDetail();});
    $("statusboard-detail").addEventListener("click",async event=>{
      const publish=event.target.closest("[data-prediction-action]");
      if(publish){await setPredictionPassengerInfo(publish.dataset.predictionId,publish.dataset.predictionAction);return;}
      const turn=event.target.closest("[data-short-turn-save]");
      if(turn)await applyShortTurn(turn.dataset.tripId,turn.dataset.vehicleId);
    });
    document.addEventListener("keydown",event=>{if(event.key==="Escape")closeVehicleDetail();});
    $("statusboard-mode").addEventListener("change",render);
    $("statusboard-refresh").addEventListener("click",load);
    load();
    window.setInterval(()=>{render();load();},30000);
    window.addEventListener("avg:service-day-changed",load);
    if(db()){
      state.channel=db().channel("avg-statusboard-live")
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_trip_dispositions",filter:"operator_id=eq."+operatorId},load)
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_delay_predictions",filter:"operator_id=eq."+operatorId},load)
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_radio_messages",filter:"operator_id=eq."+operatorId},load)
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_operational_events",filter:"operator_id=eq."+operatorId},load)
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_special_timetable",filter:"operator_id=eq."+operatorId},load)
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_daily_trip_assignments",filter:"operator_id=eq."+operatorId},load)
        .on("postgres_changes",{event:"*",schema:"public",table:"avg_sev_runs",filter:"operator_id=eq."+operatorId},load).subscribe();
    }
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const START_MINUTE = 4 * 60;
  const END_MINUTE = 24 * 60;
  const HOUR_WIDTH = 68;
  const state = { lines:[], vehicles:[], calendars:[], trips:[], duties:[], employees:[], overrides:[], dispositions:[], stops:[], loading:false, confirmingTrip:"" };
  const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const say = (message,bad=false) => { const el=$("timeline-feedback"); if(el){el.textContent=message;el.className=bad?"timeline-feedback error":"timeline-feedback";} };
  const dateISO = () => $("timeline-date")?.value || new Date().toLocaleDateString("en-CA");
  const timeMinutes = value => {
    const m=String(value||"").match(/^(\d{1,2}):(\d{2})/);
    return m ? Number(m[1])*60+Number(m[2]) : null;
  };
  const timeLabel = value => {
    const m=timeMinutes(value);
    return m===null?"—":String(Math.floor(m/60)%24).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
  };
  const isoTime = value => {
    if(!value)return null;
    const d=new Date(value);
    return Number.isNaN(d.getTime())?null:d.toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit",hour12:false});
  };
  const fleetLabel = vehicle => vehicle ? (vehicle.mode==="tram"?"Tram ":"Bus ")+String(vehicle.fleet_number).padStart(Number(vehicle.fleet_number)<201?3:0,"0") : "Kein Fahrzeug";
  const dayType = date => {
    const day=new Date(date+"T12:00:00").getDay();
    return day===0?"sunday_holiday":day===6?"saturday":"weekday";
  };
  function selectedCalendar(){
    const chosen=$("timeline-calendar")?.value||"auto";
    return chosen==="auto"?(state.settings?.base_calendar||dayType(dateISO())):chosen;
  }
  function calendarRuns(trip){
    const cal=state.calendars.find(x=>x.id===trip.calendar_id);
    if(!cal)return false;
    const date=dateISO();const day=new Date(date+"T12:00:00").getDay();const isoDay=((day+6)%7)+1;
    if(!(cal.service_type==="daily"||cal.service_type===selectedCalendar()))return false;
    if(Array.isArray(cal.weekdays)&&cal.weekdays.length&&!cal.weekdays.includes(isoDay))return false;
    if(cal.valid_from&&date<cal.valid_from)return false;
    if(cal.valid_until&&date>cal.valid_until)return false;
    if((cal.exceptions?.excluded_dates||[]).includes(date))return false;
    if(cal.exceptions?.exclude_dec24_31===true&&date.slice(5,7)==="12"&&Number(date.slice(8,10))>=24)return false;
    return true;
  }
  const schoolHolidayRanges=[
    ["2026-02-02","2026-02-03"],["2026-03-23","2026-04-07"],["2026-05-15","2026-05-15"],["2026-05-26","2026-05-26"],["2026-07-02","2026-08-12"],["2026-10-12","2026-10-24"],["2026-12-23","2027-01-09"],
    ["2027-02-01","2027-02-02"],["2027-03-22","2027-04-03"],["2027-05-07","2027-05-07"],["2027-05-18","2027-05-18"],["2027-07-08","2027-08-18"],["2027-10-16","2027-10-30"],["2027-12-23","2028-01-08"],
    ["2028-01-31","2028-02-01"],["2028-04-10","2028-04-22"],["2028-05-26","2028-05-26"],["2028-06-06","2028-06-06"],["2028-07-20","2028-08-30"],["2028-10-02","2028-10-02"],["2028-10-23","2028-11-04"],["2028-12-27","2029-01-06"],
    ["2029-02-01","2029-02-02"],["2029-03-19","2029-04-03"],["2029-04-30","2029-04-30"],["2029-05-11","2029-05-11"],["2029-05-22","2029-05-22"],["2029-07-19","2029-08-29"],["2029-10-04","2029-10-05"],["2029-10-22","2029-11-02"],["2029-12-21","2030-01-05"],
    ["2030-01-31","2030-02-01"],["2030-04-08","2030-04-23"],["2030-05-31","2030-05-31"],["2030-06-11","2030-06-11"],["2030-07-11","2030-08-21"]
  ];
  function serviceNoteRuns(trip){
    const date=dateISO(),day=new Date(date+"T12:00:00").getDay(),weekday=day>=1&&day<=5;
    const holiday=schoolHolidayRanges.some(([from,to])=>date>=from&&date<=to);
    if(trip.service_note_rule==="weekends")return day===0||day===6;
    if(trip.service_note_rule==="school_days")return weekday&&!holiday;
    if(trip.service_note_rule==="school_holidays")return weekday&&holiday;
    return true;
  }
  function tripWindow(trip){
    const start=timeMinutes(trip.scheduled_departure_time);
    let end=timeMinutes(trip.scheduled_arrival_time);
    if(start===null)return null;
    if(end===null)end=start+90;
    if(end<=start)end+=1440;
    return {start,end};
  }
  function dutyFor(trip){
    if(!trip.vehicle_id)return null;
    const win=tripWindow(trip);if(!win)return null;
    const matches=state.duties.filter(d=>d.vehicle_id===trip.vehicle_id&&d.duty_type==="driving"&&d.status!=="cancelled"&&d.start_time&&d.end_time).filter(d=>{
      const start=timeMinutes(isoTime(d.start_time)),end=timeMinutes(isoTime(d.end_time));
      if(start===null||end===null)return false;
      const dateStart=String(d.start_time).slice(0,10),dateEnd=String(d.end_time).slice(0,10);
      if(dateStart!==dateISO()&&dateEnd!==dateISO())return false;
      const endMinute=end<=start?end+1440:end;
      return win.start<endMinute&&win.end>start;
    }).sort((a,b)=>String(a.start_time).localeCompare(String(b.start_time)));
    return matches[0]||null;
  }
  function employeeForDuty(duty){
    return duty?state.employees.find(e=>e.id===duty.employee_id)||null:null;
  }
  function overrideFor(tripId){
    return state.overrides.filter(x=>x.trip_id===tripId).sort((a,b)=>String(b.created_at||"").localeCompare(String(a.created_at||"")))[0]||null;
  }
  function dispositionsFor(tripId){return state.dispositions.filter(x=>x.trip_id===tripId);}
  function isCancelled(trip){
    return trip.status==="cancelled"||overrideFor(trip.id)?.action_type==="cancel"||dispositionsFor(trip.id).some(d=>["cancel","mass_cancel"].includes(d.action_type));
  }
  function dispositionText(items){
    const rows=(Array.isArray(items)?items:items?[items]:[]).filter(d=>d&&d.action_type!=="continue");
    const labels=rows.map(d=>{
      if(d.action_type==="skip_stop")return "HALT ENTFÄLLT: "+(state.stops.find(s=>s.id===d.affected_stop_id)?.name||"Haltestelle");
      if(d.action_type==="short_turn")return "KURZFÜHRUNG BIS: "+(state.stops.find(s=>s.id===d.end_stop_id)?.name||"Endhaltestelle");
      if(d.action_type==="start_change")return "NEUER FAHRTBEGINN AB: "+(state.stops.find(s=>s.id===d.start_stop_id)?.name||"Starthaltestelle");
      if(d.action_type==="detour")return "UMLEITUNG"+(d.replacement_stop_id?" → "+(state.stops.find(s=>s.id===d.replacement_stop_id)?.name||"Ersatzhalt"):"");
      if(d.action_type==="delay")return "VERSPÄTUNG: +"+Number(d.delay_minutes||0)+" Min.";
      if(["cancel","mass_cancel"].includes(d.action_type))return "FAHRT FÄLLT AUS";
      return "BETRIEBSÄNDERUNG";
    });
    return [...new Set(labels)].join(" · ");
  }
  async function fetchPagedTrips(){
    const rows=[];let from=0;
    while(true){
      const {data,error}=await db().from("avg_trips")
        .select("id,line_id,calendar_id,vehicle_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,status,service_note_code,service_note_rule,service_note_text")
        .eq("operator_id",operatorId).order("scheduled_departure_time").order("id").range(from,from+999);
      if(error)throw error;
      rows.push(...(data||[]));if(!data||data.length<1000)break;from+=1000;
    }
    return rows;
  }
  async function load(){
    if(state.loading||!db())return;
    state.loading=true;$("timeline-status").textContent="Daten werden geladen …";say("");
    try{
      const [lines,vehicles,calendars,trips,duties,employees,overrides,settings,dailyAssignments,dispositions,stops]=await Promise.all([
        db().from("avg_lines").select("id,line_number,name,mode,color,status,direction_1_name,direction_2_name").eq("operator_id",operatorId).neq("status","archived").order("line_number"),
        db().from("avg_vehicles").select("id,fleet_number,mode,status").eq("operator_id",operatorId).order("fleet_number"),
        db().from("avg_service_calendars").select("id,name,service_type,weekdays,valid_from,valid_until,exceptions").eq("operator_id",operatorId),
        fetchPagedTrips(),
        db().from("avg_duties").select("id,vehicle_id,employee_id,duty_type,start_time,end_time,status,duty_date").eq("operator_id",operatorId).eq("duty_date",dateISO()).order("start_time"),
        db().from("avg_employees").select("id,first_name,last_name,personnel_number,employment_status").eq("operator_id",operatorId),
        db().from("avg_special_timetable").select("id,trip_id,action_type,status,created_at").eq("operator_id",operatorId).eq("service_date",dateISO()).neq("status","cancelled").order("created_at"),
        db().from("avg_special_timetable_settings").select("base_calendar").eq("operator_id",operatorId).eq("service_date",dateISO()).limit(1),
        db().from("avg_daily_trip_assignments").select("trip_id,vehicle_id,driver_id,status,assignment_source").eq("operator_id",operatorId).eq("service_date",dateISO()).eq("status","active"),
        db().from("avg_trip_dispositions").select("trip_id,action_type,delay_minutes,affected_stop_id,end_stop_id,replacement_stop_id,detour_text,status,updated_at").eq("operator_id",operatorId).eq("status","active").or("service_date.is.null,service_date.eq."+ dateISO()).order("updated_at",{ascending:false}),
        db().from("avg_stops").select("id,name").eq("operator_id",operatorId)
      ]);
      for(const q of [lines,vehicles,calendars,duties,employees,overrides,settings,dailyAssignments,dispositions,stops])if(q.error)throw q.error;
      state.lines=lines.data||[];state.vehicles=vehicles.data||[];state.calendars=calendars.data||[];state.trips=trips;state.duties=duties.data||[];state.employees=employees.data||[];state.overrides=overrides.data||[];state.settings=settings.data?.[0]||null;state.dailyAssignments=dailyAssignments.data||[];state.dispositions=dispositions.data||[];state.stops=stops.data||[];
      $("timeline-status").textContent="Datenbank verbunden";
      $("timeline-day-label").textContent=new Date(dateISO()+"T12:00:00").toLocaleDateString("de-DE",{weekday:"long",day:"2-digit",month:"2-digit",year:"numeric"}).toUpperCase();
      render();
    }catch(error){
      console.error("Grafischer Umlaufplan:",error);
      $("timeline-status").textContent="Ladefehler";
      $("timeline-board").innerHTML='<div class="table-empty">Umlaufplan konnte nicht geladen werden: '+esc(error.message)+'</div>';
    }finally{state.loading=false;}
  }
  function buildTrips(){
    const q=($("timeline-search")?.value||"").trim().toLowerCase();
    const mode=$("timeline-mode")?.value||"all";
    return state.trips.map(t=>{const a=state.dailyAssignments.find(x=>x.trip_id===t.id&&x.status==="active");return a?{...t,vehicle_id:a.vehicle_id||t.vehicle_id,driver_id:a.driver_id||t.driver_id}:t;}).filter(t=>{
      if(!calendarRuns(t)||!serviceNoteRuns(t))return false;
      const line=state.lines.find(x=>x.id===t.line_id);
      const vehicle=state.vehicles.find(x=>x.id===t.vehicle_id);
      if(!line)return false;
      if(mode!=="all"&&line.mode!==mode)return false;
      const win=tripWindow(t);if(!win||win.end<=START_MINUTE||win.start>=END_MINUTE)return false;
      const duty=dutyFor(t),employee=(t.driver_id?state.employees.find(e=>e.id===t.driver_id):null)||employeeForDuty(duty);
      const searchable=[line.line_number,line.name,t.trip_number,fleetLabel(vehicle),employee?.first_name,employee?.last_name].join(" ").toLowerCase();
      return !q||searchable.includes(q);
    }).map(t=>{
      const line=state.lines.find(x=>x.id===t.line_id),vehicle=state.vehicles.find(x=>x.id===t.vehicle_id);
      const duty=dutyFor(t),employee=(t.driver_id?state.employees.find(e=>e.id===t.driver_id):null)||employeeForDuty(duty),win=tripWindow(t);
      const tripDispositions=dispositionsFor(t.id);return {...t,line,vehicle,duty,employee,win,dispositions:tripDispositions,disposition:tripDispositions[0]||null,cancelled:isCancelled(t)};
    });
  }
  function groupingKey(t,group){
    if(group==="line")return t.line?.id||"none";
    if(group==="driver")return t.employee?.id||"unassigned-driver";
    return t.vehicle?.id||"unassigned-vehicle";
  }
  function groupingLabel(t,group){
    if(group==="line")return "Linie "+(t.line?.line_number||"—")+" · "+(t.line?.name||"");
    if(group==="driver")return t.employee?t.employee.first_name+" "+t.employee.last_name:"Nicht zugewiesener Fahrer";
    return fleetLabel(t.vehicle);
  }
  function render(){
    const group=$("timeline-group")?.value||"vehicle";
    const trips=buildTrips();
    const lanes=new Map();
    trips.forEach(t=>{
      const key=groupingKey(t,group);
      if(!lanes.has(key))lanes.set(key,{key,label:groupingLabel(t,group),trips:[],sort:group==="line"?String(t.line?.line_number||""):group==="driver"?String(t.employee?.last_name||"zzz"):String(t.vehicle?.fleet_number||"999999")});
      lanes.get(key).trips.push(t);
    });
    if(group==="vehicle"){
      state.vehicles.filter(v=>($("timeline-mode")?.value||"all")==="all"||v.mode===$("timeline-mode").value).forEach(v=>{
        if(!lanes.has(v.id))lanes.set(v.id,{key:v.id,label:fleetLabel(v),trips:[],sort:String(v.fleet_number||"999999")});
      });
    }else if(group==="line"){
      state.lines.filter(line=>($("timeline-mode")?.value||"all")==="all"||line.mode===$("timeline-mode").value).forEach(line=>{
        if(!lanes.has(line.id))lanes.set(line.id,{key:line.id,label:"Linie "+line.line_number+" · "+(line.name||""),trips:[],sort:String(line.line_number||"")});
      });
    }else if(group==="driver"){
      state.employees.filter(e=>e.employment_status==="active"&&(e.qualifications||[]).some(q=>["bus_driver","tram_driver"].includes(q))).forEach(e=>{
        if(!lanes.has(e.id))lanes.set(e.id,{key:e.id,label:e.first_name+" "+e.last_name,trips:[],sort:String(e.last_name||"zzz")});
      });
    }
    const rows=[...lanes.values()].sort((a,b)=>a.sort.localeCompare(b.sort,"de",{numeric:true}));
    rows.forEach(row=>row.trips.sort((a,b)=>a.win.start-b.win.start));
    const cancelled=trips.filter(t=>t.cancelled).length;
    const vehicleCount=new Set(trips.filter(t=>t.vehicle).map(t=>t.vehicle.id)).size;
    const driverCount=new Set(trips.filter(t=>t.employee).map(t=>t.employee.id)).size;
    $("timeline-trip-count").textContent=trips.length.toLocaleString("de-DE");
    $("timeline-vehicle-count").textContent=vehicleCount.toLocaleString("de-DE");
    $("timeline-driver-count").textContent=driverCount.toLocaleString("de-DE");
    $("timeline-cancel-count").textContent=cancelled.toLocaleString("de-DE");
    const width=(END_MINUTE-START_MINUTE)/60*HOUR_WIDTH;
    const ticks=Array.from({length:21},(_,i)=>{
      const minute=START_MINUTE+i*60;
      return '<span class="timeline-tick" style="left:'+(i*HOUR_WIDTH)+'px">'+(minute===1440?"24:00":String(Math.floor(minute/60)).padStart(2,"0")+":00")+'</span>';
    }).join("");
    const head='<div class="timeline-axis"><div class="timeline-lane-label">Einsatz / Zuordnung</div><div class="timeline-axis-track" style="width:'+width+'px">'+ticks+'</div></div>';
    const laneHtml=rows.map(row=>{
      const bars=row.trips.map(t=>{
        const start=Math.max(START_MINUTE,t.win.start),end=Math.min(END_MINUTE,t.win.end);
        const left=(start-START_MINUTE)/60*HOUR_WIDTH;
        const barWidth=Math.max(26,(end-start)/60*HOUR_WIDTH);
        const color=/^#[0-9a-f]{6}$/i.test(t.line.color||"")?t.line.color:"#416b98";
        const missing=!t.vehicle||!t.employee;
        const classes=["timeline-trip",t.cancelled?"cancelled":"",missing?"unassigned":""].filter(Boolean).join(" ");
        const impact=dispositionText(t.dispositions);
        const details="Linie "+t.line.line_number+" · Fahrt "+(t.trip_number||"—")+" · "+timeLabel(t.scheduled_departure_time)+"–"+timeLabel(t.scheduled_arrival_time)+" · "+fleetLabel(t.vehicle)+" · "+(t.employee?t.employee.first_name+" "+t.employee.last_name:"Fahrer offen")+(impact?" · "+impact:"");
        const action=t.cancelled?'<button type="button" class="timeline-restore" data-restore-trip="'+t.id+'" title="Fahrt wieder einsetzen" aria-label="Fahrt wieder einsetzen">↺</button>':'<button type="button" class="timeline-cancel" data-cancel-trip="'+t.id+'" title="'+(state.confirmingTrip===t.id?"Ausfall bestätigen":"Ausfall eintragen")+'" aria-label="'+(state.confirmingTrip===t.id?"Ausfall bestätigen":"Ausfall eintragen")+'">'+(state.confirmingTrip===t.id?"✓":"×")+'</button>';
        return '<div class="'+classes+(impact? " operational-change":"")+'" style="left:'+left+'px;width:'+barWidth+'px;--trip-color:'+esc(color)+'" title="'+esc(details)+'"><strong>'+esc(t.line.line_number)+' · '+esc(t.trip_number||"Fahrt")+'</strong><span>'+timeLabel(t.scheduled_departure_time)+'–'+timeLabel(t.scheduled_arrival_time)+'</span>'+(impact?'<small class="timeline-impact-label">'+esc(impact)+'</small>':"")+action+'</div>';
      }).join("");
      const meta=group==="line"?row.trips.length+" Fahrten":group==="driver"?row.trips.length+" Fahrten · "+(row.trips[0]?.vehicle?fleetLabel(row.trips[0].vehicle):"Fahrzeug offen"):row.trips.length+" Fahrten";
      return '<div class="timeline-lane"><div class="timeline-lane-label"><strong>'+esc(row.label)+'</strong><small>'+esc(meta)+'</small></div><div class="timeline-lane-track" style="width:'+width+'px"><div class="timeline-hour-grid">'+Array.from({length:21},(_,i)=>'<i style="left:'+(i*HOUR_WIDTH)+'px"></i>').join("")+'</div>'+bars+'</div></div>';
    }).join("");
    $("timeline-board").innerHTML=rows.length?'<div class="timeline-scroll">'+head+laneHtml+'</div>':'<div class="table-empty">Für diesen Betriebstag und die gewählte Filterung wurden keine Fahrten gefunden.</div>';
    $("timeline-board").querySelectorAll("[data-cancel-trip]").forEach(button=>button.addEventListener("click",()=>cancelTrip(button.dataset.cancelTrip)));
    $("timeline-board").querySelectorAll("[data-restore-trip]").forEach(button=>button.addEventListener("click",()=>restoreTrip(button.dataset.restoreTrip)));
    renderOperationalChanges(trips);
  }
  function renderOperationalChanges(trips){
    let host=$("timeline-operational-changes");
    if(!host){host=document.createElement("section");host.id="timeline-operational-changes";host.className="panel timeline-operational-changes";$("timeline-board").insertAdjacentElement("afterend",host);}
    const changed=trips.filter(t=>t.disposition&&t.disposition.action_type!=="continue").sort((a,b)=>a.win.start-b.win.start);
    host.innerHTML='<div class="panel-heading"><div><h2>Betriebliche Änderungen im Umlauf</h2><p>Aktive Dispositionen für den ausgewählten Betriebstag</p></div><span class="panel-tag">'+changed.length+' ÄNDERUNGEN</span></div>'+(changed.length?'<div class="table-wrap"><table class="vehicle-table"><thead><tr><th>Linie / Fahrt</th><th>Zeit</th><th>Fahrzeug</th><th>Betriebliche Maßnahme</th><th>Nicht angefahrene Haltestelle</th></tr></thead><tbody>'+changed.map(t=>{const d=t.disposition;const skipped=d.action_type==="skip_stop"?(state.stops.find(s=>s.id===d.affected_stop_id)?.name||"Haltestelle"):d.action_type==="short_turn"?"Ab "+(state.stops.find(s=>s.id===d.end_stop_id)?.name||"neuer Endhaltestelle"):d.action_type==="detour"?(state.stops.find(s=>s.id===d.affected_stop_id)?.name||"Umleitungsstrecke"):"—";return '<tr><td><strong>'+esc(t.line.line_number)+'</strong> · '+esc(t.trip_number||"Fahrt")+'</td><td>'+timeLabel(t.scheduled_departure_time)+'–'+timeLabel(t.scheduled_arrival_time)+'</td><td>'+esc(fleetLabel(t.vehicle))+'</td><td>'+esc(dispositionText(d))+'</td><td>'+esc(skipped)+'</td></tr>';}).join("")+'</tbody></table></div>':'<p class="control-footnote">Keine aktiven betrieblichen Änderungen für diesen Tag.</p>');
  }
  async function cancelTrip(id){
    if(state.confirmingTrip!==id){state.confirmingTrip=id;say("Bitte den Ausfall durch einen zweiten Klick auf „Ausfall bestätigen“ bestätigen.");render();return;}
    const trip=state.trips.find(t=>t.id===id);if(!trip)return;
    const existing=overrideFor(id);
    if(existing?.action_type==="cancel"){say("Für diese Fahrt ist bereits ein Ausfall eingetragen.",true);return;}
    const {data,error}=await db().from("avg_special_timetable").insert({
      operator_id:operatorId,service_date:dateISO(),line_id:trip.line_id,trip_id:trip.id,
      action_type:"cancel",direction:trip.direction,title:"Fahrt fällt an diesem Tag aus",status:"planned"
    }).select().single();
    if(error){say("Ausfall konnte nicht gespeichert werden: "+error.message,true);return;}
    state.overrides.push(data);state.confirmingTrip="";say("Ausfall für "+timeLabel(trip.scheduled_departure_time)+" gespeichert. Der Grundfahrplan bleibt unverändert.");render();
  }
  async function restoreTrip(id){
    const entry=overrideFor(id);
    if(!entry||entry.action_type!=="cancel"){say("Für diese Fahrt wurde kein datumsbezogener Ausfall gefunden.",true);return;}
    const {error}=await db().from("avg_special_timetable").delete().eq("id",entry.id);
    if(error){say("Fahrt konnte nicht wieder eingesetzt werden: "+error.message,true);return;}
    state.overrides=state.overrides.filter(x=>x.id!==entry.id);state.confirmingTrip="";say("Fahrt wurde für diesen Betriebstag wieder eingesetzt.");render();
  }
  function init(){
    if(!$("view-timeline"))return;
    const operating=$("operating-date")?.textContent||"24.12.2026";
    const parts=operating.split(".");
    $("timeline-date").value=parts.length===3?parts[2]+"-"+parts[1]+"-"+parts[0]:new Date().toLocaleDateString("en-CA");
    $("timeline-date").addEventListener("change",load);
    ["timeline-calendar","timeline-group","timeline-mode","timeline-search"].forEach(id=>$(id).addEventListener(id==="timeline-search"?"input":"change",render));
    $("timeline-refresh").addEventListener("click",load);
    window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="timeline"&&!$("timeline-board").dataset.loaded){$("timeline-board").dataset.loaded="yes";load();}});
    window.addEventListener("avg:service-day-changed",load);
    state.assignmentChannel=db().channel("avg-timeline-assignments").on("postgres_changes",{event:"*",schema:"public",table:"avg_daily_trip_assignments",filter:"operator_id=eq."+operatorId},()=>{if($("view-timeline")?.classList.contains("active"))load();}).on("postgres_changes",{event:"*",schema:"public",table:"avg_trip_dispositions",filter:"operator_id=eq."+operatorId},()=>{if($("view-timeline")?.classList.contains("active"))load();}).subscribe();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
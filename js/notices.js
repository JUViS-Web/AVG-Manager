(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = {stops:[],notices:[],channel:null,departures:[],lines:[],trips:[],calendars:[],operatingCalendarIds:new Set(),dispositions:[],specialOverrides:[],specialSettings:null,specialChannel:null,predictionChannel:null,predictions:[],endStopSequences:new Map(),startStopSequences:new Map(),loading:false,loaded:false,dataLoading:false};
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const stopName = id => state.stops.find(s=>s.id===id)?.name || "Alle Haltestellen";
  const statusLabel = {draft:"Entwurf",published:"Veröffentlicht",expired:"Abgelaufen"};
  const severityLabel = {info:"Information",warning:"Warnhinweis",critical:"Dringender Hinweis"};
  function feedback(message,error=false){const el=$("passenger-notice-feedback");if(el){el.textContent=message;el.className=error?"feedback-error":"";}}
  function fillStops(){
    const board=$("passenger-board-stop");
    const html='<option value="">Alle Haltestellen</option>'+state.stops.map(s=>'<option value="'+s.id+'">'+safe(s.name)+(s.public_code?' · '+safe(s.public_code):"")+'</option>').join("");
    $("passenger-notice-stop").innerHTML=html;
    board.innerHTML=state.stops.map(s=>'<option value="'+s.id+'">'+safe(s.name)+(s.public_code?' · '+safe(s.public_code):"")+'</option>').join("");
    if(state.stops.length)board.value=state.stops[0].id;
  }
  function simulationClock(){return $("simulation-clock")?.textContent||"05:00:00";}
  function simulationDate(){return $("operating-date")?.textContent||"22.12.2026";}
  function preview(){
    // Fahrgastinformationen gelten nach Echtzeit-Zeitstempeln. Das Simulationsdatum
    // des Demo-Fahrplans darf aktuelle Hinweise nicht versehentlich ausblenden.
    const realNow=new Date();
    const active=state.notices.filter(n=>n.status==="published"&&!/^Verspätungsprognose\s*·/i.test(n.title||"")&&(!n.valid_until||new Date(n.valid_until)>realNow)&&(!n.valid_from||new Date(n.valid_from)<=realNow));
    const screen=$("passenger-board-screen");
    const now=simulationClock().slice(0,5);
    $("passenger-board-clock").textContent=now;
    const stopId=$("passenger-board-stop")?.value||"";
    const stop=state.stops.find(s=>s.id===stopId);
    const rawDate=simulationDate().split(".");
    const date=rawDate.length===3?new Date(Number(rawDate[2]),Number(rawDate[1])-1,Number(rawDate[0])):new Date();
    const day=date.getDay(),dayType=state.specialSettings?.base_calendar||(day===0?"sunday_holiday":day===6?"saturday":"weekday");
    const serviceDateKey=[date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
    const isoDay=((day+6)%7)+1;
    const calendarIds=state.operatingCalendarIds;
    const holidayRanges=[["2026-12-23","2027-01-09"],["2027-02-01","2027-02-02"],["2027-03-22","2027-04-03"],["2027-07-08","2027-08-18"],["2027-10-16","2027-10-30"],["2027-12-23","2028-01-08"]];
    const dateIso=serviceDateKey;
    const isSchoolHoliday=holidayRanges.some(([from,to])=>dateIso>=from&&dateIso<=to);
    const tripIsScheduledToday=trip=>{
      const line=state.lines.find(x=>x.id===trip.line_id);
      if(!line||line.status!=="active"||!calendarIds.has(trip.calendar_id))return false;
      if(trip.service_note_rule==="weekends"&&day!==0&&day!==6)return false;
      if(trip.service_note_rule==="school_days"&&(!(day>=1&&day<=5)||isSchoolHoliday))return false;
      if(trip.service_note_rule==="school_holidays"&&(!(day>=1&&day<=5)||!isSchoolHoliday))return false;
      return true;
    };
    const latestOverrides=new Map();state.specialOverrides.forEach(x=>{if(!x.trip_id)return;const old=latestOverrides.get(x.trip_id);if(!old||String(x.created_at||"")>String(old.created_at||""))latestOverrides.set(x.trip_id,x)});
    const rows=state.departures.map(d=>{
      const tripDecisions=state.dispositions.filter(x=>x.trip_id===d.trip?.id);
      const decision=tripDecisions.find(x=>!["delay","skip_stop"].includes(x.action_type))||tripDecisions.find(x=>x.action_type==="skip_stop")||tripDecisions[0];
      const prediction=state.predictions.find(x=>x.trip_id===d.trip?.id&&x.status==="active"&&x.passenger_info_status==="published");
      const delayMinutes=Math.max(Number(prediction?.predicted_delay_minutes||0),...tripDecisions.filter(x=>x.action_type==="delay"||x.action_type==="detour").map(x=>Number(x.delay_minutes||0)));
      const parts=String(d.departure||"00:00").split(":").map(Number);
      const minutes=(parts[0]||0)*60+(parts[1]||0)+delayMinutes;
      const delayColor=delayMinutes>5?"red":delayMinutes>3?"orange":delayMinutes>1?"yellow":"green";
      return {...d,decision,prediction,delayMinutes,delayColor,displayMinutes:minutes,displayTime:String(Math.floor((minutes%1440)/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0")};
    }).filter(d=>d.stop_id===stopId&&d.trip&&d.displayTime>=now)
      .sort((a,b)=>a.displayMinutes-b.displayMinutes);
    $("passenger-board-departures").innerHTML=rows.length?rows.map(d=>{
      const line=state.lines.find(l=>l.id===d.trip.line_id);
      const destination=d.trip.direction===2?(line?.direction_2_name||"Endhaltestelle"):(line?.direction_1_name||"Endhaltestelle");
      const time=d.displayTime;
      const note=d.trip.service_note_code?'<small class="station-trip-note">'+safe(d.trip.service_note_code)+'</small>':"";
      const tripDecisions=state.dispositions.filter(x=>x.trip_id===d.trip.id);
      const decision=tripDecisions.find(x=>!["delay","skip_stop"].includes(x.action_type))||tripDecisions.find(x=>x.action_type==="skip_stop")||tripDecisions[0];
      const endSequence=decision?.action_type==="short_turn"?state.endStopSequences.get(d.trip.id+":"+decision.end_stop_id):null;
      const startSequence=decision?.action_type==="start_change"?state.startStopSequences.get(d.trip.id+":"+decision.start_stop_id):null;
      const beforeStart=startSequence!=null&&d.stop_sequence<startSequence;
      const atNewStart=startSequence!=null&&d.stop_sequence===startSequence;
      const beyondEnd=endSequence!=null&&d.stop_sequence>endSequence;
      const atEnd=endSequence!=null&&d.stop_sequence===endSequence;
      const specialCancelled=latestOverrides.get(d.trip.id)?.action_type==="cancel";
      const cancelled=specialCancelled||d.trip.status==="cancelled"||["cancel","mass_cancel"].includes(decision?.action_type)||beyondEnd||beforeStart;
      const skipDecisions=tripDecisions.filter(x=>x.action_type==="skip_stop"&&x.affected_stop_id);
      const skippedStopNames=[...new Set(skipDecisions.map(x=>stopName(x.affected_stop_id)))];
      const skipped=skipDecisions.some(x=>x.affected_stop_id===stopId)||(decision?.action_type==="detour"&&decision.affected_stop_id===stopId);
      const skipNotice=skipDecisions.some(x=>x.affected_stop_id!==stopId);
      const replacement=decision?.action_type==="detour"&&decision.replacement_stop_id===stopId;
      const delay=d.delayMinutes>0?'<small class="station-trip-note station-delay-badge '+d.delayColor+'">+'+safe(d.delayMinutes)+' MIN</small>':null;
      const stateLabel=cancelled?'<small class="station-trip-note station-trip-cancelled">'+(specialCancelled?"FÄLLT HEUTE AUS · SONDERFAHRPLAN":beyondEnd?"FÄHRT NICHT BIS HIER":beforeStart?"STARTET ERST AB "+stopName(decision?.start_stop_id).toLocaleUpperCase("de-DE"):decision?.action_type==="cancel"?"FAHRT ABGEBROCHEN":"FÄLLT AUS")+'</small>':skipped?'<small class="station-trip-note station-trip-skip">HALT ENTFÄLLT</small>':skipNotice?'<small class="station-trip-note station-trip-skip">UMLEITUNG · OHNE HALT IN '+safe(skippedStopNames.join(", ").toLocaleUpperCase("de-DE"))+'</small>':replacement?'<small class="station-trip-note">ERSATZHALT</small>':atNewStart?'<small class="station-trip-note">NEUER START</small>':atEnd?'<small class="station-trip-note">ENDHALT</small>':delay&&decision?.action_type==="detour"?'<small class="station-trip-note">UMLEITUNG · +'+safe(d.delayMinutes)+' MIN</small>':delay?delay:decision?.action_type==="detour"?'<small class="station-trip-note">UMLEITUNG</small>':decision?.action_type==="short_turn"?'<small class="station-trip-note">KURZFÜHRUNG</small>':note;
      return '<div class="station-departure-row'+(cancelled?' cancelled':'')+'"><strong class="station-line-number">'+safe(line?.line_number||"—")+'</strong><span class="station-destination">'+safe(destination)+'</span><span class="station-departure-time">'+safe(time)+'</span>'+stateLabel+'</div>';
    }).join(""):'<div class="station-empty">Derzeit keine weiteren Abfahrten angezeigt.</div>';
    const notice=active.find(n=>!n.stop_id||n.stop_id===stopId);
    const alert=$("passenger-board-alert");
    const alertText=notice?(notice.title+" – "+notice.content):"Bitte beachten Sie die Hinweise an der Haltestelle.";
    const marquee=alertText.length>68;
    const alertClass="station-alert"+(notice&&notice.severity!=="info"?" "+notice.severity:"")+(marquee?" station-alert-marquee":"");
    if(alert.className!==alertClass)alert.className=alertClass;
    // Die Vorschau läuft jede Sekunde. Den Lauftext nur neu aufbauen,
    // wenn sich der Meldungsinhalt wirklich geändert hat – sonst startet
    // die CSS-Animation ständig von vorn.
    if(alert.dataset.alertText!==alertText){
      alert.dataset.alertText=alertText;
      alert.innerHTML=marquee
        ? '<div class="station-alert-track"><span>'+safe(alertText)+'</span><span aria-hidden="true">'+safe(alertText)+'</span></div>'
        : safe(alertText);
      if(marquee){
        const textWidth=alert.querySelector(".station-alert-track span")?.getBoundingClientRect().width||0;
        const duration=Math.max(12,textWidth/55);
        alert.style.setProperty("--ticker-duration",duration.toFixed(2)+"s");
      }else alert.style.removeProperty("--ticker-duration");
    }
    const top=$("passenger-board-stop-label");
    if(top)top.querySelector("select").setAttribute("aria-label",stop?.name||"Haltestelle auswählen");
  }
  async function fetchAllRows(buildQuery){
    const all=[];
    const pageSize=1000;
    for(let from=0;;from+=pageSize){
      const {data,error}=await buildQuery().range(from,from+pageSize-1);
      if(error)throw error;
      const page=data||[];
      all.push(...page);
      if(page.length<pageSize)break;
    }
    return all;
  }
  async function loadDepartures(){
    const stopId=$("passenger-board-stop")?.value;
    if(!stopId){state.departures=[];preview();return;}
    const dateParts=simulationDate().split(".");const serviceDate=dateParts.length===3?dateParts[2]+"-"+dateParts[1].padStart(2,"0")+"-"+dateParts[0].padStart(2,"0"):new Date().toISOString().slice(0,10);
    const [times,trips,lines,calendars,specialOverrides,specialSettings]=await Promise.all([
      fetchAllRows(()=>db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence,scheduled_departure_time").eq("stop_id",stopId).not("scheduled_departure_time","is",null).order("trip_id").order("stop_sequence")),
      fetchAllRows(()=>db().from("avg_trips").select("id,line_id,direction,trip_number,status,calendar_id,service_note_code,service_note_rule,scheduled_departure_time").eq("operator_id",operatorId).order("id")),
      db().from("avg_lines").select("id,line_number,status,direction_1_name,direction_2_name").eq("operator_id",operatorId),
      db().from("avg_service_calendars").select("id,service_type,weekdays,valid_from,valid_until,exceptions").eq("operator_id",operatorId),
      db().from("avg_special_timetable").select("id,trip_id,action_type,status,created_at").eq("operator_id",operatorId).eq("service_date",serviceDate).neq("status","cancelled").order("created_at"),
      db().from("avg_special_timetable_settings").select("base_calendar").eq("operator_id",operatorId).eq("service_date",serviceDate).limit(1)
    ]);
    for(const result of [lines,calendars,specialOverrides,specialSettings])if(result.error)throw result.error;
    state.trips=trips;state.lines=lines.data||[];state.calendars=calendars.data||[];state.specialOverrides=specialOverrides.data||[];state.specialSettings=specialSettings.data?.[0]||null;
    // Die Tagesgültigkeit wird zentral durch dieselbe Datenbankfunktion geprüft
    // wie in Disposition und Betriebslogik.
    const calendarChecks=await Promise.all(state.calendars.map(async calendar=>{
      const {data,error}=await db().rpc("avg_calendar_operates_on",{p_calendar_id:calendar.id,p_service_date:serviceDate});
      if(error)throw error;
      return data===true?calendar.id:null;
    }));
    state.operatingCalendarIds=new Set(calendarChecks.filter(Boolean));
    const tripMap=new Map(state.trips.map(t=>[t.id,t]));
    state.departures=times.filter(t=>tripMap.has(t.trip_id)&&tripIsScheduledToday(tripMap.get(t.trip_id))).map(t=>({...t,departure:String(t.scheduled_departure_time||"").slice(0,5),trip:tripMap.get(t.trip_id)}));
    const {data:dispositions,error:dispositionError}=await db().from("avg_trip_dispositions").select("trip_id,action_type,delay_minutes,affected_stop_id,start_stop_id,end_stop_id,replacement_stop_id,detour_text,passenger_text,accessibility_text").eq("operator_id",operatorId).eq("status","active").or("service_date.is.null,service_date.eq."+ serviceDate).order("updated_at",{ascending:false});
    if(dispositionError)throw dispositionError;
    state.dispositions=dispositions||[];
    const {data:predictions,error:predictionError}=await db().from("avg_delay_predictions").select("trip_id,predicted_delay_minutes,status,passenger_info_status").eq("operator_id",operatorId).eq("service_date",serviceDate).eq("status","active").eq("passenger_info_status","published").gt("predicted_delay_minutes",0);
    if(predictionError)throw predictionError;
    state.predictions=predictions||[];
    const endTripIds=[...new Set(state.dispositions.filter(x=>x.action_type==="short_turn"&&x.end_stop_id).map(x=>x.trip_id))];
    state.endStopSequences=new Map();
    if(endTripIds.length){
      const {data:endRows,error:endError}=await db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence").in("trip_id",endTripIds);
      if(endError)throw endError;
      (endRows||[]).forEach(row=>state.endStopSequences.set(row.trip_id+":"+row.stop_id,row.stop_sequence));
    }
    const startTripIds=[...new Set(state.dispositions.filter(x=>x.action_type==="start_change"&&x.start_stop_id).map(x=>x.trip_id))];
    state.startStopSequences=new Map();
    if(startTripIds.length){const {data:startRows,error:startError}=await db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence").in("trip_id",startTripIds);if(startError)throw startError;(startRows||[]).forEach(row=>state.startStopSequences.set(row.trip_id+":"+row.stop_id,row.stop_sequence));}
    const detours=state.dispositions.filter(x=>x.action_type==="detour"&&x.replacement_stop_id===stopId&&x.affected_stop_id);
    const detourTripIds=[...new Set(detours.map(x=>x.trip_id))];
    if(detourTripIds.length){
      const {data:oldStops,error:oldStopsError}=await db().from("avg_trip_stops").select("trip_id,stop_id,stop_sequence,scheduled_departure_time").in("trip_id",detourTripIds);
      if(oldStopsError)throw oldStopsError;
      const existing=new Set(state.departures.map(x=>x.trip_id));
      detours.forEach(d=>{
        if(existing.has(d.trip_id))return;
        const old=oldStops.find(x=>x.trip_id===d.trip_id&&x.stop_id===d.affected_stop_id);
        const trip=tripMap.get(d.trip_id);
        if(old&&trip&&tripIsScheduledToday(trip))state.departures.push({...old,stop_id:stopId,departure:String(old.scheduled_departure_time||"").slice(0,5),trip});
      });
    }
    preview();
  }
    function render(){
    const list=$("passenger-notice-list");
    if(!state.notices.length){list.innerHTML='<div class="table-empty">Noch keine Fahrgastinformationen angelegt.</div>';preview();return;}
    list.innerHTML=state.notices.map(n=>{
      const until=n.valid_until?' · bis '+new Date(n.valid_until).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
      return '<article class="passenger-notice-item"><div><strong>'+safe(n.title)+'</strong><span class="passenger-notice-status '+safe(n.status)+'">'+safe(statusLabel[n.status]||n.status)+'</span></div><small>'+safe(stopName(n.stop_id))+' · '+safe(severityLabel[n.severity]||n.severity)+until+'</small><p>'+safe(n.content)+'</p><div class="passenger-notice-actions"><button type="button" data-notice-edit="'+n.id+'">Bearbeiten</button>'+(n.status==="published"?'<button type="button" data-notice-expire="'+n.id+'">Zurückziehen</button>':'<button type="button" data-notice-publish="'+n.id+'">Veröffentlichen</button>')+'<button type="button" data-notice-delete="'+n.id+'">Löschen</button></div></article>';
    }).join("");
    list.querySelectorAll("[data-notice-edit]").forEach(b=>b.addEventListener("click",()=>editNotice(b.dataset.noticeEdit)));
    list.querySelectorAll("[data-notice-publish]").forEach(b=>b.addEventListener("click",()=>setStatus(b.dataset.noticePublish,"published")));
    list.querySelectorAll("[data-notice-expire]").forEach(b=>b.addEventListener("click",()=>setStatus(b.dataset.noticeExpire,"expired")));
    list.querySelectorAll("[data-notice-delete]").forEach(b=>b.addEventListener("click",()=>deleteNotice(b.dataset.noticeDelete)));
    preview();
  }
  function editNotice(id){
    const n=state.notices.find(x=>x.id===id);if(!n)return;
    const f=$("passenger-notice-form");f.elements.id.value=n.id;f.elements.stop_id.value=n.stop_id||"";f.elements.title.value=n.title;f.elements.content.value=n.content;f.elements.severity.value=n.severity;
    f.elements.valid_until.value=n.valid_until?new Date(n.valid_until).toISOString().slice(0,16):"";
    f.querySelector('button[type="submit"]').textContent="Änderungen speichern";
    feedback("Hinweis wird bearbeitet.");
  }
  function resetForm(){
    const f=$("passenger-notice-form");f.reset();f.elements.id.value="";f.querySelector('button[type="submit"]').textContent="Veröffentlichen";feedback("");
  }
  async function saveNotice(event){
    event.preventDefault();const f=event.currentTarget,fd=new FormData(f);
    const id=String(fd.get("id")||"");
    const payload={operator_id:operatorId,stop_id:String(fd.get("stop_id")||"")||null,title:String(fd.get("title")||"").trim(),content:String(fd.get("content")||"").trim(),severity:String(fd.get("severity")||"info"),status:"published",valid_from:new Date().toISOString(),valid_until:fd.get("valid_until")?new Date(String(fd.get("valid_until"))).toISOString():null,updated_at:new Date().toISOString()};
    if(!payload.title||!payload.content){feedback("Bitte Überschrift und Hinweistext ausfüllen.",true);return;}
    const button=f.querySelector('button[type="submit"]');button.disabled=true;
    const result=id?await db().from("avg_passenger_notices").update(payload).eq("id",id).select().single():await db().from("avg_passenger_notices").insert(payload).select().single();
    button.disabled=false;
    if(result.error){feedback("Hinweis konnte nicht gespeichert werden: "+result.error.message,true);return;}
    const index=state.notices.findIndex(n=>n.id===result.data.id);if(index>=0)state.notices[index]=result.data;else state.notices.unshift(result.data);
    resetForm();render();feedback("Fahrgastinformation wurde veröffentlicht.");
  }
  async function setStatus(id,status){
    const {data,error}=await db().from("avg_passenger_notices").update({status,updated_at:new Date().toISOString()}).eq("id",id).select().single();
    if(error){feedback("Status konnte nicht geändert werden: "+error.message,true);return;}
    const i=state.notices.findIndex(n=>n.id===id);if(i>=0)state.notices[i]=data;render();
  }
  async function deleteNotice(id){
    const {error}=await db().from("avg_passenger_notices").delete().eq("id",id);
    if(error){feedback("Hinweis konnte nicht gelöscht werden: "+error.message,true);return;}
    state.notices=state.notices.filter(n=>n.id!==id);render();feedback("Hinweis gelöscht.");
  }
  async function load(){
    if(!db()||state.loading||state.loaded)return;
    state.loading=true;
    try{
      const [stops,notices]=await Promise.all([
        db().from("avg_stops").select("id,name,public_code").eq("operator_id",operatorId).order("name"),
        db().from("avg_passenger_notices").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false})
      ]);
      if(stops.error||notices.error)throw stops.error||notices.error;
      state.stops=stops.data||[];state.notices=notices.data||[];fillStops();render();state.loaded=true;
      if(!state.channel){
        state.channel=db().channel("avg-passenger-notices")
          .on("postgres_changes",{event:"*",schema:"public",table:"avg_passenger_notices",filter:"operator_id=eq."+operatorId},()=>{loadDataOnly().catch(error=>console.warn("Fahrgastanzeige aktualisieren:",error.message));})
          .subscribe();
      }
      if(!state.predictionChannel){
        state.predictionChannel=db().channel("avg-passenger-delay-predictions")
          .on("postgres_changes",{event:"*",schema:"public",table:"avg_delay_predictions",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadDepartures().catch(error=>console.warn("Verspätungsanzeige aktualisieren:",error.message));})
          .subscribe();
      }
      if(!state.specialChannel){
        state.specialChannel=db().channel("avg-passenger-special-timetable")
          .on("postgres_changes",{event:"*",schema:"public",table:"avg_special_timetable",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadDepartures().catch(error=>console.warn("Sonderfahrplan aktualisieren:",error.message));})
          .on("postgres_changes",{event:"*",schema:"public",table:"avg_special_timetable_settings",filter:"operator_id=eq."+operatorId},()=>{if($("view-control")?.classList.contains("active"))loadDepartures().catch(error=>console.warn("Betriebstag aktualisieren:",error.message));})
          .subscribe();
      }
      // Die Fahrgasttafel darf das Laden der Verwaltungsoberfläche nicht blockieren.
      if($("view-control")?.classList.contains("active"))loadDepartures().catch(error=>console.warn("Abfahrten konnten nicht geladen werden:",error.message));
    }catch(error){feedback("Fahrgastinformationen konnten nicht geladen werden: "+error.message,true);}
    finally{state.loading=false;}
  }
  async function loadDataOnly(){
    if(state.dataLoading)return;state.dataLoading=true;
    try{const {data,error}=await db().from("avg_passenger_notices").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false});
      if(error)throw error;state.notices=data||[];render();
    }catch(error){feedback(error.message,true);}finally{state.dataLoading=false;}
  }
  function init(){
    if(!db())return;
    $("passenger-notice-form").addEventListener("submit",saveNotice);
    $("passenger-notice-reset").addEventListener("click",resetForm);
    $("passenger-board-stop").addEventListener("change",()=>loadDepartures().catch(error=>console.warn("Haltestellenanzeige:",error.message)));
    window.addEventListener("avg:service-day-changed",()=>loadDepartures().catch(error=>console.warn("Fahrplan aktualisieren:",error.message)));
    window.setInterval(preview,1000);
    window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="control")load();});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
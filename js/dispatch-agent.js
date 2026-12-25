(() => {
  "use strict";
  const $=id=>document.getElementById(id), db=()=>window.avgSupabase;
  const operatorId="c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const state={decisions:[],assignments:[],trips:[],lines:[],vehicles:[],employees:[],loading:false};
  const dateText=()=>{const raw=$("operating-date")?.textContent||"";const p=raw.split(".");return p.length===3?p[2]+"-"+p[1]+"-"+p[0]:new Date().toISOString().slice(0,10);};
  const setStatus=(s,bad=false)=>{const el=$("agent-status");if(el){el.textContent=s;el.className=bad?"feedback-error":"";}};
  const fleetNo=id=>{const v=state.vehicles.find(x=>x.id===id);return v?(v.mode==="tram"?"Tram ":"Bus ")+String(v.fleet_number).padStart(3,"0"):"—";};
  const employeeName=id=>{const e=state.employees.find(x=>x.id===id);return e?e.first_name+" "+e.last_name:"—";};
  const lineNo=id=>state.lines.find(x=>x.id===id)?.line_number||"—";
  async function load(){
    if(state.loading||!db())return;state.loading=true;
    try{
      const day=$("agent-service-date")?.value||dateText();
      const [d,a,t,l,v,e]=await Promise.all([
        db().from("avg_dispatch_decisions").select("*").eq("operator_id",operatorId).eq("service_date",day).order("created_at",{ascending:false}).limit(300),
        db().from("avg_daily_trip_assignments").select("*").eq("operator_id",operatorId).eq("service_date",day).eq("status","active").order("created_at",{ascending:false}).limit(500),
        db().from("avg_trips").select("id,trip_number,line_id,scheduled_departure_time,scheduled_arrival_time").eq("operator_id",operatorId).limit(5000),
        db().from("avg_lines").select("id,line_number,mode").eq("operator_id",operatorId),
        db().from("avg_vehicles").select("id,fleet_number,mode,status,vehicle_type,odometer_km,next_service_due_km,next_service_due_date").eq("operator_id",operatorId).order("fleet_number"),
        db().from("avg_employees").select("id,first_name,last_name,personnel_number,qualifications,employment_status").eq("operator_id",operatorId)
      ]);
      for(const x of [d,a,t,l,v,e])if(x.error)throw x.error;
      state.decisions=d.data||[];state.assignments=a.data||[];state.trips=t.data||[];state.lines=l.data||[];state.vehicles=v.data||[];state.employees=e.data||[];
      render();setStatus("Datenverbindung aktiv · "+new Date().toLocaleTimeString("de-DE"));
    }catch(err){console.error("AVG Dispositionsmonitor",err);setStatus("Ladefehler: "+err.message,true);}
    finally{state.loading=false;}
  }
  function render(){
    const open=state.decisions.filter(x=>x.status==="open");
    const unavailable=state.vehicles.filter(x=>["maintenance","out_of_service","retired"].includes(x.status));
    const today=$("agent-service-date")?.value||dateText(),todayDate=new Date(today+"T12:00:00");
    const due=state.vehicles.filter(v=>(v.next_service_due_km!==null&&Number(v.odometer_km)>=Number(v.next_service_due_km))||(v.next_service_due_date&&new Date(v.next_service_due_date+"T12:00:00")<=new Date(todayDate.getTime()+30*86400000)));
    $("agent-open-decisions").textContent=open.length;$("agent-assignment-count").textContent=state.assignments.length;
    $("agent-unavailable").textContent=unavailable.length;$("agent-maintenance-due").textContent=due.length;
    $("agent-assignment-tag").textContent=state.assignments.length+" ZUWEISUNGEN";
    $("agent-decision-table").innerHTML=state.decisions.length?state.decisions.map(d=>{
      const t=state.trips.find(x=>x.id===d.trip_id),line=state.lines.find(x=>x.id===t?.line_id),mode=line?.mode||d.details?.required_mode;
      const status=d.status==="implemented"?"Umgesetzt":d.status==="resolved"?"Erledigt":d.status==="open"?"Offen":d.status;
      const vehicles=state.vehicles.filter(v=>v.status==="available"&&v.mode===mode);
      const drivers=state.employees.filter(e=>e.employment_status==="active"&&(e.qualifications||[]).includes(mode==="tram"?"tram_driver":"bus_driver"));
      const vehicleOptions='<option value="">Fahrzeug wählen …</option>'+vehicles.map(v=>'<option value="'+v.id+'" '+(v.id===(d.original_vehicle_id||d.assigned_vehicle_id)?"selected":"")+'>'+(v.mode==="tram"?"Tram ":"Bus ")+String(v.fleet_number).padStart(3,"0")+(v.vehicle_type?" · "+esc(v.vehicle_type):"")+'</option>').join("");
      const driverOptions='<option value="">Fahrer wählen …</option>'+drivers.map(e=>'<option value="'+e.id+'" '+(e.id===(d.original_driver_id||d.assigned_driver_id)?"selected":"")+'>'+esc(e.first_name+" "+e.last_name)+(e.personnel_number?" · "+esc(e.personnel_number):"")+'</option>').join("");
      return '<tr><td><strong>'+esc(t?.trip_number||d.trip_id?.slice(0,8)||"—")+'</strong><br><small>'+esc(lineNo(t?.line_id))+' · '+esc(String(t?.scheduled_departure_time||"").slice(0,5))+'–'+esc(String(t?.scheduled_arrival_time||"").slice(0,5))+'</small></td><td>'+esc(d.reason)+'</td><td>'+esc(fleetNo(d.assigned_vehicle_id))+'</td><td>'+esc(employeeName(d.assigned_driver_id))+'</td><td><span class="agent-status '+(d.status==="open"?"warning":"good")+'">'+esc(status)+'</span></td><td>'+(d.status==="open"?'<div class="agent-decision-editor"><label>Fahrzeug<select data-decision-vehicle="'+d.id+'">'+vehicleOptions+'</select></label><label>Fahrer<select data-decision-driver="'+d.id+'">'+driverOptions+'</select></label><div><button class="primary-button" data-assign-decision="'+d.id+'">Konflikt lösen</button><button class="text-button" data-resolve="'+d.id+'">Als geprüft schließen</button></div></div>':"—")+'</td></tr>';
    }).join(""):'<tr><td colspan="6" class="table-empty">Keine Dispositionsentscheidungen für diesen Tag.</td></tr>';
    $("agent-assignment-table").innerHTML=state.assignments.length?state.assignments.map(a=>{
      const t=state.trips.find(x=>x.id===a.trip_id);
      return '<tr><td>'+esc(t?.trip_number||a.trip_id.slice(0,8))+'</td><td>'+esc(lineNo(t?.line_id))+'</td><td>'+esc(String(t?.scheduled_departure_time||"").slice(0,5)||"—")+'</td><td>'+esc(fleetNo(a.vehicle_id))+'</td><td>'+esc(employeeName(a.driver_id))+'</td><td>'+esc(a.assignment_source==="auto_dispatch"?"Automatisch":"Manuell")+'</td></tr>';
    }).join(""):'<tr><td colspan="6" class="table-empty">Für diesen Tag wurden noch keine Ersatzzuweisungen angelegt.</td></tr>';
    $("agent-maintenance-table").innerHTML=state.vehicles.map(v=>{
      const dueKm=v.next_service_due_km??"";
      const dueDate=v.next_service_due_date||"";
      return '<tr><td><strong>'+esc(fleetNo(v.id))+'</strong></td><td>'+esc(({available:"Einsatzbereit",in_service:"Im Einsatz",maintenance:"Werkstatt",out_of_service:"Außer Betrieb",retired:"Ausgemustert"})[v.status]||v.status)+'</td><td><input class="agent-km" type="number" min="0" data-km="'+v.id+'" value="'+Number(v.odometer_km||0)+'"></td><td><input class="agent-due-km" type="number" min="0" data-due-km="'+v.id+'" value="'+esc(dueKm)+'" placeholder="Nicht festgelegt"></td><td><input class="agent-due-date" type="date" data-due-date="'+v.id+'" value="'+esc(dueDate)+'"></td><td><button class="text-button" data-save-vehicle="'+v.id+'">Speichern</button></td></tr>';
    }).join("");
    $("agent-decision-table").querySelectorAll("[data-resolve]").forEach(b=>b.addEventListener("click",()=>resolveDecision(b.dataset.resolve)));
    $("agent-decision-table").querySelectorAll("[data-assign-decision]").forEach(b=>b.addEventListener("click",()=>assignDecision(b.dataset.assignDecision)));
    $("agent-maintenance-table").querySelectorAll("[data-save-vehicle]").forEach(b=>b.addEventListener("click",()=>saveVehicle(b.dataset.saveVehicle)));
  }
  async function scan(){
    const date=$("agent-service-date").value||dateText(),button=$("agent-scan"),feedback=$("agent-scan-feedback");
    button.disabled=true;feedback.textContent="Prüfung läuft …";
    try{
      const {data,error}=await db().rpc("avg_scan_dispatch_conflicts",{p_service_date:date});
      if(error)throw error;
      feedback.textContent=Number(data||0)+" Ersatzzuweisungen angelegt. Offene Engpässe werden im Protokoll angezeigt.";
      await load();
    }catch(err){feedback.textContent="Prüfung fehlgeschlagen: "+err.message;}
    finally{button.disabled=false;}
  }
  async function assignDecision(id){
    const row=$("agent-decision-table");
    const vehicleId=row.querySelector('[data-decision-vehicle="'+id+'"]')?.value;
    const driverId=row.querySelector('[data-decision-driver="'+id+'"]')?.value;
    if(!vehicleId||!driverId){setStatus("Bitte Fahrzeug und Fahrer auswählen.",true);return;}
    setStatus("Konfliktlösung wird geprüft …");
    const {data,error}=await db().rpc("avg_manual_assign_dispatch",{p_decision_id:id,p_vehicle_id:vehicleId,p_driver_id:driverId});
    if(error){setStatus("Zuweisung abgelehnt: "+error.message,true);return;}
    setStatus("Konflikt erfolgreich gelöst. Fahrzeug und Fahrer wurden tagesbezogen zugewiesen.");
    await load();
  }
  async function resolveDecision(id){
    const {error}=await db().from("avg_dispatch_decisions").update({status:"resolved",resolved_at:new Date().toISOString()}).eq("id",id);
    if(error){setStatus("Status konnte nicht gespeichert werden: "+error.message,true);return;}await load();
  }
  async function saveVehicle(id){
    const value=sel=>$( "agent-maintenance-table").querySelector(sel);
    const km=Number(value('[data-km="'+id+'"]').value||0),dueKm=value('[data-due-km="'+id+'"]').value,dueDate=value('[data-due-date="'+id+'"]').value;
    if(!Number.isFinite(km)||km<0){setStatus("Ungültiger Kilometerstand.",true);return;}
    const {error}=await db().from("avg_vehicles").update({odometer_km:km,next_service_due_km:dueKm?Number(dueKm):null,next_service_due_date:dueDate||null,updated_at:new Date().toISOString()}).eq("id",id);
    if(error){setStatus("Fahrzeugdaten konnten nicht gespeichert werden: "+error.message,true);return;}await load();
  }
  function init(){
    if(!$("view-dispatch-agent")||!db())return;
    $("agent-service-date").value=dateText();
    $("agent-refresh").addEventListener("click",load);
    $("agent-service-date").addEventListener("change",load);
    $("agent-scan").addEventListener("click",scan);
    window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="dispatch-agent")load();});
    db().channel("avg-dispatch-agent-live").on("postgres_changes",{event:"*",schema:"public",table:"avg_dispatch_decisions",filter:"operator_id=eq."+operatorId},()=>{if($("view-dispatch-agent")?.classList.contains("active"))load();}).on("postgres_changes",{event:"*",schema:"public",table:"avg_daily_trip_assignments",filter:"operator_id=eq."+operatorId},()=>{if($("view-dispatch-agent")?.classList.contains("active"))load();}).subscribe();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
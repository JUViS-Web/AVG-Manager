(() => {
  "use strict";
  const db=()=>window.avgSupabase;
  const operatorId="c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const qualLabels={bus_driver:"Busfahrer",solo_bus:"Solobus",articulated_bus:"Gelenkbus",tram_driver:"Straßenbahnfahrer",tram:"Straßenbahn",dispatcher:"Leitstelle",workshop:"Werkstatt",vehicle_technician:"Fahrzeugtechnik"};
  const dutyLabels={driving:"Fahrdienst",dispatch:"Leitstelle",workshop:"Werkstatt",standby:"Bereitschaft"};
  const state={employees:[],duties:[],vehicles:[],loading:false,selectedDutyId:""};
  const dateValue=()=> $("staff-plan-date")?.value||$("staff-duty-form")?.elements?.duty_date?.value||$("operating-date")?.textContent?.split(".").reverse().join("-")||"2026-12-24";
  const say=(id,msg,error=false)=>{const el=$(id);if(el){el.textContent=msg;el.className=error?"feedback-error":"";}};
  const dateLabel=v=>v?new Date(v+"T12:00:00").toLocaleDateString("de-DE"):"—";
  const timeLabel=v=>v?new Date(v).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):"—";
  function qualificationFor(type,vehicle){
    if(type==="dispatch")return "dispatcher";
    if(type==="workshop")return "workshop";
    if(type==="standby")return null;
    if(vehicle?.mode==="tram")return "tram_driver";
    return "bus_driver";
  }
  function isQualified(employee,type,vehicle){
    if(!employee||employee.employment_status!=="active")return false;
    const q=employee.qualifications||[];
    const required=qualificationFor(type,vehicle);
    if(required&&!q.includes(required))return false;
    if(type==="driving"&&vehicle){
      if(vehicle.mode==="tram"&&!q.includes("tram"))return false;
      if(vehicle.mode==="bus"&&!q.includes("solo_bus")&&!q.includes("articulated_bus"))return false;
      if(vehicle.vehicle_type==="articulated"&&!q.includes("articulated_bus"))return false;
    }
    return true;
  }
  function overlaps(employeeId,start,end,excludeId){
    if(!employeeId)return false;
    return state.duties.some(d=>d.employee_id===employeeId&&d.id!==excludeId&&d.status!=="cancelled"&&d.start_time&&d.end_time&&new Date(start)<new Date(d.end_time)&&new Date(end)>new Date(d.start_time));
  }
  function employeeOptions(type,vehicle,selected=""){
    return '<option value="">Dienst offen lassen</option>'+state.employees.filter(e=>isQualified(e,type,vehicle)).map(e=>'<option value="'+e.id+'"'+(e.id===selected?" selected":"")+'>'+esc(e.first_name+" "+e.last_name+" · "+e.personnel_number)+'</option>').join("");
  }
  function renderMetrics(){
    const active=state.employees.filter(e=>e.employment_status==="active");
    $("staff-total").textContent=active.length;
    $("staff-bus-drivers").textContent=active.filter(e=>e.qualifications?.includes("bus_driver")).length;
    $("staff-tram-drivers").textContent=active.filter(e=>e.qualifications?.includes("tram_driver")).length;
    $("staff-open-duties").textContent=state.duties.filter(d=>!d.employee_id&&d.status!=="cancelled").length;
    $("staff-count").textContent=state.employees.length+" MITARBEITENDE";
    $("staff-duty-count").textContent=state.duties.length+" DIENSTE";
  }
  function renderEmployees(){
    const q=($("staff-search")?.value||"").toLowerCase(),role=$("staff-role-filter")?.value||"all";
    const rows=state.employees.filter(e=>{
      const text=[e.personnel_number,e.first_name,e.last_name].join(" ").toLowerCase();
      return (!q||text.includes(q))&&(role==="all"||(e.qualifications||[]).includes(role));
    });
    $("staff-table-body").innerHTML=rows.length?rows.map(e=>'<tr><td class="fleet-number">'+esc(e.personnel_number||"—")+'</td><td><strong>'+esc(e.first_name+" "+e.last_name)+'</strong></td><td><div class="staff-qualification-tags">'+(e.qualifications||[]).map(q=>'<span>'+esc(qualLabels[q]||q)+'</span>').join("")+'</div></td><td><select class="staff-status-select" data-employee-status="'+e.id+'" aria-label="Personalstatus"><option value="active"'+(e.employment_status==="active"?" selected":"")+'>Aktiv</option><option value="inactive"'+(e.employment_status==="inactive"?" selected":"")+'>Inaktiv</option></select></td></tr>').join(""):'<tr><td colspan="4" class="table-empty">Keine passenden Mitarbeitenden.</td></tr>';
    document.querySelectorAll("[data-employee-status]").forEach(el=>el.addEventListener("change",()=>updateEmployeeStatus(el.dataset.employeeStatus,el.value)));
  }
  function renderDutyForm(){
    const vehicle=$("staff-duty-vehicle");
    vehicle.innerHTML='<option value="">Kein Fahrzeug</option>'+state.vehicles.map(v=>'<option value="'+v.id+'">'+(v.mode==="tram"?"Straßenbahn ":"Bus ")+String(v.fleet_number).padStart(3,"0")+'</option>').join("");
    const type=$("staff-duty-form").elements.duty_type.value;
    $("staff-duty-employee").innerHTML=employeeOptions(type,state.vehicles.find(v=>v.id===vehicle.value));
  }
  function renderDuties(){
    const rows=[...state.duties].sort((a,b)=>(a.start_time||"").localeCompare(b.start_time||""));
    $("staff-duty-table").innerHTML=rows.length?rows.map(d=>{
      const v=state.vehicles.find(x=>x.id===d.vehicle_id)||d.avg_vehicles;
      const vehicleLabel=v?(v.mode==="tram"?"Tram ":"Bus ")+String(v.fleet_number).padStart(3,"0"):"—";
      const employee=state.employees.find(x=>x.id===d.employee_id)||d.avg_employees;
      const name=employee?employee.first_name+" "+employee.last_name:"";
      const start=d.start_time?timeLabel(d.start_time):"—",end=d.end_time?timeLabel(d.end_time):"—";
      const selectedEmployee=employeeOptions(d.duty_type,v,d.employee_id||"");
      return '<tr><td>'+dateLabel(d.duty_date)+'</td><td class="fleet-number">'+start+'–'+end+'</td><td>'+esc(dutyLabels[d.duty_type]||d.duty_type)+'</td><td>'+esc(vehicleLabel)+'</td><td><select class="staff-duty-select" data-duty-assign="'+d.id+'" data-duty-type="'+d.duty_type+'" data-duty-vehicle="'+(d.vehicle_id||"")+'">'+selectedEmployee+'</select></td><td><span class="status-pill '+(d.employee_id?"status-good":"status-warning")+'">'+(d.employee_id?"Besetzt":"Offen")+'</span></td></tr>';
    }).join(""):'<tr><td colspan="6" class="table-empty">Für diesen Zeitraum sind keine Dienste angelegt.</td></tr>';
    document.querySelectorAll("[data-duty-assign]").forEach(el=>el.addEventListener("change",()=>assignDuty(el.dataset.dutyAssign,el.value,el.dataset.dutyType,el.dataset.dutyVehicle)));
  }
  async function load(){
    if(state.loading)return;state.loading=true;say("staff-status","Daten werden geladen …");
    try{
      const [employees,duties,vehicles]=await Promise.all([
        db().from("avg_employees").select("*").eq("operator_id",operatorId).order("personnel_number"),
        db().from("avg_duties").select("*").eq("operator_id",operatorId).eq("duty_date",dateValue()).order("start_time"),
        db().from("avg_vehicles").select("id,fleet_number,mode,vehicle_type,status").eq("operator_id",operatorId).order("fleet_number")
      ]);
      for(const r of [employees,duties,vehicles])if(r.error)throw r.error;
      state.employees=employees.data||[];state.duties=duties.data||[];state.vehicles=vehicles.data||[];
      renderMetrics();renderEmployees();renderDuties();renderDutyForm();renderStaffPlan();say("staff-status","Datenbank verbunden");
    }catch(e){say("staff-status","Ladefehler: "+e.message,true);}
    finally{state.loading=false;}
  }
  function planMinutes(value){
    if(!value)return null;const d=new Date(value);if(Number.isNaN(d.getTime()))return null;
    return d.getHours()*60+d.getMinutes();
  }
  function planDutyLabel(d){return dutyLabels[d.duty_type]||d.duty_type||"Dienst";}
  function renderStaffPlan(){
    const host=$("staff-plan-board");if(!host)return;
    const filter=$("staff-plan-filter")?.value||"all",date=dateValue();
    const active=state.employees.filter(e=>e.employment_status==="active");
    let employees=active;
    if(filter==="drivers")employees=active.filter(e=>(e.qualifications||[]).some(q=>["bus_driver","tram_driver"].includes(q)));
    if(filter==="open")employees=active.filter(e=>state.duties.some(d=>!d.employee_id&&d.status!=="cancelled"));
    const duties=state.duties.filter(d=>d.status!=="cancelled");
    const open=duties.filter(d=>!d.employee_id);
    const assigned=duties.filter(d=>d.employee_id);
    const conflicts=new Set();
    assigned.forEach((a,i)=>assigned.slice(i+1).forEach(b=>{if(a.employee_id===b.employee_id&&new Date(a.start_time)<new Date(b.end_time)&&new Date(a.end_time)>new Date(b.start_time)){conflicts.add(a.id);conflicts.add(b.id);}}));
    $("staff-plan-duty-count").textContent=duties.length;
    $("staff-plan-assigned-count").textContent=assigned.length;
    $("staff-plan-open-count").textContent=open.length;
    $("staff-plan-conflict-count").textContent=conflicts.size;
    const left=210,minuteWidth=68/60,total=20*68;
    const ticks=Array.from({length:21},(_,i)=>'<span class="staff-plan-tick" style="left:'+(i*68)+'px">'+String((i+4)%24).padStart(2,"0")+':00</span>').join("");
    const axis='<div class="staff-plan-axis"><div class="staff-plan-name">Mitarbeiter / Dienst</div><div class="staff-plan-axis-track" style="width:'+total+'px">'+ticks+'</div></div>';
    const lane=(employee,label,items)=>{
      const blocks=items.map(d=>{
        const startDate=String(d.start_time||"").slice(0,10),endDate=String(d.end_time||"").slice(0,10);
        let start=planMinutes(d.start_time),end=planMinutes(d.end_time);
        if(start===null||end===null)return "";
        if(startDate<date)start=0;if(endDate>date)end=1440;if(end<=start)end+=1440;
        const x=Math.max(0,(start-240)*minuteWidth),right=Math.min(1440,end),w=Math.max(14,(right-Math.max(240,start))*minuteWidth);
        if(right<=240||start>=1440)return "";
        const v=state.vehicles.find(x=>x.id===d.vehicle_id);
        const vehicle=v?(v.mode==="tram"?"Tram ":"Bus ")+String(v.fleet_number).padStart(3,"0"):"";
        const conflict=conflicts.has(d.id),selected=state.selectedDutyId===d.id;
        const cls="staff-duty-block "+(d.duty_type||"standby")+(d.employee_id?"":" open")+(conflict?" conflict":"")+(selected?" selected":"");
        const title=planDutyLabel(d)+" · "+new Date(d.start_time).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})+"–"+new Date(d.end_time).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"})+(vehicle?" · "+vehicle:"")+(conflict?" · ZEITKONFLIKT":"");
        return '<button type="button" class="'+cls+'" style="left:'+x+'px;width:'+w+'px" data-plan-duty="'+d.id+'" title="'+esc(title)+'"><strong>'+esc(planDutyLabel(d))+'</strong><small>'+esc(title.split(" · ")[1]||"")+(vehicle?" · "+esc(vehicle):"")+'</small></button>';
      }).join("");
      return '<div class="staff-plan-lane"><div class="staff-plan-person"><strong>'+esc(label)+'</strong><small>'+items.length+' Dienste</small></div><div class="staff-plan-track" style="width:'+total+'px">'+blocks+'</div></div>';
    };
    const rows=employees.map(e=>lane(e.id,e.first_name+" "+e.last_name,duties.filter(d=>d.employee_id===e.id)));
    if(open.length)rows.push(lane("open","Nicht besetzte Dienste",open));
    host.innerHTML='<div class="staff-plan-scroll">'+axis+rows.join("")+'</div>';
    host.querySelectorAll("[data-plan-duty]").forEach(b=>b.addEventListener("click",()=>{state.selectedDutyId=b.dataset.planDuty;renderStaffPlan();renderStaffPlanEditor();}));
    renderStaffPlanEditor();
  }
  function renderStaffPlanEditor(){
    const host=$("staff-plan-editor");if(!host)return;
    const d=state.duties.find(x=>x.id===state.selectedDutyId);
    if(!d){host.innerHTML='<span>Wähle einen Dienstbalken aus, um die Besetzung zu ändern.</span>';return;}
    const v=state.vehicles.find(x=>x.id===d.vehicle_id);
    const start=new Date(d.start_time).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}),end=new Date(d.end_time).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"});
    host.innerHTML='<div class="staff-plan-edit-info"><strong>'+esc(planDutyLabel(d))+' · '+start+'–'+end+'</strong><small>'+esc(v?(v.mode==="tram"?"Straßenbahn ":"Bus ")+String(v.fleet_number).padStart(3,"0"):"Kein Fahrzeug")+'</small></div><label>Personalzuweisung<select id="staff-plan-employee">'+employeeOptions(d.duty_type,v,d.employee_id||"")+'</select></label><button type="button" class="primary-button" id="staff-plan-assign">Zuweisung speichern</button><button type="button" class="secondary-button" id="staff-plan-clear">Auswahl schließen</button>';
    $("staff-plan-assign").addEventListener("click",()=>assignDuty(d.id,$("staff-plan-employee").value,d.duty_type,d.vehicle_id||""));
    $("staff-plan-clear").addEventListener("click",()=>{state.selectedDutyId="";renderStaffPlanEditor();renderStaffPlan();});
  }
  async function updateEmployeeStatus(id,status){
    const {error}=await db().from("avg_employees").update({employment_status:status}).eq("id",id);
    if(error){say("staff-status","Status konnte nicht gespeichert werden: "+error.message,true);return;}
    await load();
  }
  async function createEmployee(event){
    event.preventDefault();const form=event.currentTarget,fd=new FormData(form);
    const qualifications=fd.getAll("qualifications");
    if(!qualifications.length){say("staff-form-feedback","Bitte mindestens eine Qualifikation auswählen.",true);return;}
    const payload={operator_id:operatorId,personnel_number:String(fd.get("personnel_number")).trim(),first_name:String(fd.get("first_name")).trim(),last_name:String(fd.get("last_name")).trim(),qualifications,employment_status:"active"};
    const {error}=await db().from("avg_employees").insert(payload);
    if(error){say("staff-form-feedback","Speichern fehlgeschlagen: "+error.message,true);return;}
    form.reset();say("staff-form-feedback","Mitarbeiter wurde angelegt.");await load();
  }
  async function createDuty(event){
    event.preventDefault();const form=event.currentTarget,fd=new FormData(form),type=String(fd.get("duty_type")),vehicleId=String(fd.get("vehicle_id")||""),employeeId=String(fd.get("employee_id")||"");
    const date=String(fd.get("duty_date")),start=String(fd.get("start_time")),end=String(fd.get("end_time"));
    if(end<=start){say("staff-duty-feedback","Das Dienstende muss nach dem Dienstbeginn liegen.",true);return;}
    const vehicle=state.vehicles.find(v=>v.id===vehicleId),employee=state.employees.find(e=>e.id===employeeId);
    if(employeeId&&!isQualified(employee,type,vehicle)){say("staff-duty-feedback","Die Qualifikation passt nicht zu diesem Dienst bzw. Fahrzeug.",true);return;}
    const startIso=new Date(date+"T"+start+":00").toISOString(),endIso=new Date(date+"T"+end+":00").toISOString();
    if(employeeId&&overlaps(employeeId,startIso,endIso)){say("staff-duty-feedback","Mitarbeiter hat bereits einen zeitlich überschneidenden Dienst.",true);return;}
    const {error}=await db().from("avg_duties").insert({operator_id:operatorId,employee_id:employeeId||null,vehicle_id:vehicleId||null,duty_date:date,start_time:startIso,end_time:endIso,duty_type:type,status:employeeId?"assigned":"planned"});
    if(error){say("staff-duty-feedback","Dienst konnte nicht angelegt werden: "+error.message,true);return;}
    say("staff-duty-feedback","Dienst wurde angelegt.");await load();
  }
  async function assignDuty(id,employeeId,type,vehicleId){
    const duty=state.duties.find(d=>d.id===id);if(!duty)return;
    const employee=state.employees.find(e=>e.id===employeeId),vehicle=state.vehicles.find(v=>v.id===vehicleId);
    if(employeeId&&!isQualified(employee,type,vehicle)){say("staff-duty-feedback","Mitarbeiter besitzt nicht die erforderliche Qualifikation.",true);await load();return;}
    if(employeeId&&overlaps(employeeId,duty.start_time,duty.end_time,id)){say("staff-duty-feedback","Zeitüberschneidung: Dieser Mitarbeiter ist bereits eingeteilt.",true);await load();return;}
    const {error}=await db().from("avg_duties").update({employee_id:employeeId||null,status:employeeId?"assigned":"planned"}).eq("id",id);
    if(error){say("staff-duty-feedback","Zuweisung fehlgeschlagen: "+error.message,true);await load();return;}
    say("staff-duty-feedback",employeeId?"Dienst wurde zugewiesen.":"Dienst ist wieder offen.");await load();
  }
  function init(){
    if(!$("view-staff")||!db())return;
    $("staff-refresh").addEventListener("click",load);
    $("staff-search").addEventListener("input",renderEmployees);
    $("staff-role-filter").addEventListener("change",renderEmployees);
    $("staff-create-form").addEventListener("submit",createEmployee);
    $("staff-duty-form").addEventListener("submit",createDuty);
    $("staff-duty-form").elements.duty_type.addEventListener("change",renderDutyForm);
    $("staff-duty-vehicle").addEventListener("change",renderDutyForm);
    $("staff-duty-form").elements.duty_date.value=dateValue();
    if($("staff-plan-date"))$("staff-plan-date").value=dateValue();
    $("staff-plan-date")?.addEventListener("change",()=>{$("staff-duty-form").elements.duty_date.value=dateValue();state.selectedDutyId="";load();});
    $("staff-plan-filter")?.addEventListener("change",renderStaffPlan);
    $("staff-duty-form").elements.employee_id.addEventListener("focus",renderDutyForm);
    $("staff-duty-form").elements.duty_type.addEventListener("change",()=>{const t=$("staff-duty-form").elements.duty_type.value;if(t!=="driving")$("staff-duty-vehicle").value="";});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
  window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="staff")load();});
})();
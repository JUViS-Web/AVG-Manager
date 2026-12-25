const tabs = document.querySelectorAll(".tab");
const views = document.querySelectorAll(".view");
const controlSubtabs = document.getElementById("control-subtabs");
const controlTargets = [...document.querySelectorAll("[data-control-target]")];
const operationsSubtabs = document.getElementById("operations-subtabs");
const operationsTargets = [...document.querySelectorAll("[data-ops-target]")];

function showOperationsSection(id) {
  const valid = operationsTargets.some(button => button.dataset.opsTarget === id);
  if (!valid) return;
  operationsTargets.forEach(button => {
    const active = button.dataset.opsTarget === id;
    button.classList.toggle("active", active);
    const section = document.getElementById(button.dataset.opsTarget);
    if (section) section.hidden = !active;
  });
  window.dispatchEvent(new CustomEvent("avg:operations-section-shown",{detail:{id}}));
}


function showControlSection(id) {
  const valid = controlTargets.some(button => button.dataset.controlTarget === id);
  if (!valid) return;
  controlTargets.forEach(button => {
    const active = button.dataset.controlTarget === id;
    button.classList.toggle("active", active);
    const section = document.getElementById(button.dataset.controlTarget);
    if (section) section.hidden = !active;
  });
  const mainGrid = document.querySelector("#view-control .control-main-grid");
  const lowerGrid = document.querySelector("#view-control .control-lower-grid");
  if (mainGrid) mainGrid.style.display = ["control-map-section", "control-incident-section"].includes(id) ? "block" : "none";
  if (lowerGrid) lowerGrid.style.display = ["control-departure-section", "control-fleet-section"].includes(id) ? "block" : "none";
  const activeSection = document.getElementById(id);
  if (activeSection && id === "control-map-section" && window.controlMap) {
    window.setTimeout(() => window.controlMap.invalidateSize?.(), 50);
  }
  window.dispatchEvent(new CustomEvent("avg:control-section-shown",{detail:{id}}));
}

function openView(name) {
  tabs.forEach(tab => tab.classList.toggle("active", tab.dataset.view === name));
  views.forEach(view => view.classList.toggle("active", view.id === "view-" + name));
  if (controlSubtabs) controlSubtabs.hidden = name !== "control";
  if (operationsSubtabs) operationsSubtabs.hidden = name !== "operations";
  if (name === "operations") showOperationsSection(document.querySelector(".operations-subtabs .subtab.active")?.dataset.opsTarget || "ops-incidents-panel");
  if (name === "control") showControlSection(document.querySelector(".subtab.active")?.dataset.controlTarget || "control-map-section");
  if (name === "vehicles" && typeof loadVehicles === "function") loadVehicles();
  window.dispatchEvent(new CustomEvent("avg:view-opened",{detail:{name}}));
}

const liveMapMode = new URLSearchParams(window.location.search).get("livemap") === "1";
if (liveMapMode) {
  document.body.classList.add("avg-live-map-mode");
  openView("control");
  showControlSection("control-map-section");
  window.addEventListener("load", () => window.setTimeout(() => window.dispatchEvent(new Event("resize")), 120));
}
tabs.forEach(tab => tab.addEventListener("click", () => openView(tab.dataset.view)));
document.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => openView(button.dataset.open)));
controlTargets.forEach(button => button.addEventListener("click", () => showControlSection(button.dataset.controlTarget)));
operationsTargets.forEach(button => button.addEventListener("click", () => showOperationsSection(button.dataset.opsTarget)));
const clock = document.getElementById("simulation-clock");
const state = document.getElementById("simulation-state");
const operatingDate = document.getElementById("operating-date");
const AVG_OPERATOR_ID = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
let runtimeAnchorMs = 0;
let runtimeClientAnchorMs = 0;
let runtimeSpeed = 1;
let runtimeLastSyncMs = 0;
let runtimeHeartbeatMs = 0;
let runtimeLastMinute = "";

function renderRuntimeClock() {
  if (!runtimeAnchorMs) return;
  const nowMs = runtimeAnchorMs + (Date.now() - runtimeClientAnchorMs) * runtimeSpeed;
  const now = new Date(nowMs);
  const parts = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric"
  }).formatToParts(now);
  const part = key => parts.find(item => item.type === key)?.value || "";
  const dateText = part("day") + "." + part("month") + "." + part("year");
  const timeText = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
  }).format(now);
  if (operatingDate) operatingDate.textContent = dateText;
  if (clock) clock.textContent = timeText;
  if (state) {
    const heartbeatAge = Date.now() - runtimeHeartbeatMs;
    state.textContent = heartbeatAge > 120000
      ? "Hintergrunddienst reagiert nicht"
      : Date.now() - runtimeLastSyncMs > 45000
        ? "Serververbindung gestört · Dauerbetrieb läuft unabhängig"
        : "Dauerbetrieb aktiv";
  }
  const minuteKey = dateText + " " + timeText.slice(0, 5);
  if (minuteKey !== runtimeLastMinute) {
    runtimeLastMinute = minuteKey;
    window.dispatchEvent(new CustomEvent("avg:runtime-updated", {
      detail: { simulationTime: now.toISOString(), operatingDate: dateText }
    }));
    if (typeof updateServiceDay === "function") updateServiceDay();
  }
}
async function syncRuntimeState() {
  if (!window.avgSupabase) return;
  try {
    if (window.avgDatabaseReady && !(await window.avgDatabaseReady)) throw new Error("Datenbankverbindung nicht bereit");
    const { data, error } = await window.avgSupabase
      .from("avg_runtime_state")
      .select("simulation_time,speed_multiplier,status,last_tick_at")
      .eq("operator_id", AVG_OPERATOR_ID)
      .single();
    if (error) throw error;
    if (!data || !data.simulation_time) throw new Error("Kein serverseitiger Betriebszustand vorhanden");
    runtimeAnchorMs = Date.parse(data.simulation_time);
    runtimeClientAnchorMs = Date.now();
    runtimeSpeed = Number(data.speed_multiplier || 1);
    runtimeLastSyncMs = Date.now();
    runtimeHeartbeatMs = Date.parse(data.last_tick_at || data.simulation_time);
    window.avgRuntimeState = data;
    renderRuntimeClock();
    window.dispatchEvent(new CustomEvent("avg:runtime-synced", { detail: data }));
  } catch (error) {
    console.error("AVG-Dauerbetrieb:", error);
    if (state) state.textContent = runtimeAnchorMs
      ? "Serververbindung gestört · letzter Stand wird angezeigt"
      : "Betriebsserver nicht erreichbar";
  }
}
if (clock) clock.textContent = "Serververbindung …";
if (state) state.textContent = "Betriebsserver wird verbunden …";
syncRuntimeState();
async function heartbeatAvgClient(newSession=false){
  if(!window.avgSupabase)return;
  try{
    if(window.avgDatabaseReady&&!(await window.avgDatabaseReady))return;
    const {error}=await window.avgSupabase.rpc("avg_client_heartbeat",{p_new_session:newSession});
    if(error)throw error;
  }catch(error){console.warn("AVG-Clientstatus:",error.message);}
}
heartbeatAvgClient(true);
window.setInterval(()=>heartbeatAvgClient(false),30000);
window.setInterval(renderRuntimeClock, 1000);
window.setInterval(syncRuntimeState, 15000);

const serviceDaySelect=document.getElementById("service-day-select");
const serviceDayLabels={auto:"Automatisch nach Datum",weekday:"Werktagsfahrplan",saturday:"Samstagsfahrplan",sunday_holiday:"Sonn- und Feiertagsfahrplan"};
function resolveServiceDay(){
 const selected=serviceDaySelect?.value||"auto";
 if(selected!=="auto")return selected;
 const raw=document.getElementById("operating-date")?.textContent||"22.12.2026";
 const p=raw.split(".");const date=p.length===3?new Date(Number(p[2]),Number(p[1])-1,Number(p[0])):new Date();
 return date.getDay()===0?"sunday_holiday":date.getDay()===6?"saturday":"weekday";
}
window.avgServiceDayType=resolveServiceDay;
window.avgServiceDayLabel=()=>serviceDayLabels[serviceDaySelect?.value||"auto"]||"Automatisch";
function updateServiceDay(){
 const mode=serviceDaySelect?.value||"auto",effective=resolveServiceDay();
 const desc=document.getElementById("service-day-description");
 if(desc)desc.textContent=mode==="auto"?"Automatisch: "+serviceDayLabels[effective]:"Manuell aktiviert: "+serviceDayLabels[effective];
 window.dispatchEvent(new CustomEvent("avg:service-day-changed",{detail:{serviceType:effective,mode}}));
}
if(serviceDaySelect){
 const saved=localStorage.getItem("avg-service-day-mode")||"auto";
 serviceDaySelect.value=["auto","weekday","saturday","sunday_holiday"].includes(saved)?saved:"auto";
 serviceDaySelect.addEventListener("change",()=>{localStorage.setItem("avg-service-day-mode",serviceDaySelect.value);updateServiceDay();});
 updateServiceDay();
}
const $=id=>document.getElementById(id);
const fleet={rows:[],selected:null,session:true,loading:false,depots:[]};
const labels={available:"Einsatzbereit",in_service:"Im Einsatz",maintenance:"In Wartung",out_of_service:"Außer Betrieb",retired:"Ausgemustert"};
const types={solo:"Solobus",articulated:"Gelenkbus",electric_solo:"Elektro-Solobus",electric_articulated:"Elektro-Gelenkbus",low_floor:"Niederflur",multi_section:"Mehrteilig",short_tram:"Kurzzug"};
const drives={diesel:"Diesel",electric:"Elektro",hybrid:"Hybrid"};
const safe=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const number=n=>n>=201?String(n):String(n).padStart(3,"0");
function feedback(message,error=false){$("vehicle-feedback").textContent=message;$("vehicle-feedback").className=error?"feedback-error":"";}
function summary(){
  $("vehicle-bus-count").textContent=fleet.rows.filter(v=>v.mode==="bus").length;
  $("vehicle-tram-count").textContent=fleet.rows.filter(v=>v.mode==="tram").length;
  $("vehicle-ready-count").textContent=fleet.rows.filter(v=>v.status==="available").length;
  $("vehicle-unavailable-count").textContent=fleet.rows.filter(v=>["maintenance","out_of_service"].includes(v.status)).length;
}
function filtered(){
  const q=$("vehicle-search").value.trim().toLowerCase(),mode=$("vehicle-mode-filter").value,status=$("vehicle-status-filter").value;
  return fleet.rows.filter(v=>{
    const hay=[number(v.fleet_number),v.vehicle_type,types[v.vehicle_type],v.model,v.manufacturer].filter(Boolean).join(" ").toLowerCase();
    return (!q||hay.includes(q))&&(mode==="all"||v.mode===mode)&&(status==="all"||v.status===status);
  });
}
function renderRows(){
  const rows=filtered();
  $("vehicle-result-count").textContent=rows.length+" von "+fleet.rows.length+" Fahrzeugen";
  if(!rows.length){$("vehicle-table-body").innerHTML='<tr><td colspan="7" class="table-empty">Keine passenden Fahrzeuge gefunden.</td></tr>';return;}
  $("vehicle-table-body").innerHTML=rows.map(v=>{
    const opts=Object.entries(labels).map(([key,label])=>'<option value="'+key+'"'+(v.status===key?" selected":"")+'>'+label+"</option>").join("");
    return '<tr class="vehicle-row'+(fleet.selected===v.id?" selected-row":"")+'"><td class="fleet-number">'+number(v.fleet_number)+'</td><td>'+(v.mode==="bus"?"Bus":"Straßenbahn")+'</td><td>'+safe(types[v.vehicle_type]||v.vehicle_type)+'</td><td>'+safe(drives[v.propulsion]||v.propulsion)+'</td><td>'+safe(v.avg_depots?.name||"—")+'</td><td><select class="vehicle-status-select" data-status-for="'+v.id+'"'+""+' aria-label="Status Fahrzeug '+number(v.fleet_number)+'">'+opts+'</select></td><td><button class="text-button" data-detail-id="'+v.id+'">Details</button></td></tr>';
  }).join("");
  document.querySelectorAll("[data-detail-id]").forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detailId)));
  document.querySelectorAll("[data-status-for]").forEach(s=>s.addEventListener("change",()=>saveStatus(s.dataset.statusFor,s.value)));
}
function showDetails(id){
  const v=fleet.rows.find(row=>row.id===id);if(!v)return;fleet.selected=id;renderRows();
  const depotOptions=fleet.depots.map(d=>'<option value="'+d.id+'"'+(v.depot_id===d.id?' selected':'')+'>'+safe(d.name)+'</option>').join("");
  const editFields= '<form id="vehicle-master-form" class="vehicle-master-form">'+
      '<label>Hersteller<input name="manufacturer" maxlength="100" value="'+safe(v.manufacturer||'')+'" placeholder="z. B. Mercedes-Benz"></label>'+
      '<label>Modell<input name="model" maxlength="100" value="'+safe(v.model||'')+'" placeholder="Fahrzeugmodell"></label>'+
      '<label>Baujahr<input name="year_of_manufacture" type="number" min="1950" max="2100" value="'+(v.year_of_manufacture||'')+'" placeholder="z. B. 2022"></label>'+
      '<label>Kapazität (Personen)<input name="capacity" type="number" min="1" max="500" value="'+(v.capacity??'')+'" placeholder="Sitz- und Stehplätze"></label>'+
      '<label>Antrieb<select name="propulsion"><option value="diesel"'+(v.propulsion==='diesel'?' selected':'')+'>Diesel</option><option value="electric"'+(v.propulsion==='electric'?' selected':'')+'>Elektro</option><option value="hybrid"'+(v.propulsion==='hybrid'?' selected':'')+'>Hybrid</option></select></label>'+
      '<label>Betriebshof<select name="depot_id"><option value="">Nicht zugewiesen</option>'+depotOptions+'</select></label>'+
      '<label class="form-wide">Bemerkungen<textarea name="notes" rows="3" maxlength="2000" placeholder="Weitere Fahrzeugangaben">'+safe(v.notes||'')+'</textarea></label>'+
      '<div class="form-actions"><button class="primary-button" type="submit">Stammdaten speichern</button></div></form>';
  $("vehicle-detail-panel").innerHTML=
    '<div class="panel-heading"><div><h2>Fahrzeug '+number(v.fleet_number)+'</h2><p>Stammdaten, Standort und Wartungshistorie</p></div><span class="panel-tag">'+(v.mode==='bus'?'BUS':'STRASSENBAHN')+'</span></div>'+
    '<div class="vehicle-detail-grid">'+
    '<div><span>Fahrzeugnummer</span><strong>'+number(v.fleet_number)+'</strong></div>'+
    '<div><span>Fahrzeugtyp</span><strong>'+safe(types[v.vehicle_type]||v.vehicle_type)+'</strong></div>'+
    '<div><span>Antrieb</span><strong>'+safe(drives[v.propulsion]||v.propulsion)+'</strong></div>'+
    '<div><span>Status</span><strong>'+safe(labels[v.status]||v.status)+'</strong></div></div>'+
    '<div class="vehicle-subsection"><div class="vehicle-subheading"><h3>Stammdaten und Standort</h3><span>'+'Direkt bearbeitbar'+'</span></div>'+editFields+'</div>'+
    '<div class="vehicle-subsection"><div class="vehicle-subheading"><h3>Wartungshistorie</h3><span id="maintenance-count">Wird geladen …</span></div>'+
    '<form id="maintenance-form" class="maintenance-form">'+
      '<label>Datum<input name="maintenance_date" type="date" required></label>'+
      '<label>Art<select name="maintenance_type"><option value="inspection">Inspektion</option><option value="service">Wartung / Service</option><option value="repair">Reparatur</option><option value="safety_check">Sicherheitsprüfung</option><option value="cleaning">Reinigung</option><option value="other">Sonstiges</option></select></label>'+
      '<label>Kilometerstand<input name="odometer_km" type="number" min="0" placeholder="Optional"></label>'+
      '<label>Nächster Termin<input name="next_due_date" type="date"></label>'+
      '<label class="form-wide">Beschreibung<input name="description" maxlength="1000" required placeholder="Durchgeführte Arbeiten / Feststellungen"></label>'+
      '<label class="form-wide">Ausgeführt durch<input name="performed_by" maxlength="120" placeholder="Werkstatt / Dienstleister (optional)"></label>'+
      '<div class="form-actions"><button class="primary-button" type="submit">Wartungseintrag hinzufügen</button></div></form>'+
    '<div id="maintenance-list" class="maintenance-list"><div class="vehicle-detail-empty">Wartungseinträge werden geladen …</div></div></div>';
  const masterForm=$("vehicle-master-form");
  if(masterForm)masterForm.addEventListener("submit",saveVehicleMaster);
  const maintenanceForm=$("maintenance-form");
  if(maintenanceForm)maintenanceForm.addEventListener("submit",saveMaintenance);
  loadMaintenance(id);
}
async function saveVehicleMaster(event){
  event.preventDefault();
  const form=event.currentTarget,fd=new FormData(form),id=fleet.selected;
  const payload={
    manufacturer:String(fd.get("manufacturer")||"").trim()||null,
    model:String(fd.get("model")||"").trim()||null,
    year_of_manufacture:fd.get("year_of_manufacture")?Number(fd.get("year_of_manufacture")):null,
    capacity:fd.get("capacity")?Number(fd.get("capacity")):null,
    propulsion:String(fd.get("propulsion")),
    depot_id:String(fd.get("depot_id")||"")||null,
    notes:String(fd.get("notes")||"").trim()||null,
    updated_at:new Date().toISOString()
  };
  if(payload.year_of_manufacture!==null&&(payload.year_of_manufacture<1950||payload.year_of_manufacture>2100)){feedback("Bitte ein gültiges Baujahr eingeben.",true);return;}
  const button=form.querySelector("button[type=submit]");button.disabled=true;button.textContent="Speichert …";
  const {error}=await window.avgSupabase.from("avg_vehicles").update(payload).eq("id",id);
  button.disabled=false;button.textContent="Stammdaten speichern";
  if(error){feedback("Stammdaten konnten nicht gespeichert werden: "+error.message,true);return;}
  feedback("Stammdaten und Standort wurden gespeichert.");
  await loadVehicles();
}
const maintenanceLabels={inspection:"Inspektion",service:"Wartung / Service",repair:"Reparatur",safety_check:"Sicherheitsprüfung",cleaning:"Reinigung",other:"Sonstiges"};
async function loadMaintenance(vehicleId){
  const {data,error}=await window.avgSupabase.from("avg_maintenance_records").select("id,maintenance_date,maintenance_type,description,odometer_km,next_due_date,performed_by").eq("vehicle_id",vehicleId).order("maintenance_date",{ascending:false});
  if(fleet.selected!==vehicleId)return;
  const list=$("maintenance-list");if(!list)return;
  if(error){list.innerHTML='<div class="vehicle-detail-empty">Wartungshistorie konnte nicht geladen werden: '+safe(error.message)+'</div>';return;}
  $("maintenance-count").textContent=(data||[]).length+" Einträge";
  if(!data?.length){list.innerHTML='<div class="vehicle-detail-empty">Noch keine Wartungseinträge vorhanden.</div>';return;}
  list.innerHTML=data.map(item=>'<article class="maintenance-entry"><div class="maintenance-entry-head"><strong>'+safe(maintenanceLabels[item.maintenance_type]||item.maintenance_type)+'</strong><time>'+safe(item.maintenance_date)+'</time></div><p>'+safe(item.description)+'</p><div class="maintenance-meta">'+(item.odometer_km!==null?'Kilometerstand: '+item.odometer_km.toLocaleString("de-DE")+' km · ':'')+(item.next_due_date?'Nächster Termin: '+safe(item.next_due_date)+' · ':'')+(item.performed_by?'Ausgeführt durch: '+safe(item.performed_by):'')+'</div></article>').join("");
}
async function saveMaintenance(event){
  event.preventDefault();
  const form=event.currentTarget,fd=new FormData(form),vehicle=fleet.rows.find(v=>v.id===fleet.selected);if(!vehicle)return;
  const payload={
    operator_id:vehicle.operator_id,vehicle_id:vehicle.id,
    maintenance_date:String(fd.get("maintenance_date")),
    maintenance_type:String(fd.get("maintenance_type")),
    description:String(fd.get("description")||"").trim(),
    odometer_km:fd.get("odometer_km")?Number(fd.get("odometer_km")):null,
    next_due_date:String(fd.get("next_due_date")||"")||null,
    performed_by:String(fd.get("performed_by")||"").trim()||null,
  };
  const button=form.querySelector("button[type=submit]");button.disabled=true;button.textContent="Speichert …";
  const {error}=await window.avgSupabase.from("avg_maintenance_records").insert(payload);
  button.disabled=false;button.textContent="Wartungseintrag hinzufügen";
  if(error){feedback("Wartungseintrag konnte nicht gespeichert werden: "+error.message,true);return;}
  form.reset();feedback("Wartungseintrag wurde gespeichert.");loadMaintenance(vehicle.id);
}
async function loadVehicles(){
  if(!window.avgSupabase){$("vehicle-load-status").textContent="Datenbank nicht verbunden";return;}
  if(fleet.loading)return;fleet.loading=true;$("vehicle-load-status").textContent="Lade Fahrzeugbestand …";
  const {data:depots}=await window.avgSupabase.from("avg_depots").select("id,name").order("name");
  fleet.depots=depots||[];
  const {data,error}=await window.avgSupabase.from("avg_vehicles").select("id,operator_id,fleet_number,mode,vehicle_type,propulsion,status,manufacturer,model,year_of_manufacture,capacity,notes,depot_id,avg_depots(name)").order("fleet_number");
  fleet.loading=false;
  if(error){$("vehicle-load-status").textContent="Ladefehler";$("vehicle-table-body").innerHTML='<tr><td colspan="7" class="table-empty">Fahrzeugbestand konnte nicht geladen werden: '+safe(error.message)+'</td></tr>';feedback(error.message,true);return;}
  fleet.rows=data||[];$("vehicle-load-status").textContent=fleet.rows.length+" Fahrzeuge geladen";summary();renderRows();feedback("Fahrzeugbestand erfolgreich aus Supabase geladen.");
  if(fleet.selected)showDetails(fleet.selected);
}
async function saveStatus(id,status){
  const v=fleet.rows.find(row=>row.id===id);if(!v)return;const old=v.status;v.status=status;renderRows();feedback("Status wird gespeichert …");
  const {error}=await window.avgSupabase.from("avg_vehicles").update({status,updated_at:new Date().toISOString()}).eq("id",id);
  if(error){v.status=old;renderRows();feedback("Speichern fehlgeschlagen: "+error.message,true);return;}
  summary();if(fleet.selected===id)showDetails(id);feedback("Status für Fahrzeug "+number(v.fleet_number)+" gespeichert.");
}
$("vehicle-auth-state").textContent="Direktzugriff – keine Anmeldung erforderlich.";
$("vehicle-permission-note").textContent="Änderungen werden direkt in der AVG-Datenbank gespeichert.";
$("vehicle-search").addEventListener("input",renderRows);
$("vehicle-mode-filter").addEventListener("change",renderRows);
$("vehicle-status-filter").addEventListener("change",renderRows);
if(window.avgSupabase){loadVehicles();}
if("serviceWorker" in navigator&&location.protocol!=="file:")window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(()=>{}));



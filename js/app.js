const tabs = document.querySelectorAll(".tab");
const views = document.querySelectorAll(".view");
function openView(name) {
  tabs.forEach(tab => tab.classList.toggle("active", tab.dataset.view === name));
  views.forEach(view => view.classList.toggle("active", view.id === "view-" + name));
  if (name === "vehicles") loadVehicles();
}
tabs.forEach(tab => tab.addEventListener("click", () => openView(tab.dataset.view)));
document.querySelectorAll("[data-open]").forEach(button => button.addEventListener("click", () => openView(button.dataset.open)));

let running = false, simulationSeconds = 18000, timer = null;
const clock = document.getElementById("simulation-clock");
const state = document.getElementById("simulation-state");
const startButton = document.getElementById("start-simulation");
function renderClock() {
  const h=String(Math.floor(simulationSeconds/3600)).padStart(2,"0");
  const m=String(Math.floor((simulationSeconds%3600)/60)).padStart(2,"0");
  const s=String(simulationSeconds%60).padStart(2,"0");
  clock.textContent=h+":"+m+":"+s;
}
startButton.addEventListener("click",()=>{
  running=!running;
  startButton.textContent=running?"Simulation anhalten":"Simulation fortsetzen";
  state.textContent=running?"Läuft":"Angehalten";
  if(running) timer=window.setInterval(()=>{simulationSeconds++;renderClock();},1000);
  else window.clearInterval(timer);
});
renderClock();

const $=id=>document.getElementById(id);
const fleet={rows:[],selected:null,session:null,loading:false};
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
    return '<tr class="vehicle-row'+(fleet.selected===v.id?" selected-row":"")+'"><td class="fleet-number">'+number(v.fleet_number)+'</td><td>'+(v.mode==="bus"?"Bus":"Straßenbahn")+'</td><td>'+safe(types[v.vehicle_type]||v.vehicle_type)+'</td><td>'+safe(drives[v.propulsion]||v.propulsion)+'</td><td>'+safe(v.avg_depots?.name||"—")+'</td><td><select class="vehicle-status-select" data-status-for="'+v.id+'"'+(fleet.session?"":" disabled")+' aria-label="Status Fahrzeug '+number(v.fleet_number)+'">'+opts+'</select></td><td><button class="text-button" data-detail-id="'+v.id+'">Details</button></td></tr>';
  }).join("");
  document.querySelectorAll("[data-detail-id]").forEach(b=>b.addEventListener("click",()=>showDetails(b.dataset.detailId)));
  document.querySelectorAll("[data-status-for]").forEach(s=>s.addEventListener("change",()=>saveStatus(s.dataset.statusFor,s.value)));
}
function showDetails(id){
  const v=fleet.rows.find(row=>row.id===id);if(!v)return;fleet.selected=id;renderRows();
  $("vehicle-detail-panel").innerHTML='<div class="panel-heading"><div><h2>Fahrzeug '+number(v.fleet_number)+'</h2><p>Stammdaten und aktueller Betriebszustand</p></div><span class="panel-tag">'+(v.mode==="bus"?"BUS":"STRASSENBAHN")+'</span></div><div class="vehicle-detail-grid">'+
  '<div><span>Fahrzeugnummer</span><strong>'+number(v.fleet_number)+'</strong></div><div><span>Fahrzeugtyp</span><strong>'+safe(types[v.vehicle_type]||v.vehicle_type)+'</strong></div><div><span>Antrieb</span><strong>'+safe(drives[v.propulsion]||v.propulsion)+'</strong></div><div><span>Status</span><strong>'+safe(labels[v.status]||v.status)+'</strong></div>'+
  '<div><span>Hersteller</span><strong>'+safe(v.manufacturer||"Noch nicht hinterlegt")+'</strong></div><div><span>Modell</span><strong>'+safe(v.model||"Noch nicht hinterlegt")+'</strong></div><div><span>Kapazität</span><strong>'+(v.capacity??"Noch nicht hinterlegt")+'</strong></div><div><span>Betriebshof</span><strong>'+safe(v.avg_depots?.name||"Nicht zugewiesen")+'</strong></div><div class="detail-wide"><span>Bemerkungen</span><strong>'+safe(v.notes||"Keine Bemerkungen hinterlegt.")+'</strong></div></div>';
}
async function loadVehicles(){
  if(!window.avgSupabase){$("vehicle-load-status").textContent="Datenbank nicht verbunden";return;}
  if(fleet.loading)return;fleet.loading=true;$("vehicle-load-status").textContent="Lade Fahrzeugbestand …";
  const {data,error}=await window.avgSupabase.from("avg_vehicles").select("id,fleet_number,mode,vehicle_type,propulsion,status,manufacturer,model,capacity,notes,depot_id,avg_depots(name)").order("fleet_number");
  fleet.loading=false;
  if(error){$("vehicle-load-status").textContent="Ladefehler";$("vehicle-table-body").innerHTML='<tr><td colspan="7" class="table-empty">Fahrzeugbestand konnte nicht geladen werden: '+safe(error.message)+'</td></tr>';feedback(error.message,true);return;}
  fleet.rows=data||[];$("vehicle-load-status").textContent=fleet.rows.length+" Fahrzeuge geladen";summary();renderRows();feedback("Fahrzeugbestand erfolgreich aus Supabase geladen.");
  if(fleet.selected)showDetails(fleet.selected);
}
async function saveStatus(id,status){
  if(!fleet.session){feedback("Bitte zuerst mit einem berechtigten AVG-Konto anmelden.",true);renderRows();return;}
  const v=fleet.rows.find(row=>row.id===id);if(!v)return;const old=v.status;v.status=status;renderRows();feedback("Status wird gespeichert …");
  const {error}=await window.avgSupabase.from("avg_vehicles").update({status,updated_at:new Date().toISOString()}).eq("id",id);
  if(error){v.status=old;renderRows();feedback("Speichern fehlgeschlagen: "+error.message,true);return;}
  summary();if(fleet.selected===id)showDetails(id);feedback("Status für Fahrzeug "+number(v.fleet_number)+" gespeichert.");
}
async function refreshAuth(){
  const {data}=await window.avgSupabase.auth.getSession();fleet.session=data.session;
  $("vehicle-auth-state").textContent=fleet.session?"Angemeldet: "+(fleet.session.user.email||"AVG-Konto"):"Nicht angemeldet – Fahrzeugdaten können angesehen werden.";
  $("vehicle-login-form").classList.toggle("hidden",Boolean(fleet.session));$("vehicle-logout").classList.toggle("hidden",!fleet.session);
  $("vehicle-permission-note").textContent=fleet.session?"Statusänderungen benötigen die AVG-Rolle Admin, Betriebsleitung oder Disposition.":"Änderungen sind nur mit berechtigtem AVG-Konto möglich.";
  renderRows();
}
$("vehicle-login-form").addEventListener("submit",async e=>{
  e.preventDefault();const button=$("vehicle-login-form").querySelector("button");button.disabled=true;button.textContent="Anmeldung …";
  const {error}=await window.avgSupabase.auth.signInWithPassword({email:$("vehicle-email").value.trim(),password:$("vehicle-password").value});
  button.disabled=false;button.textContent="Anmelden";
  if(error)feedback("Anmeldung fehlgeschlagen: "+error.message,true);else{$("vehicle-password").value="";await refreshAuth();feedback("Anmeldung erfolgreich.");}
});
$("vehicle-logout").addEventListener("click",async()=>{
  const {error}=await window.avgSupabase.auth.signOut();if(error)feedback("Abmeldung fehlgeschlagen: "+error.message,true);else{await refreshAuth();feedback("Du wurdest abgemeldet.");}
});
$("vehicle-search").addEventListener("input",renderRows);
$("vehicle-mode-filter").addEventListener("change",renderRows);
$("vehicle-status-filter").addEventListener("change",renderRows);
if(window.avgSupabase){
  window.avgSupabase.auth.onAuthStateChange((_event,session)=>{fleet.session=session;refreshAuth();});
  refreshAuth();
}
if("serviceWorker" in navigator&&location.protocol!=="file:")window.addEventListener("load",()=>navigator.serviceWorker.register("./service-worker.js").catch(()=>{}));

(() => {
  const $ = id => document.getElementById(id);
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = {
    lines: [], stops: [], selectedLine: null, routeStops: [],
    map: null, routeLayer: null, stopLayer: null, autoRoadRoutingStarted:false,
    draftPoints: [], draftActive: false, drawing: false, initialized: false, pendingPoint: null, routing:false
  };
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const lineStatus = {draft:"Entwurf",active:"Aktiv",archived:"Archiviert"};
  const modeName = mode => mode === "tram" ? "Straßenbahn" : "Bus";
  const say = (id, message, error=false) => { const el=$(id); if(el){el.textContent=message;el.classList.toggle("feedback-error",error);} };
  const selected = () => state.lines.find(line => line.id === state.selectedLine) || null;
  const direction = () => Number($("network-direction").value || 1);
  const routeGeometry = line => line?.route_geometry && typeof line.route_geometry === "object" ? line.route_geometry : {"1":[],"2":[]};

  async function loadNetwork() {
    if (!window.avgSupabase) { $("network-status").textContent="Datenbank nicht verbunden"; return; }
    $("network-status").textContent="Lade Netzbestand …";
    const [linesResult, stopsResult] = await Promise.all([
      window.avgSupabase.from("avg_lines").select("*").order("mode").order("line_number"),
      window.avgSupabase.from("avg_stops").select("*").order("name")
    ]);
    if (linesResult.error || stopsResult.error) {
      $("network-status").textContent="Ladefehler";
      say("network-line-feedback", linesResult.error?.message || stopsResult.error?.message, true);
      return;
    }
    state.lines=linesResult.data||[]; state.stops=stopsResult.data||[];
    const dashboardLineCount=$("dashboard-line-count"); if(dashboardLineCount) dashboardLineCount.textContent=state.lines.length;
    const dashboardLineSummary=$("dashboard-line-summary"); if(dashboardLineSummary) dashboardLineSummary.textContent=state.lines.filter(x=>x.status==="active").length+" aktiv · "+state.lines.filter(x=>x.status==="draft").length+" Entwürfe";
    $("network-status").textContent="Netzdaten geladen";
    renderLineList(); renderStopList(); renderStopPicker();
    if(state.selectedLine && state.lines.some(x=>x.id===state.selectedLine)) await selectLine(state.selectedLine);
    else if(state.selectedLine) state.selectedLine=null;
    renderMap();
    // In dieser Ausbauphase ausschließlich Buslinien routen.
    // Auch neue Buslinien im Status "Entwurf" erhalten beim Öffnen eine Straßen-Geometrie.
    // Straßenbahnlinien bleiben unverändert.
    if(!state.autoRoadRoutingStarted){
      state.autoRoadRoutingStarted=true;
      window.setTimeout(()=>routeAllLinesOnRoad(true),700);
    }
  }

  function renderLineList() {
    const q=$("network-line-search").value.trim().toLowerCase();
    const mode=$("network-mode-filter").value;
    const rows=state.lines.filter(line => (mode==="all"||line.mode===mode) && (!q||[line.line_number,line.name,modeName(line.mode)].join(" ").toLowerCase().includes(q)));
    $("network-line-count").textContent=state.lines.length+" Linien";
    if(!rows.length){$("network-line-list").innerHTML='<div class="vehicle-detail-empty">Keine Linien vorhanden. Lege die erste AVG-Linie an.</div>';return;}
    $("network-line-list").innerHTML=rows.map(line=>'<button class="network-line-item '+(state.selectedLine===line.id?'selected':'')+'" data-line-id="'+line.id+'"><span class="network-line-badge" style="--line-color:'+esc(line.color||"#416b98")+'">'+esc(line.line_number)+'</span><span class="network-line-copy"><strong>'+esc(line.name||modeName(line.mode))+'</strong><small>'+modeName(line.mode)+' · '+lineStatus[line.status]+'</small></span><span class="network-line-chevron">›</span></button>').join("");
    document.querySelectorAll("[data-line-id]").forEach(button=>button.addEventListener("click",()=>selectLine(button.dataset.lineId)));
  }

  function fillLineForm(line) {
    const form=$("network-line-form"); form.classList.remove("hidden"); $("network-empty-editor").classList.add("hidden");
    $("network-editor-title").textContent=line?"Linie "+line.line_number+" bearbeiten":"Neue Linie anlegen";
    $("network-editor-subtitle").textContent=line?"Linienstammdaten und Fahrtrichtungen":"Lege die Stammdaten der neuen Linie fest.";
    form.elements.line_number.value=line?.line_number||"";
    form.elements.mode.value=line?.mode||"bus";
    form.elements.name.value=line?.name||"";
    form.elements.color.value=line?.color||"#416b98";
    form.elements.status.value=line?.status||"draft";
    form.elements.direction_1_name.value=line?.direction_1_name||"";
    form.elements.direction_2_name.value=line?.direction_2_name||"";
  }

  function clearLineEditor() {
    state.selectedLine=null; state.routeStops=[]; state.draftPoints=[]; state.draftActive=false; state.drawing=false;
    $("network-line-form").classList.add("hidden"); $("network-empty-editor").classList.remove("hidden");
    $("network-editor-title").textContent="Linieneditor"; $("network-editor-subtitle").textContent="Wähle eine Linie aus oder lege eine neue an.";
    $("network-direction").disabled=true; $("network-draw-route").disabled=true; $("network-clear-route").disabled=true; $("network-save-route").disabled=true;
    $("network-stop-picker").disabled=true; $("network-add-stop").disabled=true; $("network-auto-sort-stops").disabled=true;
    $("network-route-stops").innerHTML='<tr><td colspan="4" class="table-empty">Keine Linie ausgewählt.</td></tr>';
    $("network-stop-count").textContent="0 HALTESTELLEN"; $("network-map-hint").textContent="Wähle zuerst eine Linie.";
    renderLineList(); renderMap();
  }

  async function selectLine(id) {
    state.selectedLine=id; state.drawing=false; state.draftPoints=[];
    const line=selected(); if(!line)return;
    fillLineForm(line);
    $("network-direction").disabled=false; $("network-draw-route").disabled=false; $("network-clear-route").disabled=false; $("network-save-route").disabled=false;$("network-route-road").disabled=false;
    $("network-stop-picker").disabled=false; $("network-add-stop").disabled=false; $("network-auto-sort-stops").disabled=false;
    $("network-direction").value="1";
    renderLineList(); renderStopPicker();
    await loadRouteStops(); renderMap();
    if(state.map) setTimeout(()=>state.map.invalidateSize(),100);
  }

  async function loadRouteStops() {
    const {data,error}=await window.avgSupabase.from("avg_line_stops")
      .select("id,line_id,stop_id,direction,stop_sequence,distance_from_start_m,avg_stops(id,name,public_code,latitude,longitude,wheelchair_accessible)")
      .eq("line_id",state.selectedLine).eq("direction",direction()).order("stop_sequence");
    if(error){say("network-line-feedback","Haltestellenfolge konnte nicht geladen werden: "+error.message,true);return;}
    state.routeStops=data||[]; renderRouteStops(); renderMap();
  }

  function renderRouteStops() {
    const rows=state.routeStops;
    $("network-stop-count").textContent=rows.length+" HALTESTELLEN";
    if(!rows.length){$("network-route-stops").innerHTML='<tr><td colspan="4" class="table-empty">Noch keine Haltestellen zugeordnet.</td></tr>';return;}
    $("network-route-stops").innerHTML=rows.map((row,index)=>'<tr><td>'+(index+1)+'</td><td><strong>'+esc(row.avg_stops?.name||"Unbekannt")+'</strong>'+(row.avg_stops?.wheelchair_accessible?'<small class="network-accessible">Barrierefrei</small>':'')+'</td><td>'+esc(row.avg_stops?.public_code||"—")+'</td><td><div class="network-row-actions"><button class="text-button" data-move-stop="up" data-row-id="'+row.id+'" '+(index===0?'disabled':'')+' aria-label="Nach oben">↑</button><button class="text-button" data-move-stop="down" data-row-id="'+row.id+'" '+(index===rows.length-1?'disabled':'')+' aria-label="Nach unten">↓</button><button class="text-button danger-text" data-remove-stop="'+row.id+'">Entfernen</button></div></td></tr>').join("");
    document.querySelectorAll("[data-remove-stop]").forEach(button=>button.addEventListener("click",()=>removeRouteStop(button.dataset.removeStop)));
    document.querySelectorAll("[data-move-stop]").forEach(button=>button.addEventListener("click",()=>moveRouteStop(button.dataset.rowId,button.dataset.moveStop)));
  }

  function renderStopPicker() {
    const picker=$("network-stop-picker"), current=picker.value;
    picker.innerHTML='<option value="">Haltestelle auswählen …</option>'+state.stops.map(stop=>'<option value="'+stop.id+'">'+esc(stop.name)+(stop.public_code?' · '+esc(stop.public_code):"")+'</option>').join("");
    if(state.stops.some(stop=>stop.id===current))picker.value=current;
  }

  function renderStopList() {
    $("network-stop-total").textContent=state.stops.length+" HALTESTELLEN";
    if(!state.stops.length){$("network-stop-table").innerHTML='<tr><td colspan="4" class="table-empty">Noch keine Haltestellen angelegt.</td></tr>';return;}
    $("network-stop-table").innerHTML=state.stops.map(stop=>'<tr><td><strong>'+esc(stop.name)+'</strong></td><td>'+esc(stop.public_code||"—")+'</td><td>'+((stop.latitude!=null&&stop.longitude!=null)?Number(stop.latitude).toFixed(5)+", "+Number(stop.longitude).toFixed(5):"Nicht verortet")+'</td><td>'+(stop.wheelchair_accessible?"Ja":"Nein")+'</td></tr>').join("");
  }

  function initMap() {
    if(state.map || !window.L) return;
    $("network-map").innerHTML="";
    state.map=L.map("network-map",{zoomControl:true}).setView([53.256,7.927],11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(state.map);
    state.routeLayer=L.layerGroup().addTo(state.map);
    state.stopLayer=L.layerGroup().addTo(state.map);
    state.map.on("click",event=>{
      const point=[Number(event.latlng.lat.toFixed(6)),Number(event.latlng.lng.toFixed(6))];
      if(state.drawing){state.draftPoints.push(point);renderMap();$("network-map-hint").textContent=state.draftPoints.length+" Streckenpunkte gesetzt. Weitere Punkte anklicken oder speichern.";return;}
      state.pendingPoint=point;
      $("network-stop-form").classList.remove("hidden");
      $("network-stop-form").elements.latitude.value=point[0];
      $("network-stop-form").elements.longitude.value=point[1];
      $("network-map-hint").textContent="Standort übernommen: "+point[0].toFixed(5)+", "+point[1].toFixed(5);
      $("network-stop-form").scrollIntoView({behavior:"smooth",block:"nearest"});
    });
    renderMap();
  }

  function renderMap() {
    if(!state.map || !state.routeLayer || !state.stopLayer)return;
    state.routeLayer.clearLayers(); state.stopLayer.clearLayers();
    const line=selected(), dir=direction(), color=(/^#[0-9a-f]{6}$/i.test(line?.color||"")?line.color:"#416b98");
    if(line){
      const geometry=routeGeometry(line);
      const points=state.draftActive?state.draftPoints:routePointsForDirection(line,dir);
      if(points.length>1)L.polyline(points,{color,weight:5,opacity:.9,lineJoin:"round"}).addTo(state.routeLayer);
      points.forEach((point,index)=>L.circleMarker(point,{radius:index===0?7:5,color:"#fff",weight:2,fillColor:color,fillOpacity:1}).bindTooltip("Streckenpunkt "+(index+1)).addTo(state.routeLayer));
      state.routeStops.forEach((row,index)=>{
        const stop=row.avg_stops;if(stop?.latitude==null||stop?.longitude==null)return;
        L.marker([stop.latitude,stop.longitude]).bindPopup("<strong>"+esc(stop.name)+"</strong><br>Haltestelle "+(index+1)).addTo(state.stopLayer);
      });
      if(!state.drawing && points.length>1)state.map.fitBounds(points,{padding:[25,25]});
    } else {
      state.stops.forEach(stop=>{if(stop.latitude!=null&&stop.longitude!=null)L.circleMarker([stop.latitude,stop.longitude],{radius:5,color:"#fff",weight:2,fillColor:"#416b98",fillOpacity:1}).bindTooltip(esc(stop.name)).addTo(state.stopLayer);});
    }
  }

  async function saveLine(event) {
    event.preventDefault();
    const form=event.currentTarget, fd=new FormData(form);
    const lineNumber=String(fd.get("line_number")||"").trim(), mode=String(fd.get("mode"));
    if(mode==="bus"&&!/^1\d{2}$/.test(lineNumber)){say("network-line-feedback","Buslinien müssen im 100er-Bereich liegen (z. B. 100).",true);return;}
    if(mode==="tram"&&!/^[1-9]$/.test(lineNumber)){say("network-line-feedback","Straßenbahnlinien erhalten eine einstellige Liniennummer (1–9).",true);return;}
    const payload={operator_id:operatorId,line_number:lineNumber,mode,name:String(fd.get("name")||"").trim()||null,color:String(fd.get("color")||"#416b98"),status:String(fd.get("status")),direction_1_name:String(fd.get("direction_1_name")||"").trim()||null,direction_2_name:String(fd.get("direction_2_name")||"").trim()||null,updated_at:new Date().toISOString()};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="Speichert …";
    let result;
    if(state.selectedLine) result=await window.avgSupabase.from("avg_lines").update(payload).eq("id",state.selectedLine).select().single();
    else result=await window.avgSupabase.from("avg_lines").insert({...payload,route_geometry:{"1":[],"2":[]}}).select().single();
    button.disabled=false;button.textContent="Linie speichern";
    if(result.error){say("network-line-feedback","Speichern fehlgeschlagen: "+result.error.message,true);return;}
    const id=result.data.id; say("network-line-feedback","Linie wurde gespeichert.");
    await loadNetwork(); await selectLine(id);
  }

  async function createStop(event) {
    event.preventDefault();
    const form=event.currentTarget,fd=new FormData(form);
    const name=String(fd.get("name")||"").trim();
    const lat=String(fd.get("latitude")||"").trim(),lng=String(fd.get("longitude")||"").trim();
    if((lat&&!lng)||(!lat&&lng)){say("network-stop-feedback","Bitte beide Koordinaten angeben.",true);return;}
    const payload={operator_id:operatorId,name,public_code:String(fd.get("public_code")||"").trim()||null,latitude:lat?Number(lat):null,longitude:lng?Number(lng):null,wheelchair_accessible:fd.get("wheelchair_accessible")==="on"};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;button.textContent="Speichert …";
    const {data,error}=await window.avgSupabase.from("avg_stops").insert(payload).select().single();
    button.disabled=false;button.textContent="Haltestelle speichern";
    if(error){say("network-stop-feedback","Haltestelle konnte nicht gespeichert werden: "+error.message,true);return;}
    form.reset();form.classList.add("hidden");state.pendingPoint=null;
    say("network-stop-feedback","Haltestelle "+data.name+" wurde gespeichert.");
    await loadNetwork();
  }

  async function addRouteStop() {
    const stopId=$("network-stop-picker").value;
    if(!state.selectedLine||!stopId){say("network-line-feedback","Bitte eine Haltestelle auswählen.",true);return;}
    if(state.routeStops.some(row=>row.stop_id===stopId)){say("network-line-feedback","Diese Haltestelle ist der Fahrtrichtung bereits zugeordnet.",true);return;}
    const max=state.routeStops.reduce((n,row)=>Math.max(n,row.stop_sequence),0);
    const {error}=await window.avgSupabase.from("avg_line_stops").insert({line_id:state.selectedLine,stop_id:stopId,direction:direction(),stop_sequence:max+1});
    if(error){say("network-line-feedback","Zuordnung fehlgeschlagen: "+error.message,true);return;}
    await loadRouteStops();say("network-line-feedback","Haltestelle wurde der Fahrtrichtung hinzugefügt.");
  }

  async function removeRouteStop(id) {
    const {error}=await window.avgSupabase.from("avg_line_stops").delete().eq("id",id);
    if(error){say("network-line-feedback","Entfernen fehlgeschlagen: "+error.message,true);return;}
    await loadRouteStops();
  }

  async function moveRouteStop(id, move) {
    const index=state.routeStops.findIndex(row=>row.id===id), next=index+(move==="up"?-1:1);
    if(index<0||next<0||next>=state.routeStops.length)return;
    const a=state.routeStops[index],b=state.routeStops[next];
    const first=await window.avgSupabase.from("avg_line_stops").update({stop_sequence:-999999}).eq("id",a.id);
    if(first.error){say("network-line-feedback",first.error.message,true);return;}
    const second=await window.avgSupabase.from("avg_line_stops").update({stop_sequence:a.stop_sequence}).eq("id",b.id);
    if(second.error){say("network-line-feedback",second.error.message,true);return;}
    const third=await window.avgSupabase.from("avg_line_stops").update({stop_sequence:b.stop_sequence}).eq("id",a.id);
    if(third.error){say("network-line-feedback",third.error.message,true);return;}
    await loadRouteStops();
  }

  function routePointsForDirection(line, dir) {
    const geometry=routeGeometry(line);
    const own=geometry[String(dir)];
    if(Array.isArray(own)&&own.length>1)return own;
    if(Number(dir)===2 && Array.isArray(geometry["1"]) && geometry["1"].length>1)return [...geometry["1"]].reverse();
    return Array.isArray(own)?own:[];
  }

  // Project each stop onto the nearest segment and calculate its distance along the route.
  function projectStopAlongRoute(stop, points) {
    const lat=Number(stop.latitude), lon=Number(stop.longitude);
    if(!Number.isFinite(lat)||!Number.isFinite(lon))return null;
    const lat0=points.reduce((sum,p)=>sum+Number(p[0]),0)/points.length;
    const cosLat=Math.cos(lat0*Math.PI/180);
    const xy=point=>({x:Number(point[1])*111320*cosLat,y:Number(point[0])*110540});
    const target=xy([lat,lon]);
    let travelled=0,best=null;
    for(let i=0;i<points.length-1;i++){
      const a=xy(points[i]),b=xy(points[i+1]);
      const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
      const segmentLength=Math.sqrt(len2);
      if(segmentLength<0.01)continue;
      const t=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.y-a.y)*dy)/len2));
      const px=a.x+t*dx,py=a.y+t*dy;
      const distance=Math.hypot(target.x-px,target.y-py);
      const along=travelled+t*segmentLength;
      if(!best||distance<best.distance)best={distance,along};
      travelled+=segmentLength;
    }
    return best;
  }

  async function autoSortRouteStops() {
    const line=selected();
    if(!line)return;
    const points=routePointsForDirection(line,direction());
    if(points.length<2){
      say("network-line-feedback","Für diese Fahrtrichtung ist noch kein Streckenverlauf gespeichert. Zeichne zuerst die Strecke auf der Karte und speichere sie.",true);
      return;
    }
    if(!state.routeStops.length){
      say("network-line-feedback","Dieser Fahrtrichtung sind noch keine Haltestellen zugeordnet.",true);
      return;
    }
    const projected=state.routeStops.map(row=>{
      const stop=row.avg_stops||{};
      return {row,stop,position:projectStopAlongRoute(stop,points)};
    });
    const missing=projected.filter(item=>!item.position);
    if(missing.length){
      say("network-line-feedback","Automatische Sortierung nicht möglich: "+missing.map(x=>x.stop.name||"Unbekannte Haltestelle").join(", ")+" hat keine gültigen Koordinaten.",true);
      return;
    }
    const tooFar=projected.filter(item=>item.position.distance>300);
    if(tooFar.length){
      say("network-line-feedback","Diese Haltestellen liegen mehr als 300 m von der Streckenlinie entfernt: "+tooFar.map(x=>x.stop.name).join(", ")+". Bitte Standort oder Streckenverlauf prüfen.",true);
      return;
    }
    const sorted=projected.sort((a,b)=>a.position.along-b.position.along);
    const unchanged=sorted.every((item,index)=>item.row.id===state.routeStops[index].id);
    if(unchanged){
      say("network-line-feedback","Die Haltestellen sind bereits in der richtigen Reihenfolge.");
      return;
    }
    const button=$("network-auto-sort-stops");
    button.disabled=true;button.textContent="Sortiere …";
    const maxSequence=Math.max(0,...state.routeStops.map(row=>Number(row.stop_sequence)||0));
    const offset=maxSequence+1000;
    // Move all existing sequence values out of the active range first to respect the UNIQUE constraint.
    for(let i=0;i<state.routeStops.length;i++){
      const {error}=await window.avgSupabase.from("avg_line_stops").update({stop_sequence:offset+i+1}).eq("id",state.routeStops[i].id);
      if(error){
        button.disabled=false;button.textContent="Automatisch sortieren";
        say("network-line-feedback","Sortierung konnte nicht vorbereitet werden: "+error.message,true);
        await loadRouteStops();return;
      }
    }
    for(let i=0;i<sorted.length;i++){
      const {error}=await window.avgSupabase.from("avg_line_stops").update({stop_sequence:i+1,distance_from_start_m:Math.round(sorted[i].position.along)}).eq("id",sorted[i].row.id);
      if(error){
        button.disabled=false;button.textContent="Automatisch sortieren";
        say("network-line-feedback","Die Reihenfolge wurde nur teilweise gespeichert: "+error.message+". Bitte erneut sortieren.",true);
        await loadRouteStops();return;
      }
    }
    button.disabled=false;button.textContent="Automatisch sortieren";
    await loadRouteStops();
    say("network-line-feedback","Haltestellen wurden anhand des Streckenverlaufs automatisch sortiert.");
  }

  const ROUTING_ENDPOINT="https://router.project-osrm.org/route/v1/driving/";
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function requestRoadGeometry(rows){
    // Jede Haltestelle der Linienfolge ist ein verbindlicher Routing-Wegpunkt.
    // OSRM muss die Wegpunkte in genau dieser Reihenfolge auf dem Straßennetz verbinden.
    const usable=rows.filter(row=>Number.isFinite(Number(row.avg_stops?.latitude))&&Number.isFinite(Number(row.avg_stops?.longitude)));
    if(usable.length<2)throw new Error("Mindestens zwei Haltestellen mit gültigen Koordinaten sind erforderlich.");
    if(usable.length>100)throw new Error("Zu viele Haltestellen für eine einzelne Routinganfrage.");
    const coords=usable.map(row=>Number(row.avg_stops.longitude).toFixed(6)+","+Number(row.avg_stops.latitude).toFixed(6)).join(";");
    const url=ROUTING_ENDPOINT+coords+"?overview=full&geometries=geojson&steps=false&continue_straight=true";
    let response=null, lastError=null;
    // Der öffentliche OSRM-Dienst begrenzt gelegentlich die Anfragerate.
    // Deshalb bei temporären Netz-/Serverfehlern mit wachsendem Abstand erneut versuchen.
    for(let attempt=0;attempt<4;attempt++){
      try{
        response=await fetch(url,{headers:{Accept:"application/json"}});
        if(response.ok)break;
        const status=response.status;
        if(status!==429&&status<500)throw new Error("Routingdienst antwortet mit HTTP "+status+".");
        lastError=new Error("Routingdienst antwortet mit HTTP "+status+".");
      }catch(error){
        lastError=error;
        if(error.message?.includes("HTTP ")&&!error.message.includes("HTTP 429")&&!/HTTP 5\\d\\d/.test(error.message))throw error;
      }
      if(attempt<3)await wait([2500,5000,9000][attempt]);
    }
    if(!response?.ok)throw new Error(lastError?.message||"Routingdienst nach mehreren Versuchen nicht erreichbar.");
    const result=await response.json();
    if(result.code!=="Ok"||!result.routes?.[0]?.geometry?.coordinates?.length)throw new Error("Keine durchgehende Straßenroute: "+(result.code||"unbekannter Routingfehler")+".");
    const route=result.routes[0];
    const maxSnap=Math.max(0,...(result.waypoints||[]).map(w=>Number(w.distance)||0));
    if(maxSnap>100)throw new Error("Haltestelle liegt "+Math.round(maxSnap)+" m vom nächsten routbaren Straßenpunkt entfernt. Koordinaten korrigieren (Grenze 100 m).");
    const points=route.geometry.coordinates.map(c=>[Number(c[1]),Number(c[0])]);
    if(points.length<Math.max(8,usable.length*2))throw new Error("Routingdienst lieferte nur "+points.length+" Geometriepunkte statt einer detaillierten Straßenroute. Alte Luftlinien-Geometrie bleibt erhalten.");
    const routeLength=Number(route.distance)||0;
    let stopDistance=0;
    for(let i=1;i<usable.length;i++){
      const a=usable[i-1].avg_stops,b=usable[i].avg_stops;
      const rad=Math.PI/180,dy=(Number(b.latitude)-Number(a.latitude))*111320,dx=(Number(b.longitude)-Number(a.longitude))*111320*Math.cos(Number(a.latitude)*rad);
      stopDistance+=Math.hypot(dx,dy);
    }
    if(routeLength<stopDistance*0.75)throw new Error("Straßenroute ist unplausibel kurz; Geometrie wurde verworfen.");
    return {points,distance:routeLength,duration:Number(route.duration)||0,maxSnap};
  }
  async function routeLineOnRoad(line,dirs=[1,2],force=false){
    const geometry={...routeGeometry(line)};
    const results=[];
    for(const dir of dirs){
      if(dir>dirs[0])await wait(1100);
      const {data,error}=await window.avgSupabase.from("avg_line_stops")
        .select("stop_id,stop_sequence,avg_stops(id,name,latitude,longitude)")
        .eq("line_id",line.id).eq("direction",dir).order("stop_sequence");
      if(error)throw error;
      let rows=data||[];
      if(rows.length<2){
        if(dir===2){
          const first=await window.avgSupabase.from("avg_line_stops").select("stop_id,stop_sequence,avg_stops(id,name,latitude,longitude)").eq("line_id",line.id).eq("direction",1).order("stop_sequence");
          if(first.error)throw first.error;
          rows=[...(first.data||[])].reverse();
        }else if(dir===1){
          const second=await window.avgSupabase.from("avg_line_stops").select("stop_id,stop_sequence,avg_stops(id,name,latitude,longitude)").eq("line_id",line.id).eq("direction",2).order("stop_sequence");
          if(second.error)throw second.error;
          rows=[...(second.data||[])].reverse();
        }
      }
      if(rows.length<2){results.push({dir,skipped:true,reason:"Keine Haltestellenfolge hinterlegt"});continue;}
      const existing=geometry[String(dir)];
      if(!force&&Array.isArray(existing)&&existing.length>rows.length+2){
        results.push({dir,skipped:true,reason:"Straßenroute bereits vorhanden"});
        continue;
      }
      const routed=await requestRoadGeometry(rows);
      geometry[String(dir)]=routed.points;
      if(dir===1&&!(data||[]).length&&rows.length>=2)geometry["1"]=routed.points;
      if(dir===2&&!(data||[]).length&&rows.length>=2)geometry["2"]=routed.points;

      // Jede Fahrtrichtung sofort sichern. Wenn die zweite Routinganfrage scheitert,
      // bleibt die bereits berechnete erste Richtung trotzdem erhalten.
      const {error:saveError}=await window.avgSupabase.from("avg_lines")
        .update({route_geometry:geometry,updated_at:new Date().toISOString()})
        .eq("id",line.id);
      if(saveError)throw saveError;
      line.route_geometry={...geometry};
      results.push({dir,distance:routed.distance,duration:routed.duration,points:routed.points.length});
    }
    if(!results.some(x=>!x.skipped)&&!results.some(x=>x.reason==="Straßenroute bereits vorhanden"))throw new Error("Für diese Linie ist keine routbare Haltestellenfolge vorhanden.");
    line.route_geometry={...geometry};
    return results;
  }
  async function routeSelectedLineOnRoad(){
    const line=selected();if(!line||state.routing)return;
    state.routing=true;
    const button=$("network-route-road");if(button){button.disabled=true;button.textContent="Berechne Straßenroute …";}
    try{
      const result=await routeLineOnRoad(line,[direction()],true);
      say("network-line-feedback","Straßenroute für Linie "+line.line_number+" berechnet und gespeichert ("+result.filter(x=>!x.skipped).map(x=>x.points+" Punkte").join(", ")+").");
      $("network-map-hint").textContent="Straßenverlauf gespeichert. Die Linie folgt jetzt dem Straßennetz.";
      renderMap();
      window.dispatchEvent(new CustomEvent("avg:network-routes-updated"));
    }catch(error){say("network-line-feedback","Straßenroute konnte nicht berechnet werden: "+error.message,true);}
    finally{state.routing=false;if(button){button.disabled=false;button.textContent="Straßenroute berechnen";}}
  }
  async function routeAllLinesOnRoad(automatic=false){
    if(state.routing)return;
    const lines=state.lines.filter(line=>(line.mode==="bus"||line.mode==="tram")&&(line.status==="active"||line.status==="draft"));
    if(!lines.length){if(!automatic)say("network-line-feedback","Keine aktiven Linien zum Routen vorhanden.");return;}
    state.routing=true;
    const button=$("network-route-all-roads");if(button){button.disabled=true;button.textContent="Berechne Linien …";}
    let success=0,failed=[];
    try{
      for(let index=0;index<lines.length;index++){
        const line=lines[index];
        $("network-map-hint").textContent="Straßenrouting "+(index+1)+"/"+lines.length+" · Linie "+line.line_number;
        if(index>0)await wait(2200);
        try{
          await routeLineOnRoad(line,[1,2],false);
          success++;
        }catch(error){failed.push("Linie "+line.line_number+": "+error.message);}
      }
      renderLineList();renderMap();
      window.dispatchEvent(new CustomEvent("avg:network-routes-updated"));
      const message=success+" von "+lines.length+" Bus- und Tramlinien (aktiv und Entwurf) geprüft und mit Straßengeometrie verarbeitet."+ (failed.length?" Nicht geroutet: "+failed.join(" | "):"");
      say("network-line-feedback",message,failed.length>0);
      $("network-map-hint").textContent=message;
    }finally{
      state.routing=false;
      if(button){button.disabled=false;button.textContent="Alle Linien auf Straßen routen";}
    }
  }

  async function saveRoute() {
    const line=selected();if(!line)return;
    const points=state.draftActive?state.draftPoints:(routeGeometry(line)[String(direction())]||[]);
    const geometry={...routeGeometry(line),[String(direction())]:points};
    const {error}=await window.avgSupabase.from("avg_lines").update({route_geometry:geometry,updated_at:new Date().toISOString()}).eq("id",line.id);
    if(error){say("network-line-feedback","Strecke konnte nicht gespeichert werden: "+error.message,true);return;}
    line.route_geometry=geometry;state.drawing=false;state.draftActive=false;state.draftPoints=[];
    $("network-draw-route").textContent="Strecke bearbeiten";
    $("network-map-hint").textContent=points.length+" Streckenpunkte gespeichert.";
    say("network-line-feedback","Streckenverlauf wurde gespeichert.");renderMap();
  }

  function toggleDrawing() {
    if(!selected())return;
    state.drawing=!state.drawing;
    if(state.drawing){if(!state.draftActive){state.draftPoints=(routeGeometry(selected())[String(direction())]||[]).map(point=>[...point]);state.draftActive=true;}$("network-draw-route").textContent="Zeichnen beenden";$("network-map-hint").textContent="Klicke auf die Karte, um Streckenpunkte zu setzen.";}
    else {$("network-draw-route").textContent="Strecke zeichnen";$("network-map-hint").textContent="Zeichnen pausiert. Änderungen mit „Strecke speichern“ übernehmen.";}
    renderMap();
  }

  function clearDraft() {
    if(!selected())return;
    state.draftPoints=[];state.draftActive=true;state.drawing=true;$("network-draw-route").textContent="Zeichnen beenden";
    $("network-map-hint").textContent="Entwurf geleert. Klicke auf der Karte, um neue Punkte zu setzen.";renderMap();
  }

  function wire() {
    $("network-new-line").addEventListener("click",()=>{clearLineEditor();fillLineForm(null);});
    $("network-cancel-line").addEventListener("click",clearLineEditor);
    $("network-line-form").addEventListener("submit",saveLine);
    $("network-line-search").addEventListener("input",renderLineList);
    $("network-mode-filter").addEventListener("change",renderLineList);
    $("network-new-stop").addEventListener("click",()=>{$("network-stop-form").classList.toggle("hidden");$("network-stop-form").scrollIntoView({behavior:"smooth",block:"nearest"});});
    $("network-cancel-stop").addEventListener("click",()=>{$("network-stop-form").reset();$("network-stop-form").classList.add("hidden");});
    $("network-stop-form").addEventListener("submit",createStop);
    $("network-direction").addEventListener("change",async()=>{state.drawing=false;state.draftActive=false;state.draftPoints=[];$("network-draw-route").textContent="Strecke zeichnen";if(state.selectedLine){await loadRouteStops();renderMap();}});
    $("network-add-stop").addEventListener("click",addRouteStop);
    $("network-auto-sort-stops").addEventListener("click",autoSortRouteStops);
    $("network-draw-route").addEventListener("click",toggleDrawing);
    $("network-clear-route").addEventListener("click",clearDraft);
    $("network-save-route").addEventListener("click",saveRoute);
    $("network-route-road")?.addEventListener("click",routeSelectedLineOnRoad);
    $("network-route-all-roads")?.addEventListener("click",routeAllLinesOnRoad);
  }

  document.querySelector('.tab[data-view="network"]')?.addEventListener("click",()=>{
    if(!state.initialized){state.initialized=true;wire();initMap();loadNetwork();}
    else {initMap();setTimeout(()=>state.map?.invalidateSize(),100);}
  });
  if(document.readyState==="complete" && document.querySelector("#view-network.active")){state.initialized=true;wire();initMap();loadNetwork();}
})();
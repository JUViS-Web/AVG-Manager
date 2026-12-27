(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { sites: [], measures: [], lines: [], stops: [], lineStops: [], trips: [], sevRuns: [], channel: null, known: new Set(), loading: false, baseLoaded:false, routeEditors:new Map(), lastRouteRequest:0, applyingMeasures:new Set() };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const say = (message,bad=false) => { const el=$("construction-feedback"); if(el){el.textContent=message;el.className=bad?"feedback-error":"";} };
  const distance = (a,b) => { const r=Math.PI/180,dy=(a.lat-b.lat)*r,dx=(a.lng-b.lng)*r; const q=Math.sin(dy/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dx/2)**2; return 6371000*2*Math.atan2(Math.sqrt(q),Math.sqrt(1-q)); };
  const lineName = id => state.lines.find(x=>x.id===id)?.line_number || "Linie";
  const stopName = id => state.stops.find(x=>x.id===id)?.name || "Haltestelle";
  const statusLabel = {reported:"Eingegangen",checking:"Wird geprüft",planned:"Umplanung vorbereitet",active:"Aktiv",completed:"Abgeschlossen",cancelled:"Zurückgezogen"};
  const actionLabel = {cancel_trip:"Fahrt streichen",skip_stop:"Haltestelle auslassen",replacement_stop:"Ersatzhaltestelle",detour:"Umleitung",tram_sev:"Schienenersatzverkehr (SEV)",bus_reroute:"Busumleitung"};
  function operatingDate(){const raw=$("operating-date")?.textContent||"";const p=raw.split(".");return p.length===3?p[2]+"-"+p[1]+"-"+p[0]:new Date().toISOString().slice(0,10);}
  async function loadBase(){
    const [lines,stops]=await Promise.all([
      db().from("avg_lines").select("id,line_number,name,mode,status,route_geometry").eq("operator_id",operatorId).order("line_number"),
      db().from("avg_stops").select("id,name,latitude,longitude").eq("operator_id",operatorId).order("name")
    ]);
    if(lines.error)throw lines.error;if(stops.error)throw stops.error;
    state.lines=lines.data||[];state.stops=stops.data||[];
    const lineIds=state.lines.map(x=>x.id);
    if(lineIds.length){
      const linked=await db().from("avg_line_stops").select("line_id,stop_id,direction,stop_sequence").in("line_id",lineIds).order("stop_sequence");
      if(linked.error)throw linked.error;
      state.lineStops=linked.data||[];
    }else state.lineStops=[];
    state.trips=[];
    const pageSize=1000;
    for(let from=0;;from+=pageSize){
      const page=await db().from("avg_trips").select("id,line_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,calendar_id,status,vehicle_id,driver_id")
        .eq("operator_id",operatorId).order("scheduled_departure_time").range(from,from+pageSize-1);
      if(page.error)throw page.error;
      state.trips.push(...(page.data||[]));
      if(!page.data||page.data.length<pageSize)break;
    }
  }
  function pointSegmentDistance(point,a,b){
    const scale=Math.cos(point.lat*Math.PI/180),ax=(a[1]-point.lng)*111320*scale,ay=(a[0]-point.lat)*111320,bx=(b[1]-point.lng)*111320*scale,by=(b[0]-point.lat)*111320;
    const dx=bx-ax,dy=by-ay,len=dx*dx+dy*dy,t=len?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len)):0;
    return Math.hypot(ax+t*dx,ay+t*dy);
  }
  function lineNearSite(line,point,radius){
    const geometry=line.route_geometry&&typeof line.route_geometry==="object"?line.route_geometry:{};
    return Object.values(geometry).some(route=>Array.isArray(route)&&route.some((p,i)=>i>0&&Array.isArray(p)&&Array.isArray(route[i-1])&&pointSegmentDistance(point,route[i-1],p)<=radius));
  }
  function impact(site){
    const stopIds=new Set(Array.isArray(site.affected_stop_ids)?site.affected_stop_ids:[]);
    const validLineIds=new Set(state.lines.map(x=>x.id)),lineIds=new Set();
    if(Array.isArray(site.affected_line_ids))site.affected_line_ids.forEach(id=>{if(validLineIds.has(id))lineIds.add(id);});
    const hasCoords=site.location_latitude!=null&&site.location_longitude!=null&&Number.isFinite(Number(site.location_latitude))&&Number.isFinite(Number(site.location_longitude));
    let point=null,radius=Math.max(50,Number(site.impact_radius_m)||500);
    if(hasCoords){
      point={lat:Number(site.location_latitude),lng:Number(site.location_longitude)};
      state.stops.filter(x=>x.latitude!=null&&x.longitude!=null&&distance(point,{lat:Number(x.latitude),lng:Number(x.longitude)})<=radius).forEach(x=>stopIds.add(x.id));
      state.lines.filter(line=>lineNearSite(line,point,radius+75)).forEach(line=>lineIds.add(line.id));
    }
    state.lineStops.filter(x=>stopIds.has(x.stop_id)&&validLineIds.has(x.line_id)).forEach(x=>lineIds.add(x.line_id));
    const lines=state.lines.filter(x=>lineIds.has(x.id));
    if(point&&lines.length){
      const linkedStopIds=new Set(state.lineStops.filter(x=>lineIds.has(x.line_id)).map(x=>x.stop_id));
      const linkedStops=state.stops.filter(x=>linkedStopIds.has(x.id)&&x.latitude!=null&&x.longitude!=null)
        .map(x=>({stop:x,distance:distance(point,{lat:Number(x.latitude),lng:Number(x.longitude)})})).sort((a,b)=>a.distance-b.distance);
      linkedStops.filter(x=>x.distance<=Math.max(radius*3,1500)).slice(0,12).forEach(x=>stopIds.add(x.stop.id));
      if(![...stopIds].some(id=>linkedStopIds.has(id)))linkedStops.slice(0,Math.min(2,linkedStops.length)).forEach(x=>stopIds.add(x.stop.id));
    }
    const stops=state.stops.filter(x=>stopIds.has(x.id));
    const trips=state.trips.filter(t=>lineIds.has(t.line_id)&&t.status!=="cancelled");
    return {stops,lines,trips};
  }
  function updateTripPicker(form){
    const lineSelect=form.elements.line_id,tripSelect=form.elements.trip_id;
    if(!lineSelect||!tripSelect)return;
    const lineId=lineSelect.value,current=tripSelect.value;
    const trips=lineId?state.trips.filter(t=>t.line_id===lineId&&t.status!=="cancelled"):[];
    tripSelect.innerHTML='<option value="">'+(lineId?'Alle Fahrten dieser Linie':'Zuerst eine betroffene Linie wählen')+'</option>'+
      trips.map(t=>'<option value="'+t.id+'">'+safe(lineName(t.line_id))+' · '+safe(t.trip_number||t.id.slice(0,8))+' · '+safe(String(t.scheduled_departure_time||"").slice(0,5))+' · Richtung '+safe(t.direction||"—")+'</option>').join("");
    tripSelect.disabled=!lineId;
    if(trips.some(t=>t.id===current))tripSelect.value=current;
  }
  async function load(showNew=false){
    if(state.loading)return;if(Array.from(state.routeEditors.values()).some(ed=>Boolean(ed.map))){state.refreshPending=true;return;}state.loading=true;
    try{
      const [sites,measures,sevRuns]=await Promise.all([
        db().from("avg_construction_sites").select("*").eq("operator_id",operatorId).order("detected_at",{ascending:false}),
        db().from("avg_construction_measures").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false}),
        db().from("avg_sev_runs").select("id,measure_id,service_date,departure_time,direction,assigned_vehicle_id,assigned_driver_id,status,assignment_notes").eq("operator_id",operatorId).eq("service_date",operatingDate()).neq("status","cancelled")
      ]);
      if(sites.error)throw sites.error;if(measures.error)throw measures.error;if(sevRuns.error)throw sevRuns.error;
      state.sites=sites.data||[];state.measures=measures.data||[];state.sevRuns=sevRuns.data||[];
      const incoming=state.sites.filter(x=>!state.known.has(x.id)&&x.status==="reported");
      state.sites.forEach(x=>state.known.add(x.id));
      render();
      if(showNew&&incoming.length)popup(incoming[0]);
      $("construction-status").textContent="Datenverbindung aktiv · "+new Date().toLocaleTimeString("de-DE");
    }catch(error){console.error("AVG Baustellen:",error);$("construction-status").textContent="Datenfehler";say("Baustellen konnten nicht geladen werden: "+error.message,true);}
    finally{state.loading=false;}
  }
  function popup(site){
    const box=$("construction-arrival-popup");if(!box)return;
    box.innerHTML='<strong>Neue Baustellenmeldung</strong><span>'+safe(site.title)+'</span><small>'+safe(site.affected_area||site.location_address||"Standort noch nicht festgelegt")+'</small><button type="button" class="secondary-button" data-focus-site="'+site.id+'">Meldung öffnen</button>';
    box.hidden=false;
    window.setTimeout(()=>{if(box)box.hidden=true;},12000);
  }
  function updateAffectedStopOptions(form){
    const select=form.elements.affected_stop_id;if(!select)return;
    const lineId=form.elements.line_id?.value,site=state.sites.find(x=>x.id===form.dataset.measureForm);
    const linked=new Set(state.lineStops.filter(x=>x.line_id===lineId).map(x=>x.stop_id));
    const affected=new Set((site?impact(site):{stops:[]}).stops.map(x=>x.id));
    const rows=state.stops.filter(x=>linked.has(x.id));
    const current=select.value;
    select.innerHTML='<option value="">Automatisch ermitteln</option>'+rows.map(x=>'<option value="'+x.id+'">'+safe(x.name)+'</option>').join("");
    select.value=rows.some(x=>x.id===current)?current:(rows.find(x=>affected.has(x.id))?.id||"");
  }
  function disposeRouteMaps(){state.routeEditors.forEach(editor=>{if(editor.map){editor.map.remove();editor.map=null;}});}
  function routeEditor(siteId){if(!state.routeEditors.has(siteId))state.routeEditors.set(siteId,{points:[],geometry:[],distance:0,duration:0,map:null,layer:null,host:null,busy:false});return state.routeEditors.get(siteId);}
  function renderRouteEditor(form){
    const ed=routeEditor(form.dataset.measureForm),list=form.querySelector("[data-route-points]"),status=form.querySelector("[data-route-status]");
    if(list)list.innerHTML=ed.points.length?ed.points.map((p,i)=>'<span>Punkt '+(i+1)+' · '+p.lat.toFixed(5)+', '+p.lng.toFixed(5)+' <button type="button" data-remove-route-point="'+i+'" aria-label="Punkt entfernen">×</button></span>').join(""):"Noch keine Routenpunkte gesetzt.";
    if(status)status.textContent=ed.geometry.length?(ed.distance/1000).toFixed(1)+" km · "+Math.round(ed.duration/60)+" Min. Straßenroute berechnet.":ed.points.length+" Punkt(e) gesetzt · "+(ed.points.length>=2?"Straßenroute berechnen.":"Mindestens zwei Punkte setzen.");
  }
  function drawRouteEditor(form){
    const ed=routeEditor(form.dataset.measureForm);if(!ed.map)return;ed.layer.clearLayers();
    ed.points.forEach((p,i)=>{const marker=window.L.marker([p.lat,p.lng],{draggable:true}).addTo(ed.layer).bindTooltip((i===0?"Start":i===ed.points.length-1?"Ziel":"Zwischenpunkt")+" "+(i+1));marker.on("dragend",event=>{const ll=event.target.getLatLng();ed.points[i]={lat:ll.lat,lng:ll.lng};ed.geometry=[];ed.distance=0;drawRouteEditor(form);});});
    if(ed.geometry.length>1){const latlngs=ed.geometry.map(p=>[Number(p[1]),Number(p[0])]);window.L.polyline(latlngs,{color:"#d97706",weight:6,opacity:.9}).addTo(ed.layer);ed.map.fitBounds(latlngs,{padding:[24,24]});}
    else if(ed.points.length>1)ed.map.fitBounds(ed.points.map(p=>[p.lat,p.lng]),{padding:[24,24]});
    renderRouteEditor(form);
  }
  function initRouteMap(form){
    const host=form.querySelector("[data-route-map]");if(!host||!window.L)return;const ed=routeEditor(form.dataset.measureForm);
    if(ed.map&&ed.host===host){ed.map.invalidateSize();drawRouteEditor(form);return;}if(ed.map)ed.map.remove();ed.host=host;
    const site=state.sites.find(x=>x.id===form.dataset.measureForm),center=site?.location_latitude!=null?[Number(site.location_latitude),Number(site.location_longitude)]:[53.25,7.95];
    ed.map=window.L.map(host,{zoomControl:true,scrollWheelZoom:false}).setView(center,13);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(ed.map);
    ed.layer=window.L.layerGroup().addTo(ed.map);
    ed.map.on("click",event=>{ed.points.push({lat:event.latlng.lat,lng:event.latlng.lng});ed.geometry=[];ed.distance=0;drawRouteEditor(form);});
    setTimeout(()=>ed.map?.invalidateSize(),120);drawRouteEditor(form);
  }
  async function calculateRoadRoute(form){
    const ed=routeEditor(form.dataset.measureForm);if(ed.points.length<2)throw new Error("Bitte mindestens zwei Punkte auf der Karte setzen.");if(ed.points.length>25)throw new Error("Bitte höchstens 25 Routenpunkte verwenden.");
    const wait=Math.max(0,1100-(Date.now()-state.lastRouteRequest));if(wait)await new Promise(resolve=>setTimeout(resolve,wait));state.lastRouteRequest=Date.now();
    const button=form.querySelector("[data-route-calc]");if(button){button.disabled=true;button.textContent="Straßenroute wird berechnet …";}
    try{const coords=ed.points.map(p=>p.lng+","+p.lat).join(";"),url="https://router.project-osrm.org/route/v1/driving/"+coords+"?overview=full&geometries=geojson&steps=false&alternatives=false";
      const response=await fetch(url,{headers:{Accept:"application/json"}});if(!response.ok)throw new Error("Routingdienst antwortet mit HTTP "+response.status+".");
      const data=await response.json();if(data.code!=="Ok"||!data.routes?.[0]?.geometry?.coordinates?.length)throw new Error("Für diese Punkte konnte keine Straßenroute gefunden werden.");
      const route=data.routes[0];ed.geometry=route.geometry.coordinates;ed.distance=Number(route.distance)||0;ed.duration=Number(route.duration)||0;drawRouteEditor(form);
    }finally{if(button){button.disabled=false;button.textContent="Straßenroute berechnen";}}
  }
  function updateSkippedStops(form){
    const host=form.querySelector("[data-skip-stop-list]");if(!host)return;
    const lineId=form.elements.line_id?.value,allLines=Boolean(form.elements.skip_all_lines?.checked);
    const selected=new Set([...form.querySelectorAll('input[name="skip_stop_ids"]:checked')].map(x=>x.value));
    let stopIds;
    if(allLines)stopIds=[...new Set(state.lineStops.map(x=>x.stop_id))];
    else stopIds=[...new Set(state.lineStops.filter(x=>x.line_id===lineId&&Number(x.direction)===1).map(x=>x.stop_id))];
    const rows=stopIds.map(id=>{const lineIds=[...new Set(state.lineStops.filter(x=>x.stop_id===id).map(x=>x.line_id))];return {id,name:stopName(id),lines:lineIds.map(lineName).sort((a,b)=>String(a).localeCompare(String(b),"de",{numeric:true}))};}).sort((a,b)=>a.name.localeCompare(b.name,"de"));
    host.innerHTML=rows.length?rows.map(x=>'<label class="construction-skip-choice"><input type="checkbox" name="skip_stop_ids" value="'+x.id+'" '+(selected.has(x.id)?"checked":"")+'><span>'+safe(x.name)+(allLines?' · '+x.lines.length+' Linien ('+safe(x.lines.join(", "))+')':'')+'</span></label>').join(""):"Für diesen Geltungsbereich sind keine Haltestellen hinterlegt.";
  }
  function syncMeasureForm(form){
    const action=form.elements.action_type?.value||"detour",line=form.elements.line_id,allowedMode=action==="tram_sev"?"tram":["detour","bus_reroute"].includes(action)?"bus":null;
    if(line){[...line.options].forEach(o=>{if(o.value)o.hidden=Boolean(allowedMode&&o.dataset.mode!==allowedMode);});if(allowedMode&&line.selectedOptions[0]?.dataset.mode!==allowedMode)line.value=[...line.options].find(o=>o.dataset.mode===allowedMode)?.value||"";}
    const show={trip:["cancel_trip","skip_stop","replacement_stop","detour","bus_reroute"].includes(action),"affected-stop":["skip_stop","replacement_stop","detour","bus_reroute"].includes(action),sev:action==="tram_sev",replacement:action==="replacement_stop",detour:["detour","bus_reroute"].includes(action),route:["detour","bus_reroute"].includes(action),"skip-stops":["detour","bus_reroute"].includes(action),delay:["detour","bus_reroute"].includes(action)};
    form.querySelectorAll("[data-measure-field]").forEach(el=>{el.hidden=!show[el.dataset.measureField];});
    updateTripPicker(form);if(action==="skip_stop"||action==="replacement_stop"||action==="detour"||action==="bus_reroute")updateAffectedStopOptions(form);
    if(show["skip-stops"])updateSkippedStops(form);if(action==="tram_sev")updateSevStops(form);if(show.route)initRouteMap(form);renderDiversionSuggestions(form);
  }
  function updateSevStops(form){
    const lineId=form.elements.line_id?.value,site=state.sites.find(x=>x.id===form.dataset.measureForm),start=form.querySelector("[data-sev-start]"),end=form.querySelector("[data-sev-end]");
    if(!start||!end)return;
    const rows=state.lineStops.filter(x=>x.line_id===lineId&&Number(x.direction)===1).sort((a,b)=>a.stop_sequence-b.stop_sequence);
    const options=rows.map(x=>'<option value="'+x.stop_id+'">'+safe(stopName(x.stop_id))+'</option>').join("");
    const oldStart=start.value,oldEnd=end.value;
    start.innerHTML='<option value="">Start wählen</option>'+options;end.innerHTML='<option value="">Ziel wählen</option>'+options;
    const blocked=new Set((site?impact(site):{stops:[]}).stops.map(x=>x.id)),hit=rows.map((x,i)=>blocked.has(x.stop_id)?i:-1).filter(i=>i>=0);
    const a=hit.length?Math.max(0,Math.min(...hit)-1):0,b=hit.length?Math.min(rows.length-1,Math.max(...hit)+1):rows.length-1;
    start.value=rows.some(x=>x.stop_id===oldStart)?oldStart:rows[a]?.stop_id||"";
    end.value=rows.some(x=>x.stop_id===oldEnd)?oldEnd:rows[b]?.stop_id||"";
    updateSevPreview(form);
  }
  function updateSevPreview(form){
    const host=form.querySelector("[data-sev-preview]");if(!host)return;
    const a=form.elements.sev_start_time?.value||"08:00",b=form.elements.sev_end_time?.value||"20:00",h=Number(form.elements.sev_headway?.value||30),d=Number(form.elements.sev_duration?.value||45);
    const m=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5)),count=Math.max(0,Math.floor((m(b)-m(a))/Math.max(1,h))+1),finish=m(b)+d*2;
    host.textContent=count?count+" Abfahrten je Richtung · "+count*2+" Fahrten insgesamt · letzte Rückfahrt etwa "+String(Math.floor(finish/60)%24).padStart(2,"0")+":"+String(finish%60).padStart(2,"0"):"Bitte Zeitfenster prüfen.";
  }
  function shortestNetworkPath(startId,endId,blocked,mode){
    const graph=new Map(),add=(a,b)=>{if(!graph.has(a))graph.set(a,[]);const A=state.stops.find(x=>x.id===a),B=state.stops.find(x=>x.id===b);if(!A||!B||A.latitude==null||B.latitude==null)return;const km=distance({lat:Number(A.latitude),lng:Number(A.longitude)},{lat:Number(B.latitude),lng:Number(B.longitude)})/1000;graph.get(a).push({to:b,cost:Math.max(.1,km)});};
    const groups=new Map();state.lineStops.forEach(x=>{const line=state.lines.find(l=>l.id===x.line_id);if(mode&&line?.mode!==mode)return;const k=x.line_id+"|"+x.direction;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x);});
    groups.forEach(rows=>{rows.sort((a,b)=>a.stop_sequence-b.stop_sequence);for(let n=1;n<rows.length;n++){add(rows[n-1].stop_id,rows[n].stop_id);add(rows[n].stop_id,rows[n-1].stop_id);}});
    const dist=new Map([[startId,0]]),prev=new Map(),open=new Set([startId]);
    while(open.size){let cur=null,best=Infinity;for(const id of open){if(dist.get(id)<best){best=dist.get(id);cur=id;}}open.delete(cur);if(cur===endId)break;
      for(const e of graph.get(cur)||[]){if(blocked.has(e.to)&&e.to!==endId)continue;const nd=best+e.cost;if(nd<(dist.get(e.to)??Infinity)){dist.set(e.to,nd);prev.set(e.to,cur);open.add(e.to);}}
    }
    if(!dist.has(endId))return null;const ids=[endId];while(ids[0]!==startId){const p=prev.get(ids[0]);if(!p)return null;ids.unshift(p);}return {ids,km:dist.get(endId)};
  }
  function diversionProposal(site,lineId){
    const rows=state.lineStops.filter(x=>x.line_id===lineId&&Number(x.direction)===1).sort((a,b)=>a.stop_sequence-b.stop_sequence);
    if(rows.length<3)return null;
    const affected=new Set(impact(site).stops.map(x=>x.id));let hit=rows.map((x,i)=>affected.has(x.stop_id)?i:-1).filter(i=>i>=0);
    if(!hit.length&&site.location_latitude!=null&&site.location_longitude!=null){
      const p={lat:Number(site.location_latitude),lng:Number(site.location_longitude)};let nearest=Infinity,index=-1;
      rows.forEach((x,i)=>{const st=state.stops.find(y=>y.id===x.stop_id);if(!st||st.latitude==null)return;const d=distance(p,{lat:Number(st.latitude),lng:Number(st.longitude)});if(d<nearest){nearest=d;index=i;}});
      if(index>0&&nearest<=Math.max(1500,Number(site.impact_radius_m||500)*3))hit=[index];
    }
    if(!hit.length)return null;
    const a=Math.max(0,Math.min(...hit)-1),b=Math.min(rows.length-1,Math.max(...hit)+1);if(b<=a+1)return null;
    const start=rows[a].stop_id,end=rows[b].stop_id,blocked=new Set([...affected].filter(x=>x!==start&&x!==end)),mode=state.lines.find(x=>x.id===lineId)?.mode,path=shortestNetworkPath(start,end,blocked,mode);
    if(!path||path.ids.length<3)return null;
    return {start:stopName(start),end:stopName(end),names:path.ids.map(stopName),km:path.km};
  }
  function renderDiversionSuggestions(form){
    const host=form.querySelector("[data-diversion-suggestions]");if(!host)return;
    if(!["detour","bus_reroute"].includes(form.elements.action_type?.value)){host.hidden=true;return;}
    const site=state.sites.find(x=>x.id===form.dataset.measureForm),p=site&&form.elements.line_id?.value?diversionProposal(site,form.elements.line_id.value):null;
    host.hidden=false;
    if(!p){host.innerHTML="<span>Kein Alternativweg im hinterlegten Liniennetz gefunden. Bitte manuell planen.</span>";return;}
    const text="Umleitungsvorschlag (Netzwerk): "+p.names.join(" → ")+". Geschätzte Netzlänge: "+p.km.toFixed(1)+" km. Straßenverlauf nicht geprüft.";
    host.innerHTML='<strong>Umleitungsvorschlag</strong><p>'+safe(p.names.join(" → "))+'</p><small>'+p.km.toFixed(1)+' km Luftlinien-Schätzung · '+safe(p.start+" bis "+p.end)+'</small><button type="button" class="secondary-button" data-use-diversion="'+safe(text)+'">Vorschlag übernehmen</button><small>Netzwerkbasierter Vorschlag, keine geprüfte Straßenroute.</small>';
  }
  function measureProgressLabel(result={}){return ({starting:"Übernahme wird vorbereitet …",incident_ready:"Betriebliche Störung angelegt · Disposition folgt",disposition_created:"Fahrten werden in die Disposition übernommen …",dispatch_ready:"Fahrgast- und Folgefahrten werden aktualisiert …",active:"Umleitung aktiv",failed:"Übernahme fehlgeschlagen · erneuter Versuch möglich"})[result.phase]||"";}
  async function writeMeasureProgress(id,phase,progress,extra={}){const current=state.measures.find(x=>x.id===id);const result={...(current?.execution_result||{}),...extra,phase,progress};const {error}=await db().from("avg_construction_measures").update({execution_result:result,updated_at:new Date().toISOString()}).eq("id",id);if(error)throw error;if(current)current.execution_result=result;const el=document.querySelector('[data-measure-progress="'+id+'"]');if(el)el.textContent=measureProgressLabel(result)+" · "+progress+" %";}
  function render(){
    $("construction-active-count").textContent=state.sites.filter(x=>["reported","checking","planned","active"].includes(x.status)).length;
    $("construction-measure-count").textContent=state.measures.filter(x=>x.status!=="cancelled").length;
    $("construction-sites-count").textContent=state.sites.length;
    const host=$("construction-site-list");
    const routePlanningInProgress=Array.from(state.routeEditors.values()).some(ed=>Boolean(ed.map));
    if(routePlanningInProgress){state.refreshPending=true;return;}
    if(!state.sites.length){host.innerHTML='<div class="table-empty">Noch keine Baustellenmeldungen vorhanden.</div>';return;}
    host.innerHTML=state.sites.map(site=>{
      const im=impact(site),measures=state.measures.filter(x=>x.construction_site_id===site.id);
      const lines=im.lines.map(x=>x.line_number).join(", ")||"Keine Linie automatisch erkannt · manuelle Auswahl verfügbar";
      const stops=im.stops.map(x=>x.name).join(", ")||"Keine Haltestelle im Suchradius · manuelle Auswahl verfügbar";
      const start=site.starts_at?new Date(site.starts_at).toLocaleString("de-DE"):"Beginn offen",end=site.ends_at?new Date(site.ends_at).toLocaleString("de-DE"):"Ende offen";
      const availableLines=im.lines.length?im.lines:state.lines;
      const options=availableLines.map(x=>'<option value="'+x.id+'" data-mode="'+safe(x.mode||"bus")+'">'+safe(x.line_number)+' · '+safe(x.name||"")+(im.lines.length?"":" · manuelle Auswahl")+'</option>').join("");
      const impactedStopIds=new Set(im.stops.map(x=>x.id));
      const stopOptions=(im.stops.length?im.stops:state.stops).map(x=>'<option value="'+x.id+'">'+safe(x.name)+(im.stops.length?"":" · manuelle Auswahl")+'</option>').join("")+
        (im.stops.length?state.stops.filter(x=>!impactedStopIds.has(x.id)).map(x=>'<option value="'+x.id+'">'+safe(x.name)+' · weitere Haltestelle</option>').join(""):"");
      const allStopOptions=state.stops.map(x=>'<option value="'+x.id+'">'+safe(x.name)+'</option>').join("");
      return '<article class="construction-site" id="construction-'+site.id+'"><header><div><span class="construction-severity '+safe(site.severity)+'">'+safe(site.severity==="critical"?"Betriebsbehindernd":site.severity==="info"?"Information":"Störung")+'</span><h3>'+safe(site.title)+'</h3><small>'+safe(statusLabel[site.status]||site.status)+' · '+safe(site.location_address||site.affected_area||"Standort offen")+'</small></div><div class="construction-site-actions"><select data-site-status="'+site.id+'" aria-label="Baustellenstatus"><option value="reported" '+(site.status==="reported"?"selected":"")+'>Eingegangen</option><option value="checking" '+(site.status==="checking"?"selected":"")+'>Wird geprüft</option><option value="planned" '+(site.status==="planned"?"selected":"")+'>Umplanung vorbereitet</option><option value="active" '+(site.status==="active"?"selected":"")+'>Aktiv</option><option value="completed" '+(site.status==="completed"?"selected":"")+'>Abgeschlossen</option><option value="cancelled" '+(site.status==="cancelled"?"selected":"")+'>Zurückgezogen</option></select></div></header>'+
      '<div class="construction-site-meta">'+start+' – '+end+' · Suchradius '+Number(site.impact_radius_m||500)+' m · '+safe(site.road_closure||"")+'</div>'+
      (site.description?'<p>'+safe(site.description)+'</p>':"")+
      '<div class="construction-impact"><strong>Automatische Betroffenheitsanalyse</strong><span><b>Linien:</b> '+safe(lines)+'</span><span><b>Haltestellen:</b> '+safe(stops)+'</span><span><b>Fahrten auf diesen Linien:</b> '+im.trips.length+' (Näherungswert; Fahrtabschnitte bitte prüfen)</span></div>'+
      '<details class="construction-planning" open><summary>Disposition planen · '+measures.length+' Maßnahmen</summary>'+
      '<form class="construction-measure-form" data-measure-form="'+site.id+'"><div class="construction-quick-grid"><label>Maßnahme<select name="action_type" required>'+Object.entries(actionLabel).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join("")+'</select></label>'+
      '<label>Betroffene Linie<select name="line_id" required data-measure-line><option value="">Linie auswählen</option>'+options+'</select></label>'+
      '<label data-measure-field="trip">Betroffene Fahrt<select name="trip_id" data-trip-picker disabled><option value="">Alle Fahrten dieser Linie</option></select></label>'+
      '<label data-measure-field="affected-stop">Betroffene Haltestelle<select name="affected_stop_id"><option value="">Automatisch ermitteln</option>'+stopOptions+'</select></label></div>'+
      '<div class="construction-sev-fields" data-measure-field="sev"><div class="construction-quick-grid">'+
      '<label>SEV ab<select name="sev_start_stop_id" data-sev-start><option value="">Wird vorgeschlagen …</option></select></label>'+
      '<label>SEV bis<select name="sev_end_stop_id" data-sev-end><option value="">Wird vorgeschlagen …</option></select></label>'+
      '<label>Erste Abfahrt<input name="sev_start_time" type="time" value="08:00"></label>'+
      '<label>Letzte Abfahrt<input name="sev_end_time" type="time" value="20:00"></label>'+
      '<label>Takt<input name="sev_headway" type="number" min="10" max="120" step="5" value="30"></label>'+
      '<label>Fahrzeit je Richtung<input name="sev_duration" type="number" min="10" max="240" step="5" value="45"></label></div><div class="construction-sev-preview" data-sev-preview></div></div>'+
      '<label data-measure-field="replacement">Ersatzhaltestelle<input name="replacement_stop_name" maxlength="160" placeholder="Name / Standort"></label>'+
      '<div class="construction-route-editor" data-measure-field="route"><strong>Umleitungsverlauf auf der Karte</strong><p>Karte anklicken: Startpunkt, Zwischenpunkte und Ziel setzen. Anschließend die Straßenroute berechnen.</p><div class="construction-route-map" data-route-map></div><div class="construction-route-points" data-route-points></div><div class="construction-route-actions"><button type="button" class="secondary-button" data-route-calc>Straßenroute berechnen</button><button type="button" class="control-action" data-route-clear>Punkte zurücksetzen</button><span data-route-status>Mindestens zwei Punkte auf der Karte setzen.</span></div><small>Routing: OpenStreetMap / OSRM-Demodienst. Verfügbarkeit nicht garantiert.</small></div>'+
      '<div class="construction-skip-stops" data-measure-field="skip-stops"><strong>Haltestellen auf dieser Umleitung auslassen</strong><label class="construction-scope-choice"><input type="checkbox" name="skip_all_lines"> Diese Haltestelle für alle Linien sperren</label><small>Aktiviert: AVG Manager übernimmt die Haltestellensperrung automatisch für jede Linie, die diese Haltestelle bedient.</small><div data-skip-stop-list>Bitte zuerst eine Linie wählen.</div></div>'+
      '<label data-measure-field="delay">Zusätzliche Umleitungsverzögerung (Minuten)<input name="detour_delay_minutes" type="number" min="0" max="240" step="1" value="0"></label>'+
      '<label data-measure-field="detour">Zusätzliche Beschreibung / Hinweise<textarea name="detour_description" rows="2" maxlength="1000" placeholder="Optional: Straßennamen, Sperrungen oder Besonderheiten"></textarea></label>'+
      '<div class="construction-diversion-suggestions" data-diversion-suggestions hidden></div>'+
      '<label class="passenger-field">Fahrgastinformation (optional)<textarea name="passenger_information" rows="2" maxlength="600" placeholder="Hinweis für Fahrgäste"></textarea></label>'+
      '<button class="primary-button" type="submit">Planung als Entwurf speichern</button></form>'+
      (measures.length?'<div class="construction-measures">'+measures.map(m=>'<div class="construction-measure"><div><strong>'+safe(actionLabel[m.action_type]||m.action_type)+'</strong><small>'+safe(m.line_id?lineName(m.line_id):"Linie offen")+(m.trip_id?" · Fahrt "+safe(state.trips.find(t=>t.id===m.trip_id)?.trip_number||"zugeordnet"):"")+(m.affected_stop_id?" · "+safe(stopName(m.affected_stop_id)):"")+'</small>'+(m.details?.skip_all_lines?'<small>Haltestellensperrung für alle Linien: '+safe((m.details?.skipped_stop_ids||[]).map(stopName).join(", "))+'</small><small>Betroffene Linien: '+safe([...new Set((m.details?.skipped_stop_ids||[]).flatMap(stopId=>state.lineStops.filter(x=>x.stop_id===stopId).map(x=>lineName(x.line_id))))].join(", "))+'</small>':"")+(m.replacement_stop_name?'<small>Ersatz: '+safe(m.replacement_stop_name)+'</small>':"")+(m.detour_description?'<p>'+safe(m.detour_description)+'</p>':"")+(m.passenger_information?'<p>Fahrgastinfo: '+safe(m.passenger_information)+'</p>':"")+'<small data-measure-progress="'+m.id+'">'+safe(measureProgressLabel(m.execution_result)||"Bereit zur betrieblichen Übernahme")+(m.execution_result?.progress!=null?" · "+m.execution_result.progress+" %":"")+"</small>"+(m.action_type==="tram_sev"?'<p>SEV-Fahrten: '+state.sevRuns.filter(r=>r.measure_id===m.id).length+' · zugewiesen: '+state.sevRuns.filter(r=>r.measure_id===m.id&&["assigned","active","completed"].includes(r.status)).length+'</p>':"")+'</div><div><span class="measure-status">'+safe(m.status==="draft"?"Entwurf":m.status==="approved"?"Freigegeben":m.status==="active"?"Betrieblich übernommen":m.status==="completed"?"Abgeschlossen":"Abgebrochen")+'</span>'+(m.status==="draft"||m.status==="approved"?'<button type="button" class="primary-button" data-apply-measure="'+m.id+'" '+(state.applyingMeasures.has(m.id)?"disabled":"")+'>'+(state.applyingMeasures.has(m.id)?"Übernahme läuft …":m.execution_result?.phase==="failed"?"Erneut übernehmen":"Betrieblich übernehmen")+'</button>':m.status==="active"?'<small>Übernommen am '+safe(m.applied_at?new Date(m.applied_at).toLocaleString("de-DE"):"—")+'</small>':'<small>Maßnahme wurde abgeschlossen.</small>')+'<button type="button" class="control-action" data-measure-delete="'+m.id+'">Entfernen</button></div></div>').join("")+'</div>':"")+
      '</details></article>';
    }).join("");
    host.querySelectorAll("[data-measure-form]").forEach(syncMeasureForm);
  }
  async function createSite(form){
    const f=new FormData(form),lat=f.get("location_latitude"),lng=f.get("location_longitude");
    const description=String(f.get("description")||"").trim();if(f.get("starts_at")&&f.get("ends_at")&&new Date(f.get("ends_at"))<=new Date(f.get("starts_at")))throw new Error("Das voraussichtliche Ende muss nach dem Baubeginn liegen.");const payload={operator_id:operatorId,title:String(f.get("title")).trim(),description:description||"Baustellenmeldung ohne weitere Beschreibung.",source_type:f.get("source_type"),severity:f.get("severity"),starts_at:f.get("starts_at")?new Date(f.get("starts_at")).toISOString():null,ends_at:f.get("ends_at")?new Date(f.get("ends_at")).toISOString():null,affected_area:f.get("affected_area")||null,location_address:f.get("location_address")||null,location_latitude:lat?Number(lat):null,location_longitude:lng?Number(lng):null,impact_radius_m:Number(f.get("impact_radius_m")||500),road_closure:f.get("road_closure")};
    const {error}=await db().from("avg_construction_sites").insert(payload);if(error)throw error;
    form.reset();$("construction-radius").value="500";say("Baustellenmeldung aufgenommen. Die Betroffenheitsanalyse wurde aktualisiert.");await load(true);
  }
  async function saveMeasure(form){
    const f=new FormData(form),siteId=form.dataset.measureForm;
    const actionType=f.get("action_type");
    const site=state.sites.find(x=>x.id===siteId),proposal=site&&["detour","bus_reroute"].includes(actionType)?diversionProposal(site,f.get("line_id")):null,ed=routeEditor(siteId);
    const selectedSkipStops=[...form.querySelectorAll('input[name="skip_stop_ids"]:checked')].map(x=>x.value),delayMinutes=Math.max(0,Math.min(240,Number(f.get("detour_delay_minutes")||0)));
    if(["detour","bus_reroute"].includes(actionType)&&ed.points.length>0&&ed.geometry.length<2)throw new Error("Bitte zuerst die Straßenroute berechnen.");
    const allLinesStopScope=Boolean(form.elements.skip_all_lines?.checked);
    const routeDetails=["detour","bus_reroute"].includes(actionType)?{route_points:ed.points,route_geometry:ed.geometry,route_distance_m:Math.round(ed.distance),route_duration_s:Math.round(ed.duration),routing_provider:ed.geometry.length?"OSRM / OpenStreetMap":null,delay_minutes:delayMinutes,skipped_stop_ids:selectedSkipStops,skip_all_lines:allLinesStopScope,...(proposal?{suggested_diversion:proposal}:{})}:proposal?{suggested_diversion:proposal,route_basis:"existing_line_stop_graph"}:{};
    const payload={operator_id:operatorId,construction_site_id:siteId,action_type:actionType,line_id:f.get("line_id")||null,trip_id:f.get("trip_id")||null,affected_stop_id:f.get("affected_stop_id")||null,replacement_stop_name:f.get("replacement_stop_name")||null,detour_description:f.get("detour_description")||null,passenger_information:f.get("passenger_information")||null,status:"draft",details:routeDetails};
    if(payload.action_type==="replacement_stop"&&!payload.replacement_stop_name)throw new Error("Bitte eine Ersatzhaltestelle angeben.");
    if(["detour","bus_reroute"].includes(payload.action_type)&&!payload.detour_description&&!ed.geometry.length&&!proposal)throw new Error("Bitte eine Straßenroute zeichnen oder einen Umleitungsweg beschreiben.");
    if(["detour","bus_reroute"].includes(actionType)&&state.lines.find(x=>x.id===payload.line_id)?.mode!=="bus")throw new Error("Eine Straßenumleitung kann nur für Buslinien geplant werden. Für Straßenbahnlinien bitte SEV verwenden.");
    if(actionType==="tram_sev"){
      const line=state.lines.find(x=>x.id===payload.line_id);
      const startStop=f.get("sev_start_stop_id"),endStop=f.get("sev_end_stop_id");
      const startTime=f.get("sev_start_time"),endTime=f.get("sev_end_time");
      const headway=Number(f.get("sev_headway")),duration=Number(f.get("sev_duration"));
      if(!line||line.mode!=="tram")throw new Error("Für einen SEV muss eine Straßenbahnlinie ausgewählt sein.");
      if(!startStop||!endStop||startStop===endStop)throw new Error("Bitte unterschiedliche SEV-Start- und Endhaltestellen wählen.");
      if(!startTime||!endTime||startTime>=endTime)throw new Error("SEV-Ende muss nach dem SEV-Beginn liegen.");
      if(!Number.isInteger(headway)||headway<10||headway>120)throw new Error("Der SEV-Takt muss zwischen 10 und 120 Minuten liegen.");
      if(!Number.isInteger(duration)||duration<10||duration>240)throw new Error("Die SEV-Fahrzeit muss zwischen 10 und 240 Minuten liegen.");
      payload.details={start_stop_id:startStop,end_stop_id:endStop,start_time:startTime,end_time:endTime,headway_minutes:headway,duration_minutes:duration};
    }
    const {error}=await db().from("avg_construction_measures").insert(payload);if(error)throw error;
    const editor=state.routeEditors.get(siteId);if(editor&&editor.map){editor.map.remove();editor.map=null;editor.layer=null;editor.host=null;}
    say(actionType==="tram_sev"?"SEV-Konzept als Entwurf gespeichert. Start, Ende, Takt und Fahrzeit sind hinterlegt.":"Dispositionsmaßnahme als Entwurf gespeichert.");state.refreshPending=false;await load();
  }
  function sevRoute(lineId,direction,fromId,toId){
    const rows=state.lineStops.filter(x=>x.line_id===lineId&&Number(x.direction)===direction).sort((a,b)=>a.stop_sequence-b.stop_sequence);
    const from=rows.findIndex(x=>x.stop_id===fromId),to=rows.findIndex(x=>x.stop_id===toId);
    if(from<0||to<0||from>=to)return null;
    return rows.slice(from,to+1).map(x=>x.stop_id);
  }
  function clockFromMinutes(value){const n=value%1440;return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0")+":00";}
  async function applyTramSev(measure,site,serviceDate){
    const d=measure.details||{},start=Number(String(d.start_time||"").slice(0,2))*60+Number(String(d.start_time||"").slice(3,5));
    const end=Number(String(d.end_time||"").slice(0,2))*60+Number(String(d.end_time||"").slice(3,5));
    const headway=Number(d.headway_minutes),duration=Number(d.duration_minutes);
    if(!d.start_stop_id||!d.end_stop_id||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||headway<10||duration<10)throw new Error("SEV-Plan unvollständig. Bitte Maßnahme neu konfigurieren.");
    const route1=sevRoute(measure.line_id,1,d.start_stop_id,d.end_stop_id);
    const route2=sevRoute(measure.line_id,2,d.end_stop_id,d.start_stop_id)||((route1||[]).slice().reverse());
    if(!route1||route1.length<2||!route2||route2.length<2)throw new Error("Die gewählten SEV-Haltestellen liegen nicht in der richtigen Reihenfolge auf beiden Linienrichtungen.");
    const {data:existing,error:checkError}=await db().from("avg_sev_runs").select("id").eq("operator_id",operatorId).eq("measure_id",measure.id).eq("service_date",serviceDate).limit(1);
    if(checkError)throw checkError;
    if(existing?.length)throw new Error("Für diese Maßnahme wurden bereits SEV-Fahrten erzeugt.");
    const rows=[];
    for(let dep=start;dep<=end;dep+=headway){
      rows.push({operator_id:operatorId,construction_site_id:site.id,measure_id:measure.id,service_date:serviceDate,tram_line_id:measure.line_id,start_stop_id:d.start_stop_id,end_stop_id:d.end_stop_id,direction:1,route_stop_ids:route1,departure_time:clockFromMinutes(dep),arrival_time:clockFromMinutes(dep+duration),status:"planned",passenger_information:measure.passenger_information||null});
      rows.push({operator_id:operatorId,construction_site_id:site.id,measure_id:measure.id,service_date:serviceDate,tram_line_id:measure.line_id,start_stop_id:d.end_stop_id,end_stop_id:d.start_stop_id,direction:2,route_stop_ids:route2,departure_time:clockFromMinutes(dep+duration),arrival_time:clockFromMinutes(dep+duration*2),status:"planned",passenger_information:measure.passenger_information||null});
    }
    const {error}=await db().from("avg_sev_runs").insert(rows);if(error)throw error;
    const result={service_date:serviceDate,tram_line_id:measure.line_id,planned_sev_runs:rows.length,departures_each_direction:rows.length/2,headway_minutes:headway,duration_minutes:duration,dispatch_status:"awaiting_server_assignment",route_stop_count_direction_1:route1.length,route_stop_count_direction_2:route2.length};
    const {error:siteError}=await db().from("avg_construction_sites").update({status:"active",updated_at:new Date().toISOString()}).eq("id",site.id);if(siteError)throw siteError;
    const {error:updateError}=await db().from("avg_construction_measures").update({status:"active",applied_at:new Date().toISOString(),execution_result:{...result,phase:"active",progress:100},updated_at:new Date().toISOString()}).eq("id",measure.id);
    if(updateError)throw updateError;
    say(rows.length+" SEV-Fahrten angelegt. Fahrzeug- und Fahrerzuteilung erfolgt serverseitig im nächsten Dispositionslauf.");
    await load();
  }
  function clockMinutes(value){if(!value)return null;const p=String(value).split(":");return Number(p[0])*60+Number(p[1]||0);}
  async function propagateDetourDelay(incidentId,targetTrips,delayMinutes,serviceDate,measure,site){
    if(!delayMinutes)return {propagated:0,vehicle_count:0};
    const {data:assignments,error}=await db().from("avg_daily_trip_assignments").select("trip_id,vehicle_id,driver_id,status").eq("operator_id",operatorId).eq("service_date",serviceDate).eq("status","active");
    if(error)throw error;
    const tripById=new Map(state.trips.map(t=>[t.id,t])),assignmentByTrip=new Map((assignments||[]).map(a=>[a.trip_id,a]));
    const vehicles=new Map();
    targetTrips.forEach(t=>{const vehicle=assignmentByTrip.get(t.id)?.vehicle_id;if(vehicle){if(!vehicles.has(vehicle))vehicles.set(vehicle,[]);vehicles.get(vehicle).push(t);}});
    const targetIds=new Set(targetTrips.map(t=>t.id));
    const delayByTrip=new Map();
    for(const [vehicleId,starts] of vehicles){
      let rows=(assignments||[]).filter(a=>a.vehicle_id===vehicleId).map(a=>tripById.get(a.trip_id)).filter(Boolean);
      if(!rows.length)rows=state.trips.filter(t=>t.vehicle_id===vehicleId&&t.status!=="cancelled");
      const byId=new Map(rows.map(t=>[t.id,t]));starts.forEach(t=>byId.set(t.id,t));
      rows=[...byId.values()].filter(t=>clockMinutes(t.scheduled_departure_time)!==null).sort((a,b)=>clockMinutes(a.scheduled_departure_time)-clockMinutes(b.scheduled_departure_time));
      for(const startTrip of starts){
        const index=rows.findIndex(t=>t.id===startTrip.id);if(index<0)continue;
        let previousArrival=clockMinutes(startTrip.scheduled_arrival_time),remaining=delayMinutes;
        if(previousArrival===null)continue;
        for(let i=index+1;i<rows.length;i++){
          const next=rows[i],departure=clockMinutes(next.scheduled_departure_time),arrival=clockMinutes(next.scheduled_arrival_time);
          if(departure===null||arrival===null)continue;
          let dep=departure;if(dep<previousArrival)dep+=1440;
          const gap=dep-previousArrival,recovery=Math.max(0,gap-10);
          remaining=Math.max(0,remaining-recovery);
          if(remaining<=0)break;
          delayByTrip.set(next.id,Math.max(delayByTrip.get(next.id)||0,remaining));
          previousArrival=arrival;if(previousArrival<departure)previousArrival+=1440;
        }
      }
    }
    for(const [tripId,inheritedDelay] of delayByTrip.entries()){
      if(!targetIds.has(tripId))continue;
      const {error:updateError}=await db().from("avg_trip_dispositions").update({delay_minutes:Math.max(delayMinutes,inheritedDelay),updated_at:new Date().toISOString()}).eq("incident_id",incidentId).eq("trip_id",tripId).eq("service_date",serviceDate);
      if(updateError)throw updateError;
    }
    const rows=[...delayByTrip.entries()].filter(([tripId])=>!targetIds.has(tripId)).map(([tripId,delay])=>({operator_id:operatorId,incident_id:incidentId,trip_id:tripId,service_date:serviceDate,action_type:"delay",delay_minutes:delay,detour_text:"Verspätungsübertrag durch Umleitung: "+site.title,status:"active",updated_at:new Date().toISOString()}));
    if(rows.length){const {error:writeError}=await db().from("avg_trip_dispositions").upsert(rows,{onConflict:"incident_id,trip_id"});if(writeError)throw writeError;}
    return {propagated:rows.length,vehicle_count:vehicles.size};
  }
  async function tripsCallingAtStop(stopId,candidates){
    const ids=candidates.map(t=>t.id);
    if(!ids.length)return [];
    const served=new Set();
    for(let i=0;i<ids.length;i+=500){
      const {data,error}=await db().from("avg_trip_stops").select("trip_id").eq("stop_id",stopId).in("trip_id",ids.slice(i,i+500));
      if(error)throw error;
      (data||[]).forEach(row=>served.add(row.trip_id));
    }
    return candidates.filter(t=>served.has(t.id));
  }
  async function applyMeasure(measureId){
    await writeMeasureProgress(measureId,"starting",5);
    const measure=state.measures.find(x=>x.id===measureId),site=state.sites.find(x=>x.id===measure?.construction_site_id);
    if(!measure||!site)throw new Error("Baustellenmaßnahme oder Baustelle nicht gefunden.");
    const rawDate=$("operating-date")?.textContent||new Date().toLocaleDateString("de-DE");
    const p=rawDate.split(".");const serviceDate=p.length===3?p[2]+"-"+p[1]+"-"+p[0]:new Date().toISOString().slice(0,10);
    if(measure.action_type==="tram_sev"){await applyTramSev(measure,site,serviceDate);return;}
    let targetTrips=measure.trip_id?state.trips.filter(t=>t.id===measure.trip_id):state.trips.filter(t=>measure.line_id&&t.line_id===measure.line_id);
    if(!targetTrips.length)throw new Error("Keine passende Fahrt gefunden. Bitte Linie oder Einzelfahrt zuordnen.");
    if(measure.action_type==="cancel_trip"){
      let inserted=0;
      for(const trip of targetTrips){
        const {data:existing,error:checkError}=await db().from("avg_special_timetable").select("id").eq("operator_id",operatorId).eq("service_date",serviceDate).eq("trip_id",trip.id).eq("action_type","cancel").limit(1);
        if(checkError)throw checkError;
        if(existing?.length)continue;
        const {error}=await db().from("avg_special_timetable").insert({operator_id:operatorId,service_date:serviceDate,line_id:trip.line_id,trip_id:trip.id,action_type:"cancel",direction:trip.direction||1,title:"Baustelle: "+site.title,notes:measure.passenger_information||measure.detour_description||"Baustellenbedingter Fahrtausfall",status:"planned"});
        if(error)throw error;inserted++;
      }
      const result={service_date:serviceDate,cancelled_trips:inserted,total_trips:targetTrips.length,mode:"date_specific_special_timetable"};
      const {error:siteError}=await db().from("avg_construction_sites").update({status:"active",updated_at:new Date().toISOString()}).eq("id",site.id);if(siteError)throw siteError;
      const {error}=await db().from("avg_construction_measures").update({status:"active",applied_at:new Date().toISOString(),execution_result:{...result,phase:"active",progress:100},updated_at:new Date().toISOString()}).eq("id",measureId);
      if(error)throw error;
      say(inserted+" Fahrt(en) für "+serviceDate+" in den Sonderfahrplan übernommen.");await load();return;
    }
    let affectedStopId=measure.affected_stop_id||null,replacementStopId=null;
    if(measure.action_type==="replacement_stop"){
      if(!affectedStopId)throw new Error("Für eine Ersatzhaltestelle muss die ursprüngliche Haltestelle ausgewählt sein.");
      const match=state.stops.find(s=>s.name.trim().toLowerCase()===String(measure.replacement_stop_name||"").trim().toLowerCase());
      if(match)replacementStopId=match.id;
      else{
        const {data:newStop,error}=await db().from("avg_stops").insert({operator_id:operatorId,name:String(measure.replacement_stop_name||"").trim(),wheelchair_accessible:false}).select("id").single();
        if(error)throw error;replacementStopId=newStop.id;state.stops.push({id:newStop.id,name:measure.replacement_stop_name});
      }
    }
    if(measure.action_type==="skip_stop"&&!affectedStopId)throw new Error("Bitte eine betroffene Haltestelle auswählen.");
    const incidentSeverity=({info:"info",minor:"minor",warning:"major",major:"major",critical:"critical"})[site.severity]||"major";
    const details=measure.details||{},routeGeometry=Array.isArray(details.route_geometry)?details.route_geometry:[],routePoints=Array.isArray(details.route_points)?details.route_points:[];
    const delayMinutes=Math.max(0,Math.min(240,Number(details.delay_minutes)||0));
    const incidentTitle="Baustellenmaßnahme: "+site.title,sourceKey="construction_measure:"+measureId;
    let incident=measure.execution_result?.incident_id?{id:measure.execution_result.incident_id}:null;
    if(!incident){const {data:existing,error:existingError}=await db().from("avg_incidents").select("id").eq("operator_id",operatorId).eq("title",incidentTitle).eq("source_name","AVG-Baustellenmanagement").order("started_at",{ascending:false}).limit(1).maybeSingle();if(existingError)throw existingError;incident=existing||null;}
    const incidentPayload={operator_id:operatorId,title:incidentTitle,description:site.description||measure.detour_description||"Betriebliche Maßnahme aus dem Baustellenmanagement.",severity:incidentSeverity,status:"open",source_type:"system",source_name:"AVG-Baustellenmanagement",source_key:sourceKey,confirmation_status:"confirmed",affected_area:site.affected_area||site.location_address||null,affected_stop_id:["detour","bus_reroute"].includes(measure.action_type)?null:affectedStopId};
    if(incident){const {error:updateIncidentError}=await db().from("avg_incidents").update(incidentPayload).eq("id",incident.id);if(updateIncidentError)throw updateIncidentError;}
    else{const {data:createdIncident,error:incidentError}=await db().from("avg_incidents").insert(incidentPayload).select("id").single();if(incidentError)throw incidentError;incident=createdIncident;}
    await writeMeasureProgress(measureId,"incident_ready",25,{incident_id:incident.id});
    const isDetour=["detour","bus_reroute"].includes(measure.action_type),action=measure.action_type==="skip_stop"?"skip_stop":"detour";
    const dispositionPayloads=targetTrips.map(trip=>({operator_id:operatorId,incident_id:incident.id,trip_id:trip.id,service_date:serviceDate,action_type:action,delay_minutes:isDetour?delayMinutes:null,affected_stop_id:measure.action_type==="skip_stop"?affectedStopId:null,replacement_stop_id:replacementStopId,detour_text:measure.detour_description||null,passenger_text:measure.passenger_information||null,route_geometry:isDetour?routeGeometry:[],route_points:isDetour?routePoints:[],route_distance_m:isDetour&&routeGeometry.length?Number(details.route_distance_m)||null:null,route_duration_s:isDetour&&routeGeometry.length?Number(details.route_duration_s)||null:null,status:"active",updated_at:new Date().toISOString()}));
    const {error:dispError}=await db().from("avg_trip_dispositions").upsert(dispositionPayloads,{onConflict:"incident_id,trip_id"});
    if(dispError)throw dispError;
    await writeMeasureProgress(measureId,"disposition_created",55,{incident_id:incident.id});
    let skippedStopsApplied=0;
    const skippedStopIds=measure.action_type==="skip_stop"?(affectedStopId?[affectedStopId]:[]):(Array.isArray(details.skipped_stop_ids)?details.skipped_stop_ids:[]);
    for(const stopId of skippedStopIds){
      const stop=state.stops.find(x=>x.id===stopId);if(!stop)continue;
      const skipSourceKey=sourceKey+":skip:"+stopId;
      let skipIncident=null;const {data:oldSkip,error:oldSkipError}=await db().from("avg_incidents").select("id").eq("operator_id",operatorId).eq("source_key",skipSourceKey).limit(1).maybeSingle();if(oldSkipError)throw oldSkipError;skipIncident=oldSkip;
      if(!skipIncident){const {data:createdSkip,error:skipIncidentError}=await db().from("avg_incidents").insert({...incidentPayload,source_key:skipSourceKey,title:"Halt entfällt: "+stop.name+" · "+site.title,affected_stop_id:stopId,description:"Haltestelle wird aufgrund der Baustellenumleitung ausgelassen."}).select("id").single();if(skipIncidentError)throw skipIncidentError;skipIncident=createdSkip;}else{const {error:refreshSkipError}=await db().from("avg_incidents").update({...incidentPayload,source_key:skipSourceKey,title:"Halt entfällt: "+stop.name+" · "+site.title,affected_stop_id:stopId,description:"Haltestelle wird aufgrund der Baustellenumleitung ausgelassen."}).eq("id",skipIncident.id);if(refreshSkipError)throw refreshSkipError;}
      const allLinesScope=Boolean(details.skip_all_lines);
      const stopLineIds=new Set(state.lineStops.filter(x=>x.stop_id===stopId).map(x=>x.line_id));
      const candidateTrips=allLinesScope?state.trips.filter(t=>stopLineIds.has(t.line_id)&&t.status!=="cancelled"):targetTrips;
      const skipTargetTrips=await tripsCallingAtStop(stopId,candidateTrips);
      if(!skipTargetTrips.length)continue;
      const skipRows=skipTargetTrips.map(trip=>({operator_id:operatorId,incident_id:skipIncident.id,trip_id:trip.id,service_date:serviceDate,action_type:"skip_stop",affected_stop_id:stopId,passenger_text:measure.passenger_information||("Die Haltestelle "+stop.name+" entfällt baustellenbedingt."),detour_text:measure.detour_description||null,status:"active",updated_at:new Date().toISOString()}));
      const {error:skipError}=await db().from("avg_trip_dispositions").upsert(skipRows,{onConflict:"incident_id,trip_id"});if(skipError)throw skipError;
      skippedStopsApplied++;
    }
    const delayResult=isDetour&&delayMinutes>0?await propagateDetourDelay(incident.id,targetTrips,delayMinutes,serviceDate,measure,site):{propagated:0,vehicle_count:0};
    await writeMeasureProgress(measureId,"dispatch_ready",85,{incident_id:incident.id});
    const result={service_date:serviceDate,incident_id:incident.id,affected_trips:targetTrips.length,action,skipped_stops:skippedStopsApplied,delay_minutes:delayMinutes,following_trips_with_delay:delayResult.propagated,vehicles_affected:delayResult.vehicle_count,route_distance_m:details.route_distance_m||null,route_duration_s:details.route_duration_s||null,route_points:routePoints.length,resource_allocation_required:["tram_sev","bus_reroute"].includes(measure.action_type),note:["tram_sev","bus_reroute"].includes(measure.action_type)?"Fahrtanweisung aktiviert; Ersatzfahrzeug- und Fahrerzuteilung für SEV/Umleitung ist separat zu disponieren.":null};
    const {error:siteUpdateError}=await db().from("avg_construction_sites").update({status:"active",updated_at:new Date().toISOString()}).eq("id",site.id);if(siteUpdateError)throw siteUpdateError;
    const {error:updateError}=await db().from("avg_construction_measures").update({status:"active",applied_at:new Date().toISOString(),execution_result:{...result,phase:"active",progress:100,incident_id:incident.id,activated_at:new Date().toISOString()},updated_at:new Date().toISOString()}).eq("id",measureId);
    if(updateError)throw updateError;
    say("Umleitung aktiv: "+targetTrips.length+" Fahrt(en) übernommen. Die Maßnahme ist jetzt in Leitstelle und Statusplan sichtbar.");await load();
  }
  function init(){
    if(!$("construction-site-list")||!db())return;
    $("construction-create-form").addEventListener("submit",async e=>{e.preventDefault();try{await createSite(e.currentTarget);}catch(err){say(err.message,true);}});
    $("construction-refresh").addEventListener("click",()=>load());
    $("construction-site-list").addEventListener("change",async e=>{const form=e.target.closest("[data-measure-form]");if(form&&(e.target.name==="action_type"||e.target.matches("[data-measure-line]")||e.target.name==="affected_stop_id")){syncMeasureForm(form);return;}if(form&&e.target.name==="skip_all_lines"){updateSkippedStops(form);return;}if(form&&e.target.name.startsWith("sev_")){updateSevPreview(form);return;}const id=e.target.dataset.siteStatus;if(!id)return;const {error}=await db().from("avg_construction_sites").update({status:e.target.value,updated_at:new Date().toISOString()}).eq("id",id);if(error){say(error.message,true);return;}await load();});
    $("construction-site-list").addEventListener("submit",async e=>{const form=e.target.closest("[data-measure-form]");if(!form)return;e.preventDefault();try{await saveMeasure(form);}catch(err){say(err.message,true);}});
    $("construction-site-list").addEventListener("click",async e=>{const form=e.target.closest("[data-measure-form]");if(form&&e.target.matches("[data-route-calc]")){try{await calculateRoadRoute(form);}catch(err){const status=form.querySelector("[data-route-status]");if(status)status.textContent=err.message;}return;}if(form&&e.target.matches("[data-route-clear]")){const ed=routeEditor(form.dataset.measureForm);ed.points=[];ed.geometry=[];ed.distance=0;ed.duration=0;drawRouteEditor(form);return;}if(form&&e.target.dataset.removeRoutePoint!==undefined){const ed=routeEditor(form.dataset.measureForm);ed.points.splice(Number(e.target.dataset.removeRoutePoint),1);ed.geometry=[];ed.distance=0;ed.duration=0;drawRouteEditor(form);return;}const use=e.target.dataset.useDiversion;if(use){const form=e.target.closest("[data-measure-form]");if(form)form.elements.detour_description.value=use;return;}const applyId=e.target.dataset.applyMeasure;if(applyId){if(state.applyingMeasures.has(applyId))return;state.applyingMeasures.add(applyId);e.target.disabled=true;e.target.textContent="Übernahme läuft …";const progress=e.target.closest(".construction-measure")?.querySelector("[data-measure-progress]");if(progress)progress.textContent="Betriebliche Übernahme wird gestartet …";try{await applyMeasure(applyId);}catch(err){console.error("AVG Baustellenübernahme:",err);say("Übernahme fehlgeschlagen: "+err.message,true);try{await writeMeasureProgress(applyId,"failed",0,{last_error:err.message});}catch(progressError){console.error(progressError);}await load();}finally{state.applyingMeasures.delete(applyId);if($("view-construction")?.classList.contains("active"))await load();}return;}const id=e.target.dataset.measureDelete;if(id){const {error}=await db().from("avg_construction_measures").delete().eq("id",id);if(error){say(error.message,true);return;}await load();return;}const site=e.target.dataset.focusSite;if(site){$("construction-arrival-popup").hidden=true;$("construction-"+site)?.scrollIntoView({behavior:"smooth",block:"center"});}});
    window.addEventListener("avg:view-opened",async event=>{if(event.detail?.name!=="construction")return;try{if(!state.baseLoaded){await loadBase();state.baseLoaded=true;}await load();$("construction-status").textContent="Datenverbindung aktiv · "+state.lines.length+" Linien · "+state.stops.length+" Haltestellen · "+state.trips.length+" Fahrten";}catch(error){console.error("AVG Baustellen-Stammdaten:",error);$("construction-status").textContent="Stammdatenfehler";say("Linien, Haltestellen oder Fahrten konnten nicht geladen werden: "+error.message,true);}});
    state.channel=db().channel("avg-construction-live").on("postgres_changes",{event:"*",schema:"public",table:"avg_construction_sites",filter:"operator_id=eq."+operatorId},()=>{if(state.baseLoaded&&$("view-construction")?.classList.contains("active"))load(true);}).on("postgres_changes",{event:"*",schema:"public",table:"avg_construction_measures",filter:"operator_id=eq."+operatorId},()=>{if(state.baseLoaded&&$("view-construction")?.classList.contains("active"))load();}).subscribe();
    window.setInterval(()=>{if(state.baseLoaded&&$("view-construction")?.classList.contains("active"))load();},30000);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
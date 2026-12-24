(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { sites: [], measures: [], lines: [], stops: [], lineStops: [], trips: [], channel: null, known: new Set(), loading: false };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const say = (message,bad=false) => { const el=$("construction-feedback"); if(el){el.textContent=message;el.className=bad?"feedback-error":"";} };
  const distance = (a,b) => { const r=Math.PI/180,dy=(a.lat-b.lat)*r,dx=(a.lng-b.lng)*r; const q=Math.sin(dy/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dx/2)**2; return 6371000*2*Math.atan2(Math.sqrt(q),Math.sqrt(1-q)); };
  const lineName = id => state.lines.find(x=>x.id===id)?.line_number || "Linie";
  const stopName = id => state.stops.find(x=>x.id===id)?.name || "Haltestelle";
  const statusLabel = {reported:"Eingegangen",checking:"Wird geprüft",planned:"Umplanung vorbereitet",active:"Aktiv",completed:"Abgeschlossen",cancelled:"Zurückgezogen"};
  const actionLabel = {cancel_trip:"Fahrt streichen",skip_stop:"Haltestelle auslassen",replacement_stop:"Ersatzhaltestelle",detour:"Umleitung",tram_sev:"Schienenersatzverkehr (SEV)",bus_reroute:"Busumleitung"};
  async function loadBase(){
    const [lines,stops,lineStops,trips] = await Promise.all([
      db().from("avg_lines").select("id,line_number,name,mode").eq("operator_id",operatorId).order("line_number"),
      db().from("avg_stops").select("id,name,latitude,longitude").eq("operator_id",operatorId).order("name"),
      db().from("avg_line_stops").select("line_id,stop_id,direction,stop_sequence"),
      db().from("avg_trips").select("id,line_id,trip_number,direction,scheduled_departure_time,scheduled_arrival_time,calendar_id,status").eq("operator_id",operatorId).order("scheduled_departure_time").limit(5000)
    ]);
    for(const x of [lines,stops,lineStops,trips])if(x.error)throw x.error;
    state.lines=lines.data||[];state.stops=stops.data||[];state.lineStops=lineStops.data||[];state.trips=trips.data||[];
    $("construction-line").innerHTML='<option value="">Alle betroffenen Linien</option>'+state.lines.map(x=>'<option value="'+x.id+'">'+safe(x.line_number)+' · '+safe(x.name||"")+'</option>').join("");
  }
  function impact(site){
    const stopIds=new Set(Array.isArray(site.affected_stop_ids)?site.affected_stop_ids:[]);
    const hasCoords=site.location_latitude!==null&&site.location_latitude!==undefined&&site.location_longitude!==null&&site.location_longitude!==undefined&&Number.isFinite(Number(site.location_latitude))&&Number.isFinite(Number(site.location_longitude));
    if(hasCoords){
      const point={lat:Number(site.location_latitude),lng:Number(site.location_longitude)},radius=Math.max(50,Number(site.impact_radius_m)||500);
      state.stops.filter(s=>s.latitude!==null&&s.latitude!==undefined&&s.longitude!==null&&s.longitude!==undefined&&Number.isFinite(Number(s.latitude))&&Number.isFinite(Number(s.longitude))&&distance(point,{lat:Number(s.latitude),lng:Number(s.longitude)})<=radius).forEach(s=>stopIds.add(s.id));
    }
    const stops=state.stops.filter(s=>stopIds.has(s.id));
    const validLineIds=new Set(state.lines.map(x=>x.id));
    const lineIds=new Set(state.lineStops.filter(x=>stopIds.has(x.stop_id)&&validLineIds.has(x.line_id)).map(x=>x.line_id));
    if(Array.isArray(site.affected_line_ids))site.affected_line_ids.forEach(id=>{if(validLineIds.has(id))lineIds.add(id);});
    const lines=state.lines.filter(x=>lineIds.has(x.id));
    const trips=state.trips.filter(t=>lineIds.has(t.line_id)&&t.status!=="cancelled");
    return {stops,lines,trips};
  }
  async function load(showNew=false){
    if(state.loading)return;state.loading=true;
    try{
      const [sites,measures]=await Promise.all([
        db().from("avg_construction_sites").select("*").eq("operator_id",operatorId).order("detected_at",{ascending:false}),
        db().from("avg_construction_measures").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false})
      ]);
      if(sites.error)throw sites.error;if(measures.error)throw measures.error;
      state.sites=sites.data||[];state.measures=measures.data||[];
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
  function render(){
    $("construction-active-count").textContent=state.sites.filter(x=>["reported","checking","planned","active"].includes(x.status)).length;
    $("construction-measure-count").textContent=state.measures.filter(x=>x.status!=="cancelled").length;
    $("construction-sites-count").textContent=state.sites.length;
    const host=$("construction-site-list");
    if(!state.sites.length){host.innerHTML='<div class="table-empty">Noch keine Baustellenmeldungen vorhanden.</div>';return;}
    host.innerHTML=state.sites.map(site=>{
      const im=impact(site),measures=state.measures.filter(x=>x.construction_site_id===site.id);
      const lines=im.lines.map(x=>x.line_number).join(", ")||"Keine Linie automatisch erkannt";
      const stops=im.stops.map(x=>x.name).join(", ")||"Keine Haltestelle im Suchradius";
      const start=site.starts_at?new Date(site.starts_at).toLocaleString("de-DE"):"Beginn offen",end=site.ends_at?new Date(site.ends_at).toLocaleString("de-DE"):"Ende offen";
      const options=state.lines.map(x=>'<option value="'+x.id+'">'+safe(x.line_number)+' · '+safe(x.name||"")+'</option>').join("");
      const tripOptions=im.trips.slice(0,200).map(x=>'<option value="'+x.id+'">'+safe(lineName(x.line_id))+' · '+safe(x.trip_number||x.id.slice(0,8))+' · '+safe(String(x.scheduled_departure_time||"").slice(0,5))+'</option>').join("");
      const stopOptions=im.stops.map(x=>'<option value="'+x.id+'">'+safe(x.name)+'</option>').join("");
      return '<article class="construction-site" id="construction-'+site.id+'"><header><div><span class="construction-severity '+safe(site.severity)+'">'+safe(site.severity==="critical"?"Betriebsbehindernd":site.severity==="info"?"Information":"Störung")+'</span><h3>'+safe(site.title)+'</h3><small>'+safe(statusLabel[site.status]||site.status)+' · '+safe(site.location_address||site.affected_area||"Standort offen")+'</small></div><div class="construction-site-actions"><select data-site-status="'+site.id+'" aria-label="Baustellenstatus"><option value="reported" '+(site.status==="reported"?"selected":"")+'>Eingegangen</option><option value="checking" '+(site.status==="checking"?"selected":"")+'>Wird geprüft</option><option value="planned" '+(site.status==="planned"?"selected":"")+'>Umplanung vorbereitet</option><option value="active" '+(site.status==="active"?"selected":"")+'>Aktiv</option><option value="completed" '+(site.status==="completed"?"selected":"")+'>Abgeschlossen</option><option value="cancelled" '+(site.status==="cancelled"?"selected":"")+'>Zurückgezogen</option></select></div></header>'+
      '<div class="construction-site-meta">'+start+' – '+end+' · Suchradius '+Number(site.impact_radius_m||500)+' m · '+safe(site.road_closure||"")+'</div>'+
      (site.description?'<p>'+safe(site.description)+'</p>':"")+
      '<div class="construction-impact"><strong>Automatische Betroffenheitsanalyse</strong><span><b>Linien:</b> '+safe(lines)+'</span><span><b>Haltestellen:</b> '+safe(stops)+'</span><span><b>Fahrten auf diesen Linien:</b> '+im.trips.length+' (Näherungswert; Fahrtabschnitte bitte prüfen)</span></div>'+
      '<details class="construction-planning" open><summary>Disposition planen · '+measures.length+' Maßnahmen</summary>'+
      '<form class="construction-measure-form" data-measure-form="'+site.id+'"><label>Maßnahme<select name="action_type" required>'+Object.entries(actionLabel).map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join("")+'</select></label>'+
      '<label>Linie<select name="line_id"><option value="">Linie auswählen</option>'+options+'</select></label>'+
      '<label>Betroffene Fahrt<select name="trip_id"><option value="">Alle / keine Einzelfahrt</option>'+tripOptions+'</select></label>'+
      '<label>Haltestelle<select name="affected_stop_id"><option value="">Keine konkrete Haltestelle</option>'+stopOptions+'</select></label>'+
      '<label class="replacement-field">Ersatzhaltestelle<input name="replacement_stop_name" maxlength="160" placeholder="Name / Standort der Ersatzhaltestelle"></label>'+
      '<label class="detour-field">Umleitungsweg / SEV-Konzept<textarea name="detour_description" rows="2" maxlength="1000" placeholder="Streckenführung, Ersatzbusse, Haltestellen und Hinweise"></textarea></label>'+
      '<label class="passenger-field">Fahrgastinformation<textarea name="passenger_information" rows="2" maxlength="600" placeholder="Hinweis für Fahrgäste"></textarea></label>'+
      '<button class="primary-button" type="submit">Maßnahme als Entwurf speichern</button></form>'+
      (measures.length?'<div class="construction-measures">'+measures.map(m=>'<div class="construction-measure"><div><strong>'+safe(actionLabel[m.action_type]||m.action_type)+'</strong><small>'+safe(m.line_id?lineName(m.line_id):"Linie offen")+(m.trip_id?" · Fahrt "+safe(state.trips.find(t=>t.id===m.trip_id)?.trip_number||"zugeordnet"):"")+(m.affected_stop_id?" · "+safe(stopName(m.affected_stop_id)):"")+'</small>'+(m.replacement_stop_name?'<small>Ersatz: '+safe(m.replacement_stop_name)+'</small>':"")+(m.detour_description?'<p>'+safe(m.detour_description)+'</p>':"")+(m.passenger_information?'<p>Fahrgastinfo: '+safe(m.passenger_information)+'</p>':"")+'</div><div><span class="measure-status">'+safe(m.status==="draft"?"Entwurf":m.status==="approved"?"Freigegeben":m.status==="active"?"Aktiv":"Abgebrochen")+'</span><button type="button" class="control-action" data-measure-delete="'+m.id+'">Entfernen</button></div></div>').join("")+'</div>':"")+
      '</details></article>';
    }).join("");
  }
  async function createSite(form){
    const f=new FormData(form),lat=f.get("location_latitude"),lng=f.get("location_longitude");
    const payload={operator_id:operatorId,title:String(f.get("title")).trim(),description:f.get("description")||null,source_type:f.get("source_type"),severity:f.get("severity"),starts_at:f.get("starts_at")?new Date(f.get("starts_at")).toISOString():null,ends_at:f.get("ends_at")?new Date(f.get("ends_at")).toISOString():null,affected_area:f.get("affected_area")||null,location_address:f.get("location_address")||null,location_latitude:lat?Number(lat):null,location_longitude:lng?Number(lng):null,impact_radius_m:Number(f.get("impact_radius_m")||500),road_closure:f.get("road_closure")};
    const {error}=await db().from("avg_construction_sites").insert(payload);if(error)throw error;
    form.reset();$("construction-radius").value="500";say("Baustellenmeldung aufgenommen. Die Betroffenheitsanalyse wurde aktualisiert.");await load(true);
  }
  async function saveMeasure(form){
    const f=new FormData(form),siteId=form.dataset.measureForm;
    const payload={operator_id:operatorId,construction_site_id:siteId,action_type:f.get("action_type"),line_id:f.get("line_id")||null,trip_id:f.get("trip_id")||null,affected_stop_id:f.get("affected_stop_id")||null,replacement_stop_name:f.get("replacement_stop_name")||null,detour_description:f.get("detour_description")||null,passenger_information:f.get("passenger_information")||null,status:"draft"};
    if(payload.action_type==="replacement_stop"&&!payload.replacement_stop_name)throw new Error("Bitte eine Ersatzhaltestelle angeben.");
    if(["detour","tram_sev","bus_reroute"].includes(payload.action_type)&&!payload.detour_description)throw new Error("Bitte den Umleitungs- oder SEV-Plan beschreiben.");
    const {error}=await db().from("avg_construction_measures").insert(payload);if(error)throw error;
    say("Dispositionsmaßnahme als Entwurf gespeichert.");await load();
  }
  function init(){
    if(!$("construction-site-list")||!db())return;
    $("construction-create-form").addEventListener("submit",async e=>{e.preventDefault();try{await createSite(e.currentTarget);}catch(err){say(err.message,true);}});
    $("construction-refresh").addEventListener("click",()=>load());
    $("construction-site-list").addEventListener("change",async e=>{const id=e.target.dataset.siteStatus;if(!id)return;const {error}=await db().from("avg_construction_sites").update({status:e.target.value,updated_at:new Date().toISOString()}).eq("id",id);if(error){say(error.message,true);return;}await load();});
    $("construction-site-list").addEventListener("submit",async e=>{const form=e.target.closest("[data-measure-form]");if(!form)return;e.preventDefault();try{await saveMeasure(form);}catch(err){say(err.message,true);}});
    $("construction-site-list").addEventListener("click",async e=>{const id=e.target.dataset.measureDelete;if(id){const {error}=await db().from("avg_construction_measures").delete().eq("id",id);if(error){say(error.message,true);return;}await load();return;}const site=e.target.dataset.focusSite;if(site){$("construction-arrival-popup").hidden=true;$("construction-"+site)?.scrollIntoView({behavior:"smooth",block:"center"});}});
    load();
    state.channel=db().channel("avg-construction-live").on("postgres_changes",{event:"*",schema:"public",table:"avg_construction_sites",filter:"operator_id=eq."+operatorId},()=>load(true)).on("postgres_changes",{event:"*",schema:"public",table:"avg_construction_measures",filter:"operator_id=eq."+operatorId},()=>load()).subscribe();
    window.setInterval(()=>load(),30000);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
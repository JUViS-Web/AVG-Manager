(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { messages: [], vehicles: [], lines: [], channel: null, scanning: false };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const fleetNo = n => Number(n)>=201?String(n):String(n??"").padStart(3,"0");
  const typeLabels = {message:"Funkmeldung",delay:"Verspätung",technical:"Technische Störung",traffic:"Verkehrsbehinderung",emergency:"Notfall",automatic:"Automatische Meldung"};
  function feedback(message,error=false){const el=$("radio-feedback");if(el){el.textContent=message;el.className=error?"feedback-error":"";}}
  function vehicleLabel(id){const v=state.vehicles.find(x=>x.id===id);return v?(v.mode==="tram"?"Tram ":"Bus ")+fleetNo(v.fleet_number):"Unbekanntes Fahrzeug";}
  function lineLabel(id){const l=state.lines.find(x=>x.id===id);return l?"Linie "+l.line_number:"";}
  function render(){
    const feed=$("radio-feed");if(!feed)return;
    $("radio-message-count").textContent=state.messages.length+" Meldungen";
    if(!state.messages.length){feed.innerHTML='<div class="table-empty">Noch keine Funkmeldungen vorhanden.</div>';return;}
    feed.innerHTML=state.messages.map(m=>{
      const outgoing=m.direction==="control_to_driver";
      const automatic=m.sender_type==="system";
      const when=new Date(m.created_at).toLocaleString("de-DE",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});
      const vehicle=m.target_vehicle_id?vehicleLabel(m.target_vehicle_id):"";
      const line=m.line_id?lineLabel(m.line_id):"";
      return '<article class="radio-message '+(outgoing?"outgoing":"incoming")+(automatic?" automatic":"")+'"><div class="radio-message-head"><strong>'+safe(m.sender_label)+'</strong><span>'+when+'</span></div><div class="radio-message-meta">'+(outgoing?"An: ":"")+safe(vehicle||"Leitstelle")+(line?" · "+safe(line):"")+' · '+safe(typeLabels[m.message_type]||m.message_type)+'</div><p>'+safe(m.content)+'</p>'+(automatic?'<span class="radio-auto-tag">AUTOMATISCH</span>':"")+'</article>';
    }).join("");
    feed.scrollTop=feed.scrollHeight;
  }
  async function loadMessages(){
    const {data,error}=await db().from("avg_radio_messages").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false}).limit(100);
    if(error){$("radio-connection-state").textContent="Datenbankfehler";console.error("Busfunk:",error);return;}
    state.messages=(data||[]).reverse();render();$("radio-connection-state").textContent="Live-Verbindung aktiv";
  }
  function fillVehicles(){
    const select=$("radio-target-vehicle");if(!select)return;
    select.innerHTML='<option value="">Fahrzeug auswählen …</option>'+state.vehicles.map(v=>'<option value="'+v.id+'">'+(v.mode==="tram"?"Tram ":"Bus ")+fleetNo(v.fleet_number)+'</option>').join("");
  }
  function updateDirection(){
    const driver=$("radio-direction").value==="driver_to_control";
    $("radio-target-label").querySelector("label")?.remove();
    $("radio-target-label").firstChild.textContent=driver?"Fahrzeug / Fahrer":"Empfänger";
  }
  async function sendMessage(event){
    event.preventDefault();
    const form=event.currentTarget,fd=new FormData(form),direction=String(fd.get("direction")),vehicleId=String(fd.get("vehicle_id")||"");
    const content=String(fd.get("content")||"").trim();
    if(!vehicleId){feedback("Bitte ein Fahrzeug auswählen.",true);return;}
    if(!content){feedback("Bitte einen Nachrichtentext eingeben.",true);return;}
    const vehicle=state.vehicles.find(v=>v.id===vehicleId);if(!vehicle){feedback("Fahrzeug nicht gefunden.",true);return;}
    const driver=direction==="driver_to_control";
    const payload={operator_id:operatorId,direction,sender_type:driver?"driver":"control",sender_label:driver?vehicleLabel(vehicleId):"Leitstelle",target_vehicle_id:vehicleId,line_id:null,message_type:String(fd.get("message_type")||"message"),content};
    const button=form.querySelector('button[type="submit"]');button.disabled=true;
    const {data,error}=await db().from("avg_radio_messages").insert(payload).select().single();
    button.disabled=false;
    if(error){feedback("Funkmeldung konnte nicht gesendet werden: "+error.message,true);return;}
    state.messages.push(data);state.messages=state.messages.slice(-100);render();form.elements.content.value="";
    feedback(driver?"Fahrer-Funkmeldung an die Leitstelle gesendet.":"Funkmeldung an "+vehicleLabel(vehicleId)+" gesendet.");
    if(!driver) simulateDriverReply(data,vehicle);
  }
  async function simulateDriverReply(message,vehicle){
    const delay=1800+Math.floor(Math.random()*2200);
    window.setTimeout(async()=>{
      const replies={
        message:["Verstanden, Leitstelle. Wir führen den Auftrag aus.","Hier "+vehicleLabel(vehicle.id)+", Meldung angekommen. Wir melden uns bei Änderungen.","Leitstelle, verstanden. Ende."],
        delay:["Leitstelle, hier "+vehicleLabel(vehicle.id)+". Wir haben derzeit eine Verspätung und melden die weitere Entwicklung.","Verstanden. Wir achten auf die Anschlüsse und geben eine Rückmeldung."],
        technical:["Leitstelle, hier "+vehicleLabel(vehicle.id)+". Wir prüfen die technische Auffälligkeit und melden den Befund.","Verstanden. Fahrzeug wird überprüft. Weitere Meldung folgt."],
        traffic:["Hier "+vehicleLabel(vehicle.id)+". Verkehrslage ist aufgenommen, wir prüfen eine sichere Weiterfahrt.","Verstanden, wir melden uns sobald die Strecke wieder frei ist."],
        emergency:["Leitstelle, hier "+vehicleLabel(vehicle.id)+". Notfallmeldung verstanden. Wir benötigen weitere Unterstützung.","Verstanden. Wir sichern die Situation und warten auf weitere Anweisungen."]
      };
      const choices=replies[message.message_type]||replies.message;
      const content=choices[Math.floor(Math.random()*choices.length)];
      const {data,error}=await db().from("avg_radio_messages").insert({
        operator_id:operatorId,direction:"driver_to_control",sender_type:"driver",
        sender_label:vehicleLabel(vehicle.id),target_vehicle_id:vehicle.id,
        line_id:message.line_id||null,message_type:"message",content,
        source_key:"reply:"+message.id
      }).select().single();
      if(error){if(error.code!=="23505")console.warn("Fahrerantwort:",error.message);return;}
      if(data&&!state.messages.some(item=>item.id===data.id)){state.messages.push(data);state.messages=state.messages.slice(-100);render();}
    },delay);
  }
  async function insertAutomatic(sourceKey,vehicleId,lineId,content,title,severity="warning"){
    const payload={operator_id:operatorId,direction:"system_to_control",sender_type:"system",sender_label:"AVG-Betriebssystem",target_vehicle_id:vehicleId||null,line_id:lineId||null,message_type:"automatic",content,source_key:sourceKey};
    const incidentPayload={operator_id:operatorId,title,description:content,severity,status:"open",vehicle_id:vehicleId||null,line_id:lineId||null,source_key:sourceKey};
    const [radioResult,incidentResult]=await Promise.all([
      db().from("avg_radio_messages").insert(payload).select().single(),
      db().from("avg_incidents").insert(incidentPayload).select().single()
    ]);
    if(radioResult.error&&radioResult.error.code!=="23505")console.warn("Automatische Funkmeldung:",radioResult.error.message);
    if(incidentResult.error&&incidentResult.error.code!=="23505")console.warn("Automatische Störungsmeldung:",incidentResult.error.message);
    if(radioResult.data){state.messages.push(radioResult.data);state.messages=state.messages.slice(-100);render();}
    if(incidentResult.data)window.dispatchEvent(new CustomEvent("avg:incident-created"));
  }
  async function scanAutomaticEvents(){
    if(state.scanning||!db())return;state.scanning=true;
    try{
      const [vehicles,trips]=await Promise.all([
        db().from("avg_vehicles").select("id,fleet_number,mode,status").eq("operator_id",operatorId).in("status",["maintenance","out_of_service"]),
        db().from("avg_trips").select("id,line_id,vehicle_id,trip_number,status").eq("operator_id",operatorId).eq("status","cancelled").not("vehicle_id","is",null).limit(300)
      ]);
      if(vehicles.error||trips.error)throw vehicles.error||trips.error;
      for(const v of vehicles.data||[]){
        const status=v.status==="maintenance"?"ist in die Werkstatt überführt worden":"wurde außer Betrieb genommen";
        await insertAutomatic("vehicle:"+v.id+":"+v.status,v.id,null,vehicleLabel(v.id)+" "+status+". Bitte Disposition prüfen.",vehicleLabel(v.id)+" – "+(v.status==="maintenance"?"Werkstattmeldung":"Fahrzeug außer Betrieb"),v.status==="out_of_service"?"critical":"warning");
      }
      for(const t of trips.data||[]){
        const line=state.lines.find(l=>l.id===t.line_id);
        await insertAutomatic("trip:"+t.id+":cancelled",t.vehicle_id,t.line_id,"Fahrt "+(t.trip_number||t.id.slice(0,8))+" auf "+(line?"Linie "+line.line_number:"einer Linie")+" wurde abgebrochen. Fahrzeug "+vehicleLabel(t.vehicle_id)+" melden.","Fahrt "+(t.trip_number||t.id.slice(0,8))+" ausgefallen","warning");
      }
    }catch(error){console.warn("Automatische Störungserkennung:",error.message);}
    finally{state.scanning=false;}
  }
  async function init(){
    if(!db())return;
    try{
      const [vehicles,lines]=await Promise.all([
        db().from("avg_vehicles").select("id,fleet_number,mode,status").eq("operator_id",operatorId).order("fleet_number"),
        db().from("avg_lines").select("id,line_number").eq("operator_id",operatorId)
      ]);
      if(vehicles.error||lines.error)throw vehicles.error||lines.error;
      state.vehicles=vehicles.data||[];state.lines=lines.data||[];fillVehicles();
      $("radio-direction").addEventListener("change",updateDirection);
      $("radio-send-form").addEventListener("submit",sendMessage);
      await loadMessages();await scanAutomaticEvents();
      state.channel=db().channel("avg-radio-live").on("postgres_changes",{event:"*",schema:"public",table:"avg_radio_messages",filter:"operator_id=eq."+operatorId},payload=>{
        if(payload.eventType==="INSERT"&&!state.messages.some(m=>m.id===payload.new.id)){state.messages.push(payload.new);state.messages=state.messages.slice(-100);render();}
        if(payload.eventType==="UPDATE"){const i=state.messages.findIndex(m=>m.id===payload.new.id);if(i>=0)state.messages[i]=payload.new;render();}
      }).subscribe(status=>$("radio-connection-state").textContent=status==="SUBSCRIBED"?"Live-Verbindung aktiv":"Verbindung: "+status);
      window.setInterval(scanAutomaticEvents,20000);
      window.setInterval(loadMessages,60000);
    }catch(error){$("radio-connection-state").textContent="Fehler: "+error.message;const feed=$("radio-feed");if(feed)feed.innerHTML='<div class="table-empty">Funkdaten konnten nicht geladen werden: '+safe(error.message)+'</div>';console.error("AVG-Busfunk:",error);}
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
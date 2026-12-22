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
  function buildDriverReply(message,vehicle){
    const original=String(message.content||"").trim();
    const text=original.toLocaleLowerCase("de-DE").replace(/[.!?,;:]+/g," ").replace(/\\s+/g," ").trim();
    const name=vehicleLabel(vehicle.id);
    const greeting=/^(hallo|hi|hey|guten morgen|guten tag|guten abend|moin|servus)(\\b|$)/.test(text);
    const thanks=/\\b(danke|besten dank|vielen dank)\\b/.test(text);
    const farewell=/\\b(tschüss|tschuess|auf wiederhören|schönen feierabend|gute fahrt)\\b/.test(text);
    const question=/\\?/.test(original)||/^(wie|was|wo|wann|warum|wer|ist|habt|hat|könnt|koennt|kannst|können|koennen)\\b/.test(text);
    const acknowledgement=/\\b(verstehen|verstanden|zur kenntnis|wird gemacht|bitte bestätigen|bestätigen)\\b/.test(text);
    if(greeting){
      const salutation=/guten morgen/.test(text)?"Guten Morgen":/guten tag/.test(text)?"Guten Tag":/guten abend/.test(text)?"Guten Abend":/moin/.test(text)?"Moin":"Hallo";
      return salutation+" Leitstelle, hier "+name.+" Wir sind auf Empfang. Was gibt es?";
    }
    if(farewell)return "Danke, Leitstelle. "+name+" verabschiedet sich. Auf Wiederhören.";
    if(thanks)return "Gern, Leitstelle. "+name+" bedankt sich. Wir bleiben auf Empfang.";
    if(question){
      if(/standort|wo seid|position/.test(text))return "Leitstelle, hier "+name+". Wir sind unterwegs auf unserer Linie. Die genaue Position ist in der Fahrzeugübersicht zu sehen.";
      if(/verspät|pünkt|puenkt|zeitplan|fahrplan/.test(text))return "Leitstelle, hier "+name+". Wir prüfen unsere Fahrplanlage und melden eine konkrete Abweichung umgehend.";
      if(/alles klar|alles in ordnung|störung|stoerung|problem/.test(text))return "Leitstelle, hier "+name+". Aktuell liegt uns keine weitere Meldung vor. Wir beobachten die Lage.";
      return "Leitstelle, hier "+name+". Ihre Frage ist angekommen. Wir prüfen das und geben Ihnen gleich Rückmeldung.";
    }
    if(acknowledgement)return "Verstanden, Leitstelle. "+name+" führt die Anweisung aus und meldet sich, falls es Abweichungen gibt.";
    if(message.message_type==="emergency")return "Leitstelle, hier "+name+". Notfallmeldung verstanden. Wir sichern die Situation und benötigen gegebenenfalls Unterstützung.";
    if(message.message_type==="technical")return "Leitstelle, hier "+name+". Wir prüfen die technische Auffälligkeit und melden den Befund.";
    if(message.message_type==="delay")return "Leitstelle, hier "+name+". Wir haben die Verspätungsmeldung aufgenommen und melden die weitere Entwicklung.";
    if(message.message_type==="traffic")return "Leitstelle, hier "+name+". Verkehrshinweis angekommen. Wir prüfen eine sichere Weiterfahrt.";
    if(/links|rechts|umleitung|ausweich|strecke|route/.test(text))return "Verstanden, Leitstelle. "+name+" beachtet den Streckenhinweis und folgt der angegebenen Umleitung.";
    if(/halt|warten|stehen bleiben|stehenbleiben/.test(text))return "Verstanden, Leitstelle. "+name+" hält an geeigneter Stelle und wartet auf weitere Anweisung.";
    if(/weiterfahren|weiter fahr|fahrt fortsetzen|freigabe/.test(text))return "Verstanden, Leitstelle. "+name+" setzt die Fahrt entsprechend Ihrer Anweisung fort.";
    return "Leitstelle, hier "+name+". Ihre Meldung „"+original.slice(0,120)+"“ ist angekommen. Wir haben den Auftrag aufgenommen und melden uns bei Bedarf.";
  }
  async function simulateDriverReply(message,vehicle){
    const delay=1400+Math.floor(Math.random()*900);
    window.setTimeout(async()=>{
      const content=buildDriverReply(message,vehicle);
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
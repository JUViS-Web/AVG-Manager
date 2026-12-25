(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { messages: [], vehicles: [], lines: [], channel: null, scanning: false };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const fleetNo = n => Number(n)>=201?String(n):String(n??"").padStart(3,"0");
  const typeLabels = {message:"Funkmeldung",delay:"Verspätung",technical:"Technische Störung",traffic:"Verkehrsbehinderung",emergency:"Notfall",automatic:"Automatische Meldung"};
  const radioTemplates = {
    greeting:{type:"message",text:"Guten Morgen, hier ist die Leitstelle. Sind Sie auf Empfang?",hint:"Der Fahrer begrüßt die Leitstelle und bestätigt seine Funkbereitschaft."},
    location:{type:"message",text:"Bitte nennen Sie Ihren aktuellen Standort und die nächste Haltestelle.",hint:"Der Fahrer verweist auf seine Position. Die genaue Position wird weiterhin auf der Karte geprüft."},
    delay:{type:"delay",text:"Bitte teilen Sie uns mit, ob Sie pünktlich sind oder wie viele Minuten Verspätung Sie aktuell haben.",hint:"Der Fahrer meldet seine Fahrplanlage; konkrete Minuten werden nicht erfunden."},
    traffic:{type:"traffic",text:"Gibt es auf Ihrer Strecke aktuell Stau, eine Sperrung oder eine andere Verkehrsbehinderung?",hint:"Der Fahrer kann eine eigene Beobachtung melden, aber keine externe Verkehrslage behaupten."},
    vehicle:{type:"technical",text:"Ist mit Ihrem Fahrzeug alles in Ordnung? Liegen technische Störungen oder Auffälligkeiten vor?",hint:"Der Fahrer meldet den bekannten Fahrzeugstatus und weist auf die Grenzen einer technischen Prüfung hin."},
    hold:{type:"message",text:"Bitte halten Sie an der nächsten geeigneten und sicheren Stelle an und warten Sie auf weitere Anweisung.",hint:"Der Fahrer bestätigt das Anhalten und Warten."},
    continue:{type:"message",text:"Die Strecke ist wieder freigegeben. Bitte fahren Sie vorsichtig weiter und melden Sie neue Behinderungen.",hint:"Der Fahrer bestätigt die Weiterfahrt."},
    detour:{type:"traffic",text:"Bitte beachten Sie die angekündigte Umleitung und folgen Sie der ausgeschilderten Umleitungsstrecke. Bestätigen Sie den Empfang.",hint:"Der Fahrer bestätigt den Umleitungshinweis; eine konkrete Route wird nicht hinzuerfunden."},
    passengers:{type:"message",text:"Bitte informieren Sie die Fahrgäste über die aktuelle Situation und bestätigen Sie, sobald die Information erfolgt ist.",hint:"Der Fahrer bestätigt die Fahrgastinformation."},
    technical:{type:"technical",text:"Bitte prüfen Sie die gemeldete technische Auffälligkeit, soweit dies sicher möglich ist, und teilen Sie uns den Befund mit.",hint:"Der Fahrer bestätigt die Prüfung und meldet einen Befund nur, wenn einer vorliegt."},
    emergency:{type:"emergency",text:"Es liegt eine Notfallmeldung vor. Bitte bringen Sie das Fahrzeug, sofern erforderlich, sicher zum Stillstand und melden Sie Ihre Lage sowie benötigte Unterstützung.",hint:"Der Fahrer bestätigt den Notfallhinweis und meldet, ob Unterstützung benötigt wird."},
    ack:{type:"message",text:"Bitte bestätigen Sie den Empfang dieser Funkmeldung und wiederholen Sie kurz den erhaltenen Auftrag.",hint:"Der Fahrer quittiert den Empfang und fasst den Auftrag zusammen."}
  };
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
      return '<article class="radio-message '+(outgoing?"outgoing":"incoming")+(automatic?" automatic":"")+'"><div class="radio-message-head"><strong>'+safe(m.sender_label)+'</strong><span>'+when+'</span></div><div class="radio-message-meta">'+(outgoing?"An: ":"")+safe(vehicle||"Leitstelle")+(line?" · "+safe(line):"")+' · '+safe(typeLabels[m.message_type]||m.message_type)+'</div><p>'+safe(m.content)+'</p>'+(automatic?'<span class="radio-auto-tag">AUTOMATISCH</span>':"")+(m.direction==="driver_to_control"&&!m.acknowledged_at&&!String(m.source_key||"").startsWith("reply:")?'<button class="text-button radio-ack-button" data-radio-ack="'+m.id+'" type="button">Als bearbeitet markieren</button>':m.acknowledged_at?'<span class="radio-outgoing-tag">BEARBEITET</span>':"")+'</article>';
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
    if(driver && ["delay","technical","traffic","emergency"].includes(payload.message_type)){
      const type=payload.message_type==="delay"?"delay":payload.message_type==="technical"?"technical":payload.message_type==="traffic"?"traffic":"other";
      const title=payload.message_type==="delay"?"Verspätungsmeldung von "+vehicleLabel(vehicleId):payload.message_type==="technical"?"Technische Störung gemeldet von "+vehicleLabel(vehicleId):"Verkehrs-/Betriebsmeldung von "+vehicleLabel(vehicleId);
      const operating=($("operating-date")?.textContent||"22.12.2026").split(".");
      const date=operating.length===3?operating[2]+"-"+operating[1]+"-"+operating[0]:new Date().toISOString().slice(0,10);
      const start=date+"T"+(($("simulation-clock")?.textContent||"05:00:00").slice(0,8));
      const op=await db().from("avg_operational_events").insert({operator_id:operatorId,event_type:type,source_type:"fahrer",status:"active",severity:payload.message_type==="emergency"?"critical":"warning",title,description:content,vehicle_ids:[vehicleId],action_type:"information",starts_at:new Date(start).toISOString(),notify_drivers:false,notify_passengers:false}).select().single();
      if(op.error)feedback("Funkmeldung gesendet, aber Übernahme ins Betriebsmanagement fehlgeschlagen: "+op.error.message,true);
      else window.dispatchEvent(new CustomEvent("avg:operations-updated"));
    }
    feedback(driver?"Fahrer-Funkmeldung an die Leitstelle gesendet und im Betriebsmanagement erfasst.":"Funkmeldung an "+vehicleLabel(vehicleId)+" gesendet.");
    if(!driver) simulateDriverReply(data,vehicle);
  }
  function buildDriverReply(message,vehicle){
    const original=String(message.content||"").trim();
    const text=original.toLocaleLowerCase("de-DE")
      .normalize("NFD").replace(/[\u0300-\u036f]/g,"")
      .replace(/[’']/g," ")
      .replace(/[^\p{L}\p{N}?.!,-]/gu," ")
      .replace(/\s+/g," ").trim();
    const name=vehicleLabel(vehicle.id);
    const answers=[];
    const has=(...patterns)=>patterns.some(pattern=>pattern.test(text));
    const greeting=/\b(hallo|hi|hey|moin|servus|guten morgen|guten tag|guten abend)\b/.test(text);
    const question=original.includes("?")||/^(wie|was|wo|wann|warum|wer|welche|welcher|wieviel|wie viel|ist|sind|habt|hat|konnt|kannst|konnen|kann)\b/.test(text);
    const isOut=vehicle.status==="out_of_service";
    const isWorkshop=vehicle.status==="maintenance";

    if(has(/\b(auf empfang|funkbereit|hoeren sie mich|funkverbindung)\b/))
      answers.push("Leitstelle, hier "+name+". Wir sind auf Empfang und können Sie klar verstehen.");

    if(greeting){
      const salutation=has(/\bguten morgen\b/)? "Guten Morgen":has(/\bguten tag\b/)? "Guten Tag":has(/\bguten abend\b/)? "Guten Abend":has(/\bmoin\b/)? "Moin":"Hallo";
      answers.push(salutation+" Leitstelle, hier "+name+". Wir sind auf Empfang.");
    }

    if(has(/\b(danke|besten dank|vielen dank|dankeschon)\b/))
      answers.push("Gern, Leitstelle. "+name+" bleibt auf Empfang.");
    if(has(/\b(tschuss|auf wiederhoren|bis spaeter|schonen feierabend)\b/))
      answers.push("Auf Wiederhören, Leitstelle. "+name+" meldet sich bei Bedarf wieder.");

    if(has(/\b(standort|position|wo seid ihr|wo bist du|wo befinden|aktueller ort)\b/)){
      answers.push("Die genaue aktuelle Position kann ich über den Funk derzeit nicht sicher als Textangabe bestimmen. Bitte nutzen Sie dafür die Fahrzeugposition auf der Leitstellenkarte.");
    } else if(has(/\b(verspat|verzoger|punktlich|fahrplanlage|zeitplan|ankunft|abfahrt)\b/)){
      answers.push("Eine verlässliche konkrete Verspätungs- oder Ankunftszeit liegt mir in dieser Funkabfrage nicht vor. Bitte prüfen Sie die aktuelle Fahrt- und Fahrplananzeige.");
    } else if(has(/\b(stau|verkehr|stockung|voll|gesperrt|baustelle|unfall|behinderung)\b/)){
      answers.push("Die Verkehrslage kann ich aus dieser Nachricht allein nicht unabhängig bestätigen. Wenn Sie mir den betroffenen Straßenabschnitt nennen, kann ich die Meldung gezielt aufnehmen.");
    } else if(has(/\b(umleitung|umgeleitet|alternative route|streckenfuehrung|strecke)\b/)){
      answers.push("Der Streckenhinweis ist angekommen. Eine konkrete Umleitungsstrecke ist mir in der Nachricht aber nicht mitgeteilt worden. Bitte nennen Sie den Verlauf oder die betroffenen Haltestellen.");
    } else if(has(/\b(alles in ordnung|alles okay|alles ok|fahrzeugstatus|fahrzeug in ordnung|storung|problem|defekt|schaden)\b/)){
      if(isOut) answers.push("Unser Fahrzeug ist aktuell als außer Betrieb gemeldet. Eine Weiterfahrt ist derzeit nicht vorgesehen.");
      else if(isWorkshop) answers.push("Unser Fahrzeug ist aktuell als Werkstatt bzw. in Wartung gemeldet.");
      else answers.push("In den mir vorliegenden Fahrzeugdaten ist derzeit kein entsprechender technischer Ausfallstatus hinterlegt. Das ist keine technische Prüfung vor Ort.");
    }

    if(has(/\b(weiterfahren|fahrt fortsetzen|freigabe|weiter fahren|weiter gehts|weiter geht es|fahren sie .* weiter)\b/))
      answers.push("Verstanden, Leitstelle. Die Anweisung zur Weiterfahrt ist angekommen. Wir beachten weiterhin die Verkehrssituation.");
    if(has(/\b(anhalten|halt|stehen bleiben|stehenbleiben|stoppen|warten|warteposition)\b/))
      answers.push("Verstanden, Leitstelle. Wir halten an einer geeigneten und sicheren Stelle und warten auf weitere Anweisungen.");
    if(has(/\b(informieren sie die fahrgaste|fahrgastinformation|fahrgaste informiert|fahrgast informiert|passagiere informieren)\b/))
      answers.push("Verstanden, Leitstelle. Wir informieren die Fahrgäste über die Situation und bestätigen die Durchführung.");
    if(has(/\b(umsteigen|ersatzverkehr|fahrgaste|fahrgast|passagiere|evakuieren)\b/))
      answers.push("Die Information zum Fahrgastbetrieb ist angekommen. Für die konkrete Durchführung benötige ich eine eindeutige Anweisung der Leitstelle.");
    if(has(/\b(bestatigen|verstanden|wiederholen|nochmal|noch einmal|quittieren)\b/))
      answers.push("Leitstelle, hier "+name+". Ihre Nachricht ist angekommen. Bitte wiederholen Sie unklare oder fehlende Einzelheiten.");
    if(has(/\b(notfall|rettungsdienst|polizei|feuerwehr|verletzte|verletzter|medizinisch|brand)\b/)||message.message_type==="emergency")
      answers.push("Notfallhinweis verstanden. Wir achten auf die eigene Sicherheit und erwarten weitere Anweisungen der Leitstelle.");

    if(message.message_type==="technical"&&!answers.length)
      answers.push("Technische Meldung angekommen. Wir prüfen das Fahrzeug und melden einen konkreten Befund, sobald er vorliegt.");
    if(message.message_type==="delay"&&!answers.length)
      answers.push("Verspätungshinweis angekommen. Wir beobachten die Fahrt und melden relevante Änderungen.");
    if(message.message_type==="traffic"&&!answers.length)
      answers.push("Verkehrshinweis angekommen. Wir berücksichtigen ihn bei der Weiterfahrt; die konkrete Verkehrslage kann ich nicht unabhängig bestätigen.");

    if(question&&!answers.length){
      return "Leitstelle, hier "+name+". Darauf kann ich aktuell keine Antwort geben, weil mir dafür keine verlässlichen Informationen vorliegen.";
    }
    if(!answers.length){
      return "Leitstelle, hier "+name+". Ich kann den Inhalt dieser Meldung aktuell nicht eindeutig einordnen und darauf keine verlässliche Antwort geben. Bitte formulieren Sie die Anweisung genauer.";
    }
    return "Leitstelle, hier "+name+". "+answers.join(" ");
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
  async function dispatchIncidentToDrivers(detail){
    const incident=detail.incident,vehicleIds=detail.vehicleIds||[];
    for(const vehicleId of vehicleIds){
      const vehicle=state.vehicles.find(v=>v.id===vehicleId);if(!vehicle)continue;
      const payload={operator_id:operatorId,direction:"control_to_driver",sender_type:"control",sender_label:"Leitstelle",target_vehicle_id:vehicleId,line_id:incident.line_id||null,message_type:"traffic",content:detail.content};
      const {data,error}=await db().from("avg_radio_messages").insert(payload).select().single();
      if(error){console.warn("Störungsdisposition Busfunk:",error.message);continue;}
      if(data){state.messages.push(data);state.messages=state.messages.slice(-100);render();simulateDriverReply(data,vehicle);}
    }
  }
  async function insertAutomatic(sourceKey,vehicleId,lineId,content,title,severity="warning"){
    const payload={operator_id:operatorId,direction:"system_to_control",sender_type:"system",sender_label:"AVG-Betriebssystem",target_vehicle_id:vehicleId||null,line_id:lineId||null,message_type:"automatic",content,source_key:sourceKey};
    const incidentPayload={operator_id:operatorId,title,description:content,severity,status:"open",vehicle_id:vehicleId||null,line_id:lineId||null,source_key:sourceKey,source_type:"system",source_name:"AVG-Betriebssystem",confirmation_status:"confirmed"};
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
      $("radio-template").addEventListener("change",event=>{
        const template=radioTemplates[event.target.value];
        if(!template)return;
        $("radio-message-type").value=template.type;
        $("radio-send-form").elements.content.value=template.text;
        $("radio-template-hint").textContent=template.hint;
      });
      $("radio-send-form").addEventListener("submit",sendMessage);
      $("radio-feed").addEventListener("click",async event=>{const button=event.target.closest("[data-radio-ack]");if(!button)return;const id=button.dataset.radioAck;button.disabled=true;const {error}=await db().from("avg_radio_messages").update({acknowledged_at:new Date().toISOString()}).eq("id",id).is("acknowledged_at",null);if(error){button.disabled=false;feedback("Sprechwunsch konnte nicht quittiert werden: "+error.message,true);return;}const item=state.messages.find(m=>m.id===id);if(item)item.acknowledged_at=new Date().toISOString();render();feedback("Sprechwunsch bearbeitet. Fahrzeugstatus wird zurückgesetzt.");});
      window.addEventListener("avg:dispatch-incident",event=>dispatchIncidentToDrivers(event.detail));
      window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="control"){loadMessages();scanAutomaticEvents();}});
      state.channel=db().channel("avg-radio-live").on("postgres_changes",{event:"*",schema:"public",table:"avg_radio_messages",filter:"operator_id=eq."+operatorId},payload=>{
        if(payload.eventType==="INSERT"&&!state.messages.some(m=>m.id===payload.new.id)){state.messages.push(payload.new);state.messages=state.messages.slice(-100);render();}
        if(payload.eventType==="UPDATE"){const i=state.messages.findIndex(m=>m.id===payload.new.id);if(i>=0)state.messages[i]=payload.new;render();}
      }).subscribe(status=>$("radio-connection-state").textContent=status==="SUBSCRIBED"?"Live-Verbindung aktiv":"Verbindung: "+status);
      window.setInterval(()=>{if($("view-control")?.classList.contains("active"))scanAutomaticEvents();},30000);
      window.setInterval(()=>{if($("view-control")?.classList.contains("active"))loadMessages();},60000);
    }catch(error){$("radio-connection-state").textContent="Fehler: "+error.message;const feed=$("radio-feed");if(feed)feed.innerHTML='<div class="table-empty">Funkdaten konnten nicht geladen werden: '+safe(error.message)+'</div>';console.error("AVG-Busfunk:",error);}
  }
  let radioInitialized=false;
  window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="control"&&!radioInitialized){radioInitialized=true;init();}});
})();
(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = { rows:[], loading:false, channel:null };
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const typeLabels = {incident:"Störung",construction:"Baustelle",operational:"Betriebsereignis",vehicle:"Fahrzeugmeldung"};
  const statusLabels = {received:"Neu eingegangen",processing:"In Bearbeitung",confirmed:"Bestätigt",completed:"Abgeschlossen",ignored:"Ignoriert"};
  const severityLabels = {info:"Information",warning:"Störung",critical:"Betriebsbehindernd"};
  function feedback(message,bad=false){const el=$("inbox-feedback");if(el){el.textContent=message;el.className=bad?"feedback-error":"ops-feedback";}}
  function counts(){
    const n=status=>state.rows.filter(x=>x.status===status).length;
    $("inbox-new-count").textContent=n("received");
    $("inbox-processing-count").textContent=n("processing");
    $("inbox-confirmed-count").textContent=n("confirmed");
    $("inbox-completed-count").textContent=n("completed");
    $("inbox-nav-count").textContent=state.rows.filter(x=>["received","processing","confirmed"].includes(x.status)).length;
  }
  function filtered(){
    const type=$("inbox-type-filter").value,status=$("inbox-status-filter").value,q=$("inbox-search").value.trim().toLowerCase();
    return state.rows.filter(x=>{
      const statusOk=status==="all"||(status==="open"?["received","processing","confirmed"].includes(x.status):x.status===status);
      const hay=[x.title,x.description,x.affected_area,x.generated_by].filter(Boolean).join(" ").toLowerCase();
      return (type==="all"||x.event_type===type)&&statusOk&&(!q||hay.includes(q));
    });
  }
  function render(){
    counts();
    const rows=filtered(),host=$("inbox-list");
    $("inbox-result-count").textContent=rows.length+" MELDUNGEN";
    if(!rows.length){host.innerHTML='<div class="table-empty">Keine Meldungen für diesen Filter vorhanden.</div>';return;}
    host.innerHTML=rows.map(item=>{
      const when=new Date(item.received_at||item.created_at).toLocaleString("de-DE");
      const statusOptions=Object.entries(statusLabels).map(([v,l])=>'<option value="'+v+'" '+(item.status===v?"selected":"")+'>'+l+'</option>').join("");
      const origin=item.generated_by==="AVG-Betriebsagent"?"Automatisch · AVG-Betriebsagent":item.generated_by==="system"?"Automatisches System":safe(item.generated_by||"Fachmodul");
      return '<article class="inbox-item '+safe(item.severity)+'" data-inbox-item="'+item.id+'"><div class="inbox-item-main"><div class="inbox-item-top"><span class="inbox-type">'+safe(typeLabels[item.event_type]||item.event_type)+'</span><span class="inbox-severity '+safe(item.severity)+'">'+safe(severityLabels[item.severity]||item.severity)+'</span><span class="inbox-origin">'+origin+'</span><time>'+safe(when)+'</time></div><h3>'+safe(item.title)+'</h3>'+(item.description?'<p>'+safe(item.description)+'</p>':'')+'<div class="inbox-item-meta">'+(item.affected_area?'<span>Ort: '+safe(item.affected_area)+'</span>':'')+'<span>Status: '+safe(statusLabels[item.status]||item.status)+'</span></div></div><div class="inbox-item-actions"><label>Bearbeitungsstatus<select data-inbox-status="'+item.id+'">'+statusOptions+'</select></label><label>Bearbeitungsvermerk<textarea data-inbox-note="'+item.id+'" rows="2" maxlength="1200" placeholder="Prüfung, Rückfrage oder eingeleitete Maßnahme …">'+safe(item.handling_notes||"")+'</textarea></label><div class="inbox-action-row"><button type="button" class="secondary-button" data-inbox-open="'+item.id+'">Meldung im Fachmodul öffnen</button><button type="button" class="primary-button" data-inbox-save="'+item.id+'">Bearbeitung speichern</button></div></div></article>';
    }).join("");
    host.querySelectorAll("[data-inbox-save]").forEach(button=>button.addEventListener("click",()=>save(button.dataset.inboxSave,button)));
    host.querySelectorAll("[data-inbox-open]").forEach(button=>button.addEventListener("click",()=>openSource(button.dataset.inboxOpen)));
  }
  async function load(){
    if(state.loading||!db())return;state.loading=true;
    try{
      const {data,error}=await db().from("avg_event_inbox").select("*").eq("operator_id",operatorId).order("received_at",{ascending:false}).limit(300);
      if(error)throw error;
      state.rows=data||[];render();
      $("inbox-connection").textContent="Datenverbindung aktiv · "+new Date().toLocaleTimeString("de-DE");
    }catch(error){console.error("AVG Posteingang:",error);$("inbox-connection").textContent="Datenfehler";feedback("Posteingang konnte nicht geladen werden: "+error.message,true);}
    finally{state.loading=false;}
  }
  async function save(id,button){
    const row=state.rows.find(x=>x.id===id);if(!row)return;
    const card=button.closest("[data-inbox-item]");
    const status=card.querySelector("[data-inbox-status]").value;
    const notes=card.querySelector("[data-inbox-note]").value.trim()||null;
    button.disabled=true;button.textContent="Speichert …";
    const payload={status,handling_notes:notes,handled_at:["completed","ignored"].includes(status)?new Date().toISOString():null,updated_at:new Date().toISOString()};
    const {data,error}=await db().from("avg_event_inbox").update(payload).eq("id",id).select().single();
    button.disabled=false;button.textContent="Bearbeitung speichern";
    if(error){feedback("Bearbeitung konnte nicht gespeichert werden: "+error.message,true);return;}
    state.rows=state.rows.map(x=>x.id===id?data:x);render();feedback("Meldung und Bearbeitungsvermerk wurden gespeichert.");
  }
  function openSource(id){
    const row=state.rows.find(x=>x.id===id);if(!row)return;
    const view=row.event_type==="construction"?"construction":"operations";
    document.querySelector('.tab[data-view="'+view+'"]')?.click();
    window.setTimeout(()=>{
      const target=row.event_type==="construction"&&row.construction_site_id
        ?$("construction-"+row.construction_site_id):$("ops-incident-list");
      target?.scrollIntoView({behavior:"smooth",block:"start"});
    },250);
  }
  function init(){
    if(!db())return;
    $("inbox-refresh").addEventListener("click",load);
    ["inbox-type-filter","inbox-status-filter","inbox-search"].forEach(id=>$(id).addEventListener(id==="inbox-search"?"input":"change",render));
    window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="inbox")load();});
    state.channel=db().channel("avg-event-inbox-live")
      .on("postgres_changes",{event:"*",schema:"public",table:"avg_event_inbox",filter:"operator_id=eq."+operatorId},()=>{if($("view-inbox")?.classList.contains("active"))load();})
      .subscribe();
    window.setInterval(()=>{if($("view-inbox")?.classList.contains("active"))load();},30000);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
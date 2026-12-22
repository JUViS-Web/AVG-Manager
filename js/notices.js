(() => {
  const $ = id => document.getElementById(id);
  const db = () => window.avgSupabase;
  const operatorId = "c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const state = {stops:[],notices:[],channel:null};
  const safe = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const stopName = id => state.stops.find(s=>s.id===id)?.name || "Alle Haltestellen";
  const statusLabel = {draft:"Entwurf",published:"Veröffentlicht",expired:"Abgelaufen"};
  const severityLabel = {info:"Information",warning:"Warnhinweis",critical:"Dringender Hinweis"};
  function feedback(message,error=false){const el=$("passenger-notice-feedback");if(el){el.textContent=message;el.className=error?"feedback-error":"";}}
  function fillStops(){
    const html='<option value="">Alle Haltestellen</option>'+state.stops.map(s=>'<option value="'+s.id+'">'+safe(s.name)+(s.public_code?' · '+safe(s.public_code):"")+'</option>').join("");
    $("passenger-notice-stop").innerHTML=html;
  }
  function preview(){
    const active=state.notices.filter(n=>n.status==="published"&&(!n.valid_until||new Date(n.valid_until)>new Date())&&new Date(n.valid_from)<=new Date());
    const screen=$("passenger-board-screen");
    if(!active.length){screen.innerHTML='<span>AKTUELLE HINWEISE</span><strong>Derzeit liegen keine zusätzlichen Hinweise vor.</strong><small>Bitte beachten Sie die Anzeigen und Durchsagen.</small>';return;}
    const n=active[0];
    screen.innerHTML='<span>'+safe(severityLabel[n.severity]||"FAHRGASTINFORMATION")+' · '+safe(stopName(n.stop_id))+'</span><strong>'+safe(n.title)+'</strong><p>'+safe(n.content)+'</p><small>'+(n.valid_until?'Gültig bis '+new Date(n.valid_until).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"Aktueller Hinweis")+'</small>';
  }
  function render(){
    const list=$("passenger-notice-list");
    if(!state.notices.length){list.innerHTML='<div class="table-empty">Noch keine Fahrgastinformationen angelegt.</div>';preview();return;}
    list.innerHTML=state.notices.map(n=>{
      const until=n.valid_until?' · bis '+new Date(n.valid_until).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
      return '<article class="passenger-notice-item"><div><strong>'+safe(n.title)+'</strong><span class="passenger-notice-status '+safe(n.status)+'">'+safe(statusLabel[n.status]||n.status)+'</span></div><small>'+safe(stopName(n.stop_id))+' · '+safe(severityLabel[n.severity]||n.severity)+until+'</small><p>'+safe(n.content)+'</p><div class="passenger-notice-actions"><button type="button" data-notice-edit="'+n.id+'">Bearbeiten</button>'+(n.status==="published"?'<button type="button" data-notice-expire="'+n.id+'">Zurückziehen</button>':'<button type="button" data-notice-publish="'+n.id+'">Veröffentlichen</button>')+'<button type="button" data-notice-delete="'+n.id+'">Löschen</button></div></article>';
    }).join("");
    list.querySelectorAll("[data-notice-edit]").forEach(b=>b.addEventListener("click",()=>editNotice(b.dataset.noticeEdit)));
    list.querySelectorAll("[data-notice-publish]").forEach(b=>b.addEventListener("click",()=>setStatus(b.dataset.noticePublish,"published")));
    list.querySelectorAll("[data-notice-expire]").forEach(b=>b.addEventListener("click",()=>setStatus(b.dataset.noticeExpire,"expired")));
    list.querySelectorAll("[data-notice-delete]").forEach(b=>b.addEventListener("click",()=>deleteNotice(b.dataset.noticeDelete)));
    preview();
  }
  function editNotice(id){
    const n=state.notices.find(x=>x.id===id);if(!n)return;
    const f=$("passenger-notice-form");f.elements.id.value=n.id;f.elements.stop_id.value=n.stop_id||"";f.elements.title.value=n.title;f.elements.content.value=n.content;f.elements.severity.value=n.severity;
    f.elements.valid_until.value=n.valid_until?new Date(n.valid_until).toISOString().slice(0,16):"";
    f.querySelector('button[type="submit"]').textContent="Änderungen speichern";
    feedback("Hinweis wird bearbeitet.");
  }
  function resetForm(){
    const f=$("passenger-notice-form");f.reset();f.elements.id.value="";f.querySelector('button[type="submit"]').textContent="Veröffentlichen";feedback("");
  }
  async function saveNotice(event){
    event.preventDefault();const f=event.currentTarget,fd=new FormData(f);
    const id=String(fd.get("id")||"");
    const payload={operator_id:operatorId,stop_id:String(fd.get("stop_id")||"")||null,title:String(fd.get("title")||"").trim(),content:String(fd.get("content")||"").trim(),severity:String(fd.get("severity")||"info"),status:"published",valid_from:new Date().toISOString(),valid_until:fd.get("valid_until")?new Date(String(fd.get("valid_until"))).toISOString():null,updated_at:new Date().toISOString()};
    if(!payload.title||!payload.content){feedback("Bitte Überschrift und Hinweistext ausfüllen.",true);return;}
    const button=f.querySelector('button[type="submit"]');button.disabled=true;
    const result=id?await db().from("avg_passenger_notices").update(payload).eq("id",id).select().single():await db().from("avg_passenger_notices").insert(payload).select().single();
    button.disabled=false;
    if(result.error){feedback("Hinweis konnte nicht gespeichert werden: "+result.error.message,true);return;}
    const index=state.notices.findIndex(n=>n.id===result.data.id);if(index>=0)state.notices[index]=result.data;else state.notices.unshift(result.data);
    resetForm();render();feedback("Fahrgastinformation wurde veröffentlicht.");
  }
  async function setStatus(id,status){
    const {data,error}=await db().from("avg_passenger_notices").update({status,updated_at:new Date().toISOString()}).eq("id",id).select().single();
    if(error){feedback("Status konnte nicht geändert werden: "+error.message,true);return;}
    const i=state.notices.findIndex(n=>n.id===id);if(i>=0)state.notices[i]=data;render();
  }
  async function deleteNotice(id){
    const {error}=await db().from("avg_passenger_notices").delete().eq("id",id);
    if(error){feedback("Hinweis konnte nicht gelöscht werden: "+error.message,true);return;}
    state.notices=state.notices.filter(n=>n.id!==id);render();feedback("Hinweis gelöscht.");
  }
  async function load(){
    if(!db())return;
    try{
      const [stops,notices]=await Promise.all([
        db().from("avg_stops").select("id,name,public_code").eq("operator_id",operatorId).order("name"),
        db().from("avg_passenger_notices").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false})
      ]);
      if(stops.error||notices.error)throw stops.error||notices.error;
      state.stops=stops.data||[];state.notices=notices.data||[];fillStops();render();
      state.channel=db().channel("avg-passenger-notices").on("postgres_changes",{event:"*",schema:"public",table:"avg_passenger_notices",filter:"operator_id=eq."+operatorId},()=>loadDataOnly()).subscribe();
    }catch(error){feedback("Fahrgastinformationen konnten nicht geladen werden: "+error.message,true);}
  }
  async function loadDataOnly(){
    const {data,error}=await db().from("avg_passenger_notices").select("*").eq("operator_id",operatorId).order("created_at",{ascending:false});
    if(error){feedback(error.message,true);return;}state.notices=data||[];render();
  }
  function init(){
    if(!db())return;
    $("passenger-notice-form").addEventListener("submit",saveNotice);
    $("passenger-notice-reset").addEventListener("click",resetForm);
    load();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
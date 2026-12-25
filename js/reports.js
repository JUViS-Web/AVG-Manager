(() => {
  "use strict";
  const db=()=>window.avgSupabase;
  const operatorId="c58c8c23-3f39-460d-9c64-6d5eb06f4e74";
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const state={};
  function bar(label,value,max){
    const pct=max?Math.max(0,Math.min(100,value/max*100)):0;
    return '<div class="report-line"><span>'+esc(label)+'</span><div class="report-track"><div class="report-fill" style="width:'+pct+'%"></div></div><strong class="report-value">'+value+'</strong></div>';
  }
  function set(id,html){const el=$(id);if(el)el.innerHTML=html;}
  async function load(){
    $("reports-status").textContent="Daten werden geladen …";
    try{
      const [trips,vehicles,employees,duties,incidents]=await Promise.all([
        db().from("avg_trips").select("id,line_id,status").eq("operator_id",operatorId),
        db().from("avg_vehicles").select("id,mode,status").eq("operator_id",operatorId),
        db().from("avg_employees").select("id,qualifications,employment_status").eq("operator_id",operatorId),
        db().from("avg_duties").select("id,employee_id,duty_type,status").eq("operator_id",operatorId).eq("duty_date","2026-12-22"),
        db().from("avg_incidents").select("id,status,severity,source_type").eq("operator_id",operatorId)
      ]);
      for(const r of [trips,vehicles,employees,duties,incidents])if(r.error)throw r.error;
      const t=trips.data||[],v=vehicles.data||[],e=employees.data||[],d=duties.data||[],i=incidents.data||[];
      const assigned=d.filter(x=>x.employee_id).length,openInc=i.filter(x=>["open","in_progress"].includes(x.status)).length;
      $("report-trips").textContent=t.length.toLocaleString("de-DE");
      $("report-fleet").textContent=v.length;
      $("report-incidents").textContent=openInc;
      $("report-duty-rate").textContent=d.length?Math.round(assigned/d.length*100)+"%":"—";
      const buses=v.filter(x=>x.mode==="bus"),trams=v.filter(x=>x.mode==="tram");
      const maxFleet=Math.max(buses.length,trams.length,1);
      set("report-fleet-breakdown",bar("Busse",buses.length,maxFleet)+bar("Straßenbahnen",trams.length,maxFleet)+bar("Einsatzbereit",v.filter(x=>x.status==="available").length,Math.max(v.length,1))+bar("In Wartung / außer Betrieb",v.filter(x=>["maintenance","out_of_service"].includes(x.status)).length,Math.max(v.length,1)));
      const active=e.filter(x=>x.employment_status==="active");
      const busDrivers=active.filter(x=>x.qualifications?.includes("bus_driver")).length,tramDrivers=active.filter(x=>x.qualifications?.includes("tram_driver")).length;
      set("report-personnel-breakdown",bar("Aktive Mitarbeitende",active.length,Math.max(e.length,1))+bar("Busfahrer",busDrivers,Math.max(active.length,1))+bar("Straßenbahnfahrer",tramDrivers,Math.max(active.length,1))+bar("Leitstelle",active.filter(x=>x.qualifications?.includes("dispatcher")).length,Math.max(active.length,1))+bar("Werkstatt",active.filter(x=>x.qualifications?.includes("workshop")).length,Math.max(active.length,1))+bar("Dienste besetzt",assigned,Math.max(d.length,1))+bar("Dienste offen",d.length-assigned,Math.max(d.length,1)));
      const resolved=i.filter(x=>x.status==="resolved").length,inProgress=i.filter(x=>x.status==="in_progress").length,critical=i.filter(x=>x.severity==="critical"&&x.status!=="resolved").length;
      set("report-incident-breakdown",bar("Offen",i.filter(x=>x.status==="open").length,Math.max(i.length,1))+bar("In Bearbeitung",inProgress,Math.max(i.length,1))+bar("Abgeschlossen",resolved,Math.max(i.length,1))+bar("Kritisch / ungeklärt",critical,Math.max(i.length,1)));
      const busTrips=t.filter(x=>x.line_id&&x.status!=="cancelled").length;
      const cancelled=t.filter(x=>x.status==="cancelled").length;
      set("report-trip-breakdown",bar("Reguläre Fahrten",t.length-cancelled,Math.max(t.length,1))+bar("Ausgefallene Fahrten",cancelled,Math.max(t.length,1))+bar("Busse im Fuhrpark",buses.length,Math.max(v.length,1))+bar("Straßenbahnen im Fuhrpark",trams.length,Math.max(v.length,1)));
      $("reports-status").textContent="Stand: "+new Date().toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"});
    }catch(err){$("reports-status").textContent="Auswertung fehlgeschlagen: "+err.message;}
  }
  function init(){if(!$("view-reports")||!db())return;$("reports-refresh").addEventListener("click",load);}
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
  window.addEventListener("avg:view-opened",event=>{if(event.detail?.name==="reports")load();});
})();
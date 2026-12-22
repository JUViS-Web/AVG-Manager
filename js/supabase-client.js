(() => {
  const status = document.querySelector("[data-db-status]");
  const setStatus = (message, className) => {
    if (!status) return;
    status.textContent = message;
    status.className = className || "";
  };

  if (!window.AVG_SUPABASE_CONFIG || !window.supabase?.createClient) {
    setStatus("Nicht verbunden", "pending");
    return;
  }

  const { url, publishableKey } = window.AVG_SUPABASE_CONFIG;
  window.avgSupabase = window.supabase.createClient(url, publishableKey);

  window.avgDatabaseReady = (async () => {
    try {
      const { data, error } = await window.avgSupabase
        .from("avg_operators")
        .select("id, short_name")
        .eq("slug", "avg")
        .single();
      if (error) throw error;
      if (!data) throw new Error("AVG-Unternehmensdatensatz fehlt.");
      setStatus("Verbunden", "good");
      return true;
    } catch (error) {
      console.error("AVG-Datenbankverbindung fehlgeschlagen:", error);
      setStatus("Verbindungsfehler", "bad");
      return false;
    }
  })();
})();

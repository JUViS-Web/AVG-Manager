const tabs = document.querySelectorAll(".tab");
const views = document.querySelectorAll(".view");

function openView(name) {
  tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.view === name));
  views.forEach((view) => view.classList.toggle("active", view.id === "view-" + name));
}

tabs.forEach((tab) => tab.addEventListener("click", () => openView(tab.dataset.view)));
document.querySelectorAll("[data-open]").forEach((button) => {
  button.addEventListener("click", () => openView(button.dataset.open));
});

let running = false;
let simulationSeconds = 5 * 60 * 60;
let timer = null;
const clock = document.getElementById("simulation-clock");
const state = document.getElementById("simulation-state");
const startButton = document.getElementById("start-simulation");

function renderClock() {
  const hours = String(Math.floor(simulationSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((simulationSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(simulationSeconds % 60).padStart(2, "0");
  clock.textContent = hours + ":" + minutes + ":" + seconds;
}

startButton.addEventListener("click", () => {
  running = !running;
  startButton.textContent = running ? "Simulation anhalten" : "Simulation fortsetzen";
  state.textContent = running ? "Läuft" : "Angehalten";
  if (running) {
    timer = window.setInterval(() => {
      simulationSeconds += 1;
      renderClock();
if (window.avgDatabaseReady) window.avgDatabaseReady.then((ready) => console.info("AVG database:", ready ? "connected" : "unavailable"));
    }, 1000);
  } else {
    window.clearInterval(timer);
  }
});

renderClock();
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
}
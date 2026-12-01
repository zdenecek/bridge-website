var canvas = document.getElementById("jsdos");
emulators.pathPrefix = "";
var dos = Dos(canvas, {});
var running = false;
var ci = null;
var displaystyle = canvas.style.display;
var keypad = document.getElementById("jsdos-keypad");
var help = document.getElementById("jsdos-help");

var KEYS = {
  up: 265, down: 264, left: 263, right: 262,
  enter: 257, esc: 256, space: 32, tab: 258, backspace: 259,
  f1: 290, f2: 291, f3: 292, f4: 293, f5: 294,
  f6: 295, f7: 296, f8: 297, f9: 298, f10: 299
};
var REPEATING = { up: 1, down: 1, left: 1, right: 1, backspace: 1 };

function press(name) {
  if (ci) ci.simulateKeyPress(KEYS[name]);
}

document.addEventListener("DOMContentLoaded", () => {
  if (running) return;
  running = true;
  canvas.style.visibility = "visible";
  canvas.style.display = displaystyle;
  dos.run("/bridgemaster/BM.jsdos").then((c) => {
    ci = c;
  });
});

document.getElementById("jsdos-help-toggle").addEventListener("click", () => {
  help.hidden = !help.hidden;
});

document.getElementById("jsdos-fkeys-toggle").addEventListener("click", () => {
  document.getElementById("jsdos-fkeys").hidden = !document.getElementById("jsdos-fkeys").hidden;
});

keypad.querySelectorAll("[data-key]").forEach((btn) => {
  var name = btn.dataset.key;
  var delay = null;
  var timer = null;
  function stop() {
    clearTimeout(delay);
    clearInterval(timer);
  }
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    press(name);
    if (REPEATING[name]) {
      stop();
      delay = setTimeout(() => { timer = setInterval(() => press(name), 120); }, 400);
    }
  });
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => btn.addEventListener(ev, stop));
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
});

canvas.style.visibility = "collapse";
canvas.style.display = "none";

document.addEventListener("keydown", (e) => {
  switch (e.key) {
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown":
      if (running) e.preventDefault();
      break;
  }
});

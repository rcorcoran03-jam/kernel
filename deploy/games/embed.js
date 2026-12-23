/* Runs inside a client game shown in the Kernel Lab panel (lab.js). The panel calls labPause when the game
   goes out of sight and labResume when it is back; Escape on the start screen asks the panel to close. */
function LabGame(game) {
  window.labPause = function () { game.pause(); window.HOLD = true; };
  window.labResume = function () { window.HOLD = false; };
  // while a round is on, the panel puts its tabs away
  var was = false;
  setInterval(function () { var on = game.playing(); if (on !== was && window.frameElement) window.frameElement.dispatchEvent(new CustomEvent("round", { detail: was = on })); }, 150);
  // the panel says how much of each side a phone's camera cutout covers
  window.labEdges = function (left, right) { document.documentElement.style.setProperty("--cut-l", left + "px"); document.documentElement.style.setProperty("--cut-r", right + "px"); };
  addEventListener("keydown", function (e) {
    if (e.key === "Escape" && game.home() && window.frameElement) window.frameElement.dispatchEvent(new Event("leave"));
  }, true);
}

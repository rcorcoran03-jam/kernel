/* Runs inside a client game shown in the Kernel Lab panel (lab.js). The panel calls labPause when the game
   goes out of sight and labResume when it is back; Escape on the start screen asks the panel to close. */
function LabGame(game) {
  window.labPause = function () { game.pause(); window.HOLD = true; };
  window.labResume = function () { window.HOLD = false; };
  addEventListener("keydown", function (e) {
    if (e.key === "Escape" && game.home() && window.frameElement) window.frameElement.dispatchEvent(new Event("leave"));
  }, true);
}

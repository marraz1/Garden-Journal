// AW-37: a classic script with no imports, so it runs even when ui.js (or anything it imports)
// fails to load. If the garden has not rendered after 8 s, or the ui.js script fails to load, the
// loading line becomes a plain failure notice with a reload hint, so the visitor is never left on
// "Loading..." forever. The words sit in the page (data-failed-text[-lt]); the language is the
// one ui.js keeps in localStorage ("garden-care-agent.lang", see i18n.js).
(function () {
  var deadlineMs = 8000;
  function fail() {
    var root = document.documentElement;
    var line = document.getElementById("load-status");
    if (root.dataset.gardenRendered || !line || line.hidden) return;
    var lang = "en";
    try {
      lang = localStorage.getItem("garden-care-agent.lang") || "en";
    } catch {
      // Storage may be blocked; English is the default language anyway.
    }
    line.dataset.failed = "1";
    line.textContent =
      (lang === "lt" && line.dataset.failedTextLt) || line.dataset.failedText || line.textContent;
  }
  // A script element that cannot load fires `error` on itself; the event does not bubble, so
  // listen in the capture phase on the window.
  window.addEventListener(
    "error",
    function (event) {
      var target = event.target;
      if (target && target.tagName === "SCRIPT" && /\/ui\.js(\?|$)/.test(target.src)) fail();
    },
    true,
  );
  setTimeout(fail, deadlineMs);
})();

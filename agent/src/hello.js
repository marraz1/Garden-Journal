// Placeholder browser module proving the esbuild pipeline works.
// Later stories replace this with the real site glue (page.js, site-actions.js, ...).
export function hello() {
  return "garden care agent: build pipeline ok";
}

const el = typeof document === "undefined" ? null : document.getElementById("agent-hello");
if (el) el.textContent = hello();

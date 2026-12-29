// agent/src/hello.js
function hello() {
  return "garden care agent: build pipeline ok";
}
var el = typeof document === "undefined" ? null : document.getElementById("agent-hello");
if (el) el.textContent = hello();
export {
  hello
};

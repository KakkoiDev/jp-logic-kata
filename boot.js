// Runs before the app: if the app cannot load or stops, say so instead of leaving a blank or dead screen.
addEventListener("error", (event) => {
  const own = event.error && event.filename.startsWith(location.origin); // not a browser extension
  if (!own && event.target?.tagName !== "SCRIPT") return;
  const add = (parent, tag, props) => parent.appendChild(Object.assign(document.createElement(tag), props));
  const [prompt, main, actions] = ["prompt", "main", "actions"].map((id) => document.getElementById(id));
  if (!actions || prompt.querySelector("[role=alert]")) return;
  for (const part of [prompt, main, actions]) part.replaceChildren();
  for (const sheet of document.querySelectorAll("dialog[open]")) sheet.close();
  for (const button of document.querySelectorAll("header button")) button.style.visibility = "hidden"; // they need the app
  const text = add(prompt, "div", { role: "alert" });
  add(text, "h1", { textContent: "Something went wrong" });
  add(text, "p", { className: "lead", textContent: "Your saved progress is safe. Check your connection, then reload." });
  add(actions, "button", { type: "button", className: "main", textContent: "Reload", onclick: () => location.reload() });
}, true);

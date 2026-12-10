// Ajoute le connecteur (codebase « mcp ») à firebase.json sans toucher au reste.
const fs = require("fs");
const file = process.argv[2] || "firebase.json";
const j = JSON.parse(fs.readFileSync(file, "utf8"));
let f = j.functions == null ? [] : Array.isArray(j.functions) ? j.functions : [j.functions];
f = f.map((x) => (x.codebase ? x : { ...x, codebase: "default" })).filter((x) => x.codebase !== "mcp");
f.push({ source: "functions-mcp", codebase: "mcp", runtime: "nodejs22", ignore: ["node_modules", ".git", "*.log"] });
j.functions = f;
fs.writeFileSync(file, JSON.stringify(j, null, 2) + "\n");
console.log("firebase.json mis à jour :", f.map((x) => x.codebase + " → " + x.source).join(", "));

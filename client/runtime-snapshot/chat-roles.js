const roles = new Map([
  ["bustus", { label: "Owner", color: "#ffd24a" }],
  ["kaynem12", { label: "Co-owner", color: "#ffd24a" }],
  ["cleetus", { label: "Admin", color: "#ff3c00a4" }],
  ["gnarpy", { label: "Dev", color: "#ff6b6b" }],
  ["kodi", { label: "Dev", color: "#ff6b6b" }],
  ["bob", { label: "Modeler", color: "#6fd36f" }],
  ["blulagamer", { label: "Staff", color: "#0096FF" }],
]);

export function roleFor(username) {
  if (typeof username !== "string") return null;
  return roles.get(username.trim().toLowerCase()) ?? null;
}

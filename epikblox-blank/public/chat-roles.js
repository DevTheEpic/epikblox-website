const roles = new Map([
  ["gnarpy", { label: "Dev", color: "#ff6b6b" }],
  ["bob", { label: "Modeler", color: "#6fd36f" }],
  ["bustus", { label: "Owner", color: "#ffd24a" }],
  ["blulagamer", { label: "Staff", color: "#0096FF" }],
]);

export function roleFor(username) {
  if (typeof username !== "string") return null;
  return roles.get(username.trim().toLowerCase()) ?? null;
}

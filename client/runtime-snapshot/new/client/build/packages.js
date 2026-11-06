// /build/packages.js
import { inspectPackageFile } from "/package-file.js";
var __epikCopyLocation = globalThis.location;
var __epikCopyPathname = __epikCopyLocation.pathname.replace(/^\/new(?=\/|$)/, "") || "/";
async function setupPackageUploads() {
  const host = document.getElementById("package-uploads");
  if (!host) return;
  const me = await fetch("/api/me", { signal: AbortSignal.timeout(15e3) }).then((r) => r.json());
  if (!me.canUploadPackages) return;
  host.hidden = false;
  const form = host.querySelector("form"), status = host.querySelector("[role=status]"), list = host.querySelector("ul"), input = form.querySelector("[type=file]"), name = form.querySelector("[name=name]"), button = form.querySelector("button");
  let file, valid = false, selection = 0;
  const render = (items) => {
    list.replaceChildren(...items.map((item) => {
      const li = document.createElement("li"), a = document.createElement("a");
      a.href = "/catalog?c=17&q=" + encodeURIComponent(item.name);
      a.textContent = item.name;
      li.append(a);
      return li;
    }));
  };
  async function load() {
    const r = await fetch("/api/create/items?kind=package", { signal: AbortSignal.timeout(15e3) }), body = await r.json();
    if (!r.ok) throw Error(body.error || "Could not load packages.");
    render(body.items);
  }
  input.onchange = async () => {
    const revision = ++selection;
    file = input.files[0];
    valid = false;
    status.textContent = "";
    if (!file) return;
    const chosen = file;
    try {
      const stats = inspectPackageFile(new Uint8Array(await chosen.arrayBuffer()));
      if (revision !== selection) return;
      valid = true;
      status.textContent = stats.triangles.toLocaleString() + " triangles \xB7 6 body parts \xB7 Ready to upload";
      if (!name.value) name.value = chosen.name.replace(/\.glb$/i, "").slice(0, 50);
    } catch (error) {
      if (revision === selection) status.textContent = error.message;
    }
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!file || !valid) {
      status.textContent = "Choose a valid character package first.";
      return;
    }
    button.disabled = true;
    status.textContent = "Uploading\u2026";
    try {
      const r = await fetch("/api/create/items?" + new URLSearchParams({ kind: "package", name: name.value.trim() }), { method: "POST", headers: { "Content-Type": "model/gltf-binary" }, body: file, signal: AbortSignal.timeout(3e4) }), body = await r.json();
      if (!r.ok) throw Error(body.error || "Could not upload.");
      status.textContent = body.item.name + " is published in Character Packages.";
      form.reset();
      file = null;
      valid = false;
      await load();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
  try {
    await load();
  } catch (error) {
    status.textContent = error.message;
  }
}
export {
  setupPackageUploads
};

export async function handlePageRequest(request, env) {
  const url = new URL(request.url);
  const isRead = request.method === "GET" || request.method === "HEAD";

  const code=/^\/(403|404)\/?$/.exec(url.pathname)?.[1];
  if (isRead && code) {
    const page = await env.ASSETS.fetch(new Request(new URL('/'+code+'/', url), {
      method: request.method
    }));

    return new Response(request.method === "HEAD" ? null : page.ok ? page.body : code==='403'?'Access denied.':'Page not found.', {
      status: Number(code),
      headers: {
        "Content-Type": "text/html; charset=UTF-8",
        "Cache-Control": "no-store"
      }
    });
  }

  const response = await env.ASSETS.fetch(request);
  const isPage = request.headers.get("Sec-Fetch-Dest") === "document" ||
    (request.headers.get("Accept") || "").includes("text/html");
  const isApi = url.pathname === "/api" || url.pathname.startsWith("/api/");

  if (response.status === 404 && isRead && isPage && !isApi) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/404",
        "Cache-Control": "no-store"
      }
    });
  }

  return response;
}

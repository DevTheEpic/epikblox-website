export async function handlePageRequest(request, env) {
  const url = new URL(request.url);
  const isRead = request.method === "GET" || request.method === "HEAD";

  if (isRead && (url.pathname === "/404" || url.pathname === "/404/")) {
    const page = await env.ASSETS.fetch(new Request(new URL("/404/", url), {
      method: request.method
    }));

    return new Response(request.method === "HEAD" ? null : page.ok ? page.body : "Page not found.", {
      status: 404,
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

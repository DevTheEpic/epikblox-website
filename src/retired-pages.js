export function retiredPage(request){
 let path=new URL(request.url).pathname;
 try{for(let i=0;i<3&&path.includes('%');i++)path=decodeURIComponent(path);}catch{return null;}
 path=path.replace(/\/+/g,'/');
 if(/^\/(?:new\/)?(?:api\/)?forums(?:\.html|\/|$)/i.test(path)){
  const headers={'Cache-Control':'no-store','X-Robots-Tag':'noindex'};
  if(path.includes('/api/'))return Response.json({error:'Forums have been removed.',code:'FORUMS_REMOVED'},{status:410,headers});
  return new Response(request.method==='HEAD'?null:'Forums have been removed.',{status:410,headers});
 }
 if(/^\/(?:epikclub|epicclubtesting\.html|bonus)(?:\/|$)/i.test(path))return new Response(null,{status:308,headers:{Location:'/bobux','Cache-Control':'no-store'}});
 return null;
}

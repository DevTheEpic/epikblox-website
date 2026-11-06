// Strip the retired invite field from either existing signup template while
// retaining the rest of the currently deployed page and form behavior.
export function removeSignupAlphaKey(html,path){
 if(!/^\/(?:new\/)?signup(?:\/|\/index\.html)?$/.test(path))return html;
 return html
  .replace(/<div\b[^>]*class=["'][^"']*\bform-group\b[^"']*["'][^>]*>\s*<label\b[^>]*for=["']alphaKey["'][^>]*>[\s\S]*?<\/div>/gi,'')
  .replace(/<label\b[^>]*for=["']alphaKey["'][^>]*>[\s\S]*?<\/label>/gi,'')
  .replace(/<input\b(?=[^>]*\bname=["']alphaKey["'])[^>]*>/gi,'');
}

const pages=new Set(['home','account','catalog','character','characters','login','signup','logout','inventory','forgot','friends','members','help','about','terms','privacy','BrickNews','download','parents','create','build','admin','banned','appeals','403','404','secret-button','bobux','search','checkout','games','users']);
const parents=new Set(['guide','safety','community','faqs','membership','learning']);
const games=new Set(['crossroads','doomspire','fencing','midnight-sword-fight','moon-falling','speeding-wall','teapots-of-doom','terrian-test']);
export function canonicalPagePath130(path){
 if(typeof path!=='string'||!path.startsWith('/')||/[\\%\s\u0000-\u001f]/.test(path)||path.includes('//'))return null;
 let p=path.replace(/^\/new(?=\/|$)/,'').replace(/\/index\.html$/,'').replace(/\/$/,'');
 if(/^\/assets(?:\/(?:upload|[1-9]\d{0,15}))?$/.test(p))return p;
 if(/^\/help\/(?:studio|tutorials|troubleshooting)$/.test(p))return p;
 if(!p||p==='/home')return '/home';
 if(/^\/(?:forums(?:\.html)?|epikclub|epicclubtesting\.html|bonus)$/.test(p))return '/bobux';
 if(/^\/[^/]+$/.test(p)&&pages.has(p.slice(1)))return p;
 if(/^\/parents\/[^/]+$/.test(p)&&parents.has(p.split('/')[2]))return p;
 if(/^\/users\/[1-9][0-9]{0,14}(?:\/inventory)?$/.test(p))return p;
 if(/^\/games\/[^/]+$/.test(p)&&games.has(p.split('/')[2]))return p;
 if(/^\/games\/[1-9][0-9]{0,14}(?:\/[a-z0-9-]+)?$/.test(p)||/^\/games\/community\/[a-f0-9-]{36}$/.test(p))return p;
 return null;
}
export function pageURL130(value,origin){
 if(typeof value!=='string'||/[\\\u0000-\u0020]/.test(value))return value;
 let local=value;
 if(/^https?:\/\//i.test(value)&&origin){try{const u=new URL(value);if(u.origin!==origin)return value;local=u.pathname+u.search+u.hash;}catch{return value;}}
 if(!local.startsWith('/')||local.startsWith('//'))return value;
 const path=local.split(/[?#]/,1)[0],canonical=canonicalPagePath130(path);
 return canonical?canonical+local.slice(path.length):value;
}

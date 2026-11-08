import {parse} from 'acorn';
import {tempClientURL} from './temp-paths.js';
const name=node=>node?.computed?node.property?.value:node?.property?.name;
const isLocation=node=>node?.type==='Identifier'&&node.name==='location'||node?.type==='MemberExpression'&&['window','globalThis','document'].includes(node.object?.name)&&name(node)==='location';
// Parse actual JavaScript instead of rewriting strings/comments that happen to
// contain markup or navigation code. API URLs and data values remain untouched.
export function transformTempClient(source,base){
 let tree;try{tree=parse(source,{ecmaVersion:'latest',sourceType:'module',allowReturnOutsideFunction:true});}catch{return source;}
 const aliases=new Set(['location']);
 for(const statement of tree.body)if(statement.type==='VariableDeclaration')for(const declaration of statement.declarations)if(declaration.id?.type==='Identifier'&&isLocation(declaration.init))aliases.add(declaration.id.name);
 const locationObject=(node,shadowed)=>node?.type==='Identifier'&&!shadowed.has(node.name)&&aliases.has(node.name)||node?.type==='MemberExpression'&&!shadowed.has(node.object?.name)&&isLocation(node);
 const edits=[];
 const replace=(node,text)=>edits.push({start:node.start,end:node.end,text});
 function walk(node,parent,shadowed=new Set()){
  if(!node||typeof node!=='object')return;
  if(node.type==='BlockStatement'||node.type==='Program'){shadowed=new Set(shadowed);for(const statement of node.body){if(statement.type==='VariableDeclaration')for(const declaration of statement.declarations)if(declaration.id?.type==='Identifier'&&!(node.type==='Program'&&isLocation(declaration.init)))shadowed.add(declaration.id.name);if(statement.type==='FunctionDeclaration'&&statement.id)shadowed.add(statement.id.name);}}
  if(/Function/.test(node.type)){shadowed=new Set(shadowed);const bind=p=>{if(!p)return;if(p.type==='Identifier')shadowed.add(p.name);else for(const v of Object.values(p))if(Array.isArray(v))v.forEach(bind);else if(v&&typeof v==='object')bind(v);};node.params?.forEach(bind);}
  if(node.type==='MemberExpression'&&node.object?.type==='MetaProperty'&&node.object.meta.name==='import'&&name(node)==='url'){replace(node,JSON.stringify(base));return;}
  if(node.type==='MemberExpression'&&locationObject(node.object,shadowed)&&name(node)==='pathname'&&!(parent?.type==='AssignmentExpression'&&parent.left===node)){
   replace(node,'globalThis.__epikTempPathname('+source.slice(node.start,node.end)+')');return;
  }
  if(node.type==='AssignmentExpression'&&(locationObject(node.left,shadowed)||node.left?.type==='MemberExpression'&&locationObject(node.left.object,shadowed)&&['href','pathname'].includes(name(node.left)))){
   replace(node.right,'globalThis.__epikTempURL('+source.slice(node.right.start,node.right.end)+')');walk(node.left,node,shadowed);return;
  }
  if(node.type==='CallExpression'&&node.callee?.type==='MemberExpression'){
   const method=name(node.callee),object=node.callee.object;
   const index=(locationObject(object,shadowed)&&['assign','replace'].includes(method)||['window','globalThis'].includes(object?.name)&&!shadowed.has(object.name)&&method==='open')?0:((object?.name==='history'||object?.type==='MemberExpression'&&['window','globalThis'].includes(object.object?.name)&&name(object)==='history')&&['pushState','replaceState'].includes(method)?2:-1);
   if(index>=0&&node.arguments[index]){node.arguments.forEach((arg,i)=>{if(i===index)replace(arg,'globalThis.__epikTempURL('+source.slice(arg.start,arg.end)+')');else walk(arg,node,shadowed);});return;}
  }
  if((['ImportDeclaration','ExportNamedDeclaration','ExportAllDeclaration'].includes(node.type)||node.type==='ImportExpression')&&node.source?.type==='Literal'&&typeof node.source.value==='string'){
   const value=node.source.value;
   // Bare package names are resolved by the build, not by the presentation router.
   if(/^(?:\.{1,2}\/|\/|https?:\/\/)/.test(value))replace(node.source,JSON.stringify(tempClientURL(value,base)));
  }
  for(const [key,value]of Object.entries(node))if(key!=='source'&&key!=='start'&&key!=='end'){if(Array.isArray(value))value.forEach(x=>walk(x,node,shadowed));else if(value&&typeof value==='object')walk(value,node,shadowed);}
 }
 walk(tree,null);
 edits.sort((a,b)=>b.start-a.start);for(const edit of edits)source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
 return source;
}

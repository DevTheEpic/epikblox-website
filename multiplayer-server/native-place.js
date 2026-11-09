const escape = value => String(value).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch]));
const fields = {Vector3:['X','Y','Z'],Vector2:['X','Y'],Color3:['R','G','B'],
  CoordinateFrame:['X','Y','Z','R00','R01','R02','R10','R11','R12','R20','R21','R22']};

function property([type,name,value],images) {
  let body;
  if (type==='Ref') body=escape(value??'null');
  else if (type==='Content') {
    if (value===null) body='<null/>';
    else if (value.png) body='<binary xmime:contentType="image/png">'+images[value.png]+'</binary>';
    else body='<url>'+escape(value.url)+'</url>';
  } else if (Object.hasOwn(fields,type)) {
    body=fields[type].map((key,i)=>'<'+key+'>'+Number(value[i])+'</'+key+'>').join('');
  } else body=escape(value);
  return '<'+type+' name="'+escape(name)+'">'+body+'</'+type+'>';
}
function netIndex(index) {
  return '<Item class="IntValue"><Properties><string name="Name">__EpikbloxNetId</string><int name="Value">'+index+'</int></Properties></Item>';
}
function transform(p,[x,y,z,w]) {
  return [...p,1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)];
}
function mapPart(part,index) {
  const props=[['string','Name',part.name||'Part'],['Vector3','size',part.s],
    ['CoordinateFrame','CFrame',transform(part.p,part.q??[0,0,0,1])],['token','FormFactor',0],
    ['token','shape',part.shape===0?0:part.shape===3?2:1],['bool','Anchored',part.anchored!==false],
    ['bool','CanCollide',part.solid!==false],['float','Transparency',1-(part.alpha??1)]];
  for(const [side,name] of ['Right','Left','Top','Bottom','Front','Back'].entries()) props.push(['token',name+'Surface',part.surfaces?.[side]??0]);
  return '<Item class="Part" referent="P'+index+'"><Properties>'+props.map(p=>property(p,{})).join('')+'</Properties>'+netIndex(index)+'</Item>';
}

export function nativePlaceXML(map, serverScene) {
  const header='<epikblox version="4" xmlns:xmime="http://www.w3.org/2005/05/xmlmime">';
  if (!serverScene) return header+'<Item class="Workspace" referent="World"><Properties><string name="Name">Workspace</string></Properties>'+map.parts.map(mapPart).join('')+'</Item></epikblox>';
  const groups=new Map();
  const indexes=new Map(map.classicPartRefs.map((ref,index)=>[ref,index]));
  for(const item of serverScene.objects) {
    if(!groups.has(item.parent))groups.set(item.parent,[]);
    groups.get(item.parent).push(item);
  }
  function itemXML(item) {
    const props=item.properties.map(prop=>property(prop,serverScene.images)).join('');
    let children=(groups.get(item.id)??[]).map(itemXML).join('');
    if(item.class==='Tool')children+='<Item class="StringValue"><Properties><string name="Name">__EpikbloxToolId</string><string name="Value">'+escape(item.id)+'</string></Properties></Item>';
    return '<Item class="'+escape(item.class)+'" referent="'+escape(item.id)+'"><Properties>'+props+'</Properties>'+children+(indexes.has(item.id)?netIndex(indexes.get(item.id)):'')+'</Item>';
  }
  return header+(groups.get(null)??[]).map(itemXML).join('')+'</epikblox>';
}

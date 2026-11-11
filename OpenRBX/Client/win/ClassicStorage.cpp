#include "StdAfx.h"
#include "ClassicStorage.h"
#include "reflection/reflection.h"
#include "v8datamodel/DataModel.h"
#include "v8tree/Service.h"
#include "v8xml/SerializerV2.h"
#include "v8xml/XmlSerializer.h"
#include <sstream>

namespace ClassicStorage {
using namespace RBX;
static bool publicObject(const Instance* object,const DataModel* model){
    for(const Instance* p=object;p;p=p->getParent()){
        const std::string& cls=p->getClassName().name;
        if(cls=="ServerStorage" || cls=="ServerScriptService")return false;
        if(p==model)return true;
    }
    return false;
}
static bool publicProperty(const Instance* item,const std::string& name){
    return name!="Parent" && name!="LinkedSource" && !(item->getClassName().name=="Script" && (name=="Source" || name=="Disabled"));
}
static bool storageKey(const std::string& value){
    return !value.empty() && value.size()<=105 && value.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789:_{}-")==std::string::npos;
}
static std::string hex(const std::string& bytes){
    const char digits[]="0123456789abcdef";
    std::string result;result.reserve(bytes.size()*2);
    for(size_t i=0;i<bytes.size();++i){unsigned char b=bytes[i];result+=digits[b>>4];result+=digits[b&15];}
    return result;
}
static std::string unhex(const std::string& value){
    if(value.empty() || value.size()%2 || value.size()>512*1024 || value.find_first_not_of("0123456789abcdef")!=std::string::npos)
        throw std::runtime_error("Invalid shared storage properties.");
    std::string out;out.reserve(value.size()/2);
    for(size_t i=0;i<value.size();i+=2){
        int a=value[i]>'9'?value[i]-'a'+10:value[i]-'0', b=value[i+1]>'9'?value[i+1]-'a'+10:value[i+1]-'0';
        out.push_back((char)((a<<4)|b));
    }
    return out;
}

Index::Index(DataModel* dm,const PlaceReferents& authored):model(dm),root(dm->findExistingService("ReplicatedStorage")){
    if(!root)throw std::runtime_error("ReplicatedStorage is missing.");
    for(PlaceReferents::const_iterator i=authored.begin();i!=authored.end();++i){
        Object obj=i->second.lock();
        if(!obj || !publicObject(obj.get(),dm) || !storageKey(i->first))continue;
        std::string key="b:"+i->first;ids[key]=obj;keys[obj.get()]=key;
    }
    keys[root.get()]="root";ids["root"]=root;
}
bool Index::isShared(const Instance* object) const {return object && (object==root.get() || object->isDescendentOf(root.get()));}
Index::Object Index::resolve(const std::string& key) const{
    PlaceReferents::const_iterator i=ids.find(key);return i==ids.end()?Object():i->second.lock();
}
std::string Index::existingKey(Instance* object) const{
    std::map<Instance*,std::string>::const_iterator it=keys.find(object);
    return it!=keys.end() && resolve(it->second).get()==object?it->second:"";
}
Writer::Writer(DataModel* model,const PlaceReferents& authored):Index(model,authored),sequence(0),initial(true){
    static_cast<Notifier<Instance,DescendentAdded>*>(root.get())->addListener(this);
    static_cast<Notifier<Instance,DescendentRemoving>*>(root.get())->addListener(this);
    initial=false;
}
Writer::~Writer(){
    static_cast<Notifier<Instance,DescendentRemoving>*>(root.get())->removeListener(this);
    static_cast<Notifier<Instance,DescendentAdded>*>(root.get())->removeListener(this);
    for(Objects::iterator i=members.begin();i!=members.end();++i)
        static_cast<Notifier<Instance,PropertyChanged>*>(i->second.get())->removeListener(this);
}
std::string Writer::watch(Instance* obj){
    std::string key=existingKey(obj);
    if(key.empty()){std::ostringstream generated;generated<<"n:"<<++sequence;key=generated.str();keys[obj]=key;ids[key]=shared_from(obj);}
    if(members.insert(std::make_pair(key,shared_from(obj))).second)
        static_cast<Notifier<Instance,PropertyChanged>*>(obj)->addListener(this);
    return key;
}
void Writer::mark(Instance* obj){std::string key=existingKey(obj);if(!key.empty() && key!="root")dirty.insert(key);}
void Writer::onEvent(const Instance*,DescendentAdded e){std::string key=watch(e.instance.get());if(!initial)dirty.insert(key);}
void Writer::onEvent(const Instance*,DescendentRemoving e){mark(e.instance.get());}
void Writer::onEvent(const Instance* source,PropertyChanged event){
    if(publicProperty(source,event.getDescriptor().name.name))mark(const_cast<Instance*>(source));
}
std::string Writer::properties(Instance* obj){
    XmlElement values(tag_Properties);
    for(Reflection::MemberDescriptorContainer<Reflection::PropertyDescriptor>::ConstIterator it=static_cast<const Instance*>(obj)->properties_begin();it!=static_cast<const Instance*>(obj)->properties_end();++it){
        const Reflection::PropertyDescriptor& desc=it.getDescriptor();
        if(!publicProperty(obj,desc.name.name))continue;
        std::auto_ptr<XmlElement> node(desc.write(obj,false));if(!node.get())continue;
        if(node->getTag()==name_Ref){
            InstanceHandle handle;std::string key;
            if(node->getValue(handle) && !handle.empty() && publicObject(handle.getTarget().get(),model))key=existingKey(handle.getTarget().get());
            node->setValue(key.empty()?"null":key);
        }
        values.addChild(node.release());
    }
    if(obj->getClassName().name=="Script"){
        XmlElement* disabled=new XmlElement(Name::declare("bool",-1));disabled->setValue(true);disabled->addAttribute(name_name,"Disabled");values.addChild(disabled);
    }
    std::ostringstream out;TextXmlWriter(out).serialize(&values);
    if(out.str().size()>256*1024)throw std::runtime_error("Shared object properties exceed 256 KiB.");
    return out.str();
}
void Writer::flush(std::ostream& out){
    for(std::set<std::string>::const_iterator i=dirty.begin();i!=dirty.end();++i){
        Objects::iterator item=members.find(*i);if(item==members.end())continue;
        Instance* obj=item->second.get();
        if(!isShared(obj)){
            out<<"@S "<<*i<<" - - -\n";
            static_cast<Notifier<Instance,PropertyChanged>*>(obj)->removeListener(this);
            members.erase(item);
            if(i->compare(0,2,"n:")==0){keys.erase(obj);ids.erase(*i);}
        }else{
            std::string parent=existingKey(obj->getParent());
            if(parent.empty())throw std::runtime_error("Shared object is missing its parent mapping.");
            out<<"@S "<<*i<<" "<<parent<<" "<<obj->getClassName().name<<" "<<hex(properties(obj))<<"\n";
        }
    }
    dirty.clear();
}
void Reader::add(std::istringstream& input){
    Change c;std::string encoded;
    if(!(input>>c.id>>c.parent>>c.type>>encoded)||!storageKey(c.id)||c.id=="root"||!storageKey(c.parent)||!storageKey(c.type))
        throw std::runtime_error("Invalid shared storage change.");
    if(c.parent!="-")c.xml=unhex(encoded);
    pendingBytes+=c.xml.size()+c.id.size()+c.parent.size()+c.type.size()+64;
    if(pending.size()>=100000 || pendingBytes>16*1024*1024)throw std::runtime_error("Shared storage update exceeds its limit.");
    pending.push_back(c);
}
void Reader::commit(){
    for(size_t i=0;i<pending.size();++i){
        const Change& c=pending[i];if(c.parent=="-")continue;
        Object obj=resolve(c.id);
        if(!obj){
            obj=Instance::create(Name::lookup(c.type));
            if(!obj || dynamic_cast<Service*>(obj.get()))throw std::runtime_error("Unsupported shared object class.");
            ids[c.id]=obj;keys[obj.get()]=c.id;
        }
        if(obj->getClassName().name!=c.type || obj==root)throw std::runtime_error("Shared object type mismatch.");
        members[c.id]=obj;
    }
    std::map<Instance*,Object> parents;
    for(size_t i=0;i<pending.size();++i){
        const Change& c=pending[i];Object obj=resolve(c.id);
        if(!obj || c.parent=="-")continue;
        Object parent=resolve(c.parent);
        if(!parent || (parent!=root && members.find(c.parent)==members.end() && !isShared(parent.get())))
            throw std::runtime_error("Shared object has an invalid parent.");
        if(obj->getParent()!=parent.get())parents[obj.get()]=parent;
    }
    std::multimap<unsigned,Instance*> attach;
    for(std::map<Instance*,Object>::const_iterator i=parents.begin();i!=parents.end();++i){
        unsigned depth=0;Instance* next=i->second.get();
        while(next && next!=root.get() && depth<=56){
            if(next==i->first)throw std::runtime_error("Shared storage contains a circular parent.");
            std::map<Instance*,Object>::const_iterator move=parents.find(next);
            next=move==parents.end()?next->getParent():move->second.get();++depth;
        }
        if(next!=root.get())throw std::runtime_error("Shared storage contains an invalid hierarchy.");
        attach.insert(std::make_pair(depth,i->first));
    }
    for(std::map<Instance*,Object>::const_iterator i=parents.begin();i!=parents.end();++i)
        if(i->first->getParent())i->first->setParent(NULL);
    MergeBinder binder;
    for(size_t i=0;i<pending.size();++i){
        const Change& c=pending[i];Object obj=resolve(c.id);if(!obj)continue;
        if(c.parent=="-"){
            if(isShared(obj.get()) && obj!=root)obj->setParent(NULL);
            members.erase(c.id);if(c.id.compare(0,2,"n:")==0){ids.erase(c.id);keys.erase(obj.get());}continue;
        }
        std::istringstream source(c.xml);TextXmlParser parser(source.rdbuf());std::auto_ptr<XmlElement> props=parser.parse();
        if(!props.get() || props->getTag()!=tag_Properties)throw std::runtime_error("Missing shared properties.");
        for(XmlElement* n=props->firstChild();n;n=n->nextSibling()){
            const Name* name=NULL;if(!n->findAttributeValue(name_name,name) || !name)throw std::runtime_error("Unnamed shared property.");
            if(!publicProperty(obj.get(),name->name) && !(c.type=="Script" && name->name=="Disabled"))continue;
            Reflection::MemberDescriptorContainer<Reflection::PropertyDescriptor>::Iterator p=obj->findProperty(*name);
            if(p==obj->properties_end())continue;
            if(n->getTag()==name_Ref){
                const Reflection::RefPropertyDescriptor* ref=dynamic_cast<const Reflection::RefPropertyDescriptor*>(&(*p).getDescriptor());
                std::string key;n->getValue(key);
                if(ref)ref->setRefValue(obj.get(),resolve(key).get());
            }else (*p).read(n,binder);
        }
    }
    binder.resolveRefs();
    for(std::multimap<unsigned,Instance*>::reverse_iterator i=attach.rbegin();i!=attach.rend();++i)
        i->second->setParent(parents[i->second].get());
    pending.clear();pendingBytes=0;
}
}
